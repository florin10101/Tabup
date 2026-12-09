/**
 * Run one assistant chat turn with OpenAI + tools.
 */

const { stepCountIs } = require('ai');
const { generateTrackedText } = require('../ai-usage');
const { createReceiptStore, toDetailedReceipt } = require('./receipt-store');
const { buildSystemPrompt } = require('./prompt');
const { createReadTools } = require('./read-tools');
const { createWriteTools } = require('./write-tools');
const {
  createMonitorManageTools,
  createProposeMonitorTools,
} = require('./monitor-tools');
const { uploadChatAttachments } = require('./chat-attachments');
const { createHelpTools, resolveHelpContext } = require('./help-tools');
const { createSupportTools } = require('./support-tools');
const { findUserTicket } = require('../support/tickets-store');
const { auth } = require('../../config/firebase');

const CHAT_MODEL = process.env.OPENAI_ASSISTANT_MODEL || process.env.OPENAI_MODEL || 'gpt-6-luna';
const MAX_STEPS = Number(process.env.ASSISTANT_MAX_STEPS || 14);

function messageText(message) {
  if (!message) return '';
  if (typeof message.content === 'string') return message.content;
  if (typeof message.text === 'string') return message.text;
  if (Array.isArray(message.content)) {
    return message.content
      .map((part) => {
        if (typeof part === 'string') return part;
        if (part && typeof part.text === 'string') return part.text;
        return '';
      })
      .filter(Boolean)
      .join('\n');
  }
  if (message.content == null) return '';
  return String(message.content);
}

function sanitizeToolOutputForHistory(toolName, output) {
  if (output == null) return null;
  if (toolName === 'exportTransactionsCsv' && output && typeof output === 'object') {
    const { csv, ...rest } = output;
    return { ...rest, csvOmitted: Boolean(csv) };
  }
  // Drop the UI receipt table from follow-up turns - the model already got a
  // compact receipts list, and re-sending display balloons input tokens.
  if (toolName === 'summarizeSpend' && output && typeof output === 'object') {
    const { display, ...rest } = output;
    return display
      ? { ...rest, note: 'The receipt table is already shown to the user.' }
      : rest;
  }
  if (toolName === 'getHelpArticle' && output && typeof output === 'object') {
    const { content, sections, ...rest } = output;
    return rest;
  }
  return output;
}

/**
 * Convert persisted chat messages (role/content/toolInvocations/attachments)
 * into AI SDK ModelMessage[] so follow-up turns keep prior tool results -
 * matching the v0 convertToModelMessages behavior.
 */
function toModelMessages(messages) {
  if (!Array.isArray(messages)) return [];
  const out = [];

  for (const message of messages) {
    if (!message || (message.role !== 'user' && message.role !== 'assistant')) continue;

    if (message.role === 'user') {
      const text = messageText(message).trim();
      const attachments = Array.isArray(message.attachments) ? message.attachments : [];
      if (attachments.length > 0) {
        const parts = [];
        if (text) parts.push({ type: 'text', text });
        for (const file of attachments) {
          if (!file?.url || typeof file.url !== 'string') continue;
          const mediaType = file.mediaType || 'image/jpeg';
          const match = /^data:([^;]+);base64,(.+)$/.exec(file.url);
          if (mediaType === 'application/pdf' && match) {
            parts.push({ type: 'file', data: match[2], mediaType: 'application/pdf' });
          } else if (mediaType.startsWith('image/')) {
            parts.push({ type: 'image', image: file.url });
          }
        }
        if (parts.length > 0) out.push({ role: 'user', content: parts });
        else if (text) out.push({ role: 'user', content: text });
      } else if (text) {
        out.push({ role: 'user', content: text });
      }
      continue;
    }

    const text = messageText(message).trim();
    const invocations = Array.isArray(message.toolInvocations)
      ? message.toolInvocations.filter((inv) => inv && inv.toolName)
      : [];

    if (invocations.length === 0) {
      if (text) out.push({ role: 'assistant', content: text });
      continue;
    }

    out.push({
      role: 'assistant',
      content: invocations.map((inv, index) => ({
        type: 'tool-call',
        toolCallId: inv.toolCallId || `hist_${inv.toolName}_${index}`,
        toolName: inv.toolName,
        input: inv.input ?? {},
      })),
    });

    out.push({
      role: 'tool',
      content: invocations.map((inv, index) => ({
        type: 'tool-result',
        toolCallId: inv.toolCallId || `hist_${inv.toolName}_${index}`,
        toolName: inv.toolName,
        output: {
          type: 'json',
          value: sanitizeToolOutputForHistory(inv.toolName, inv.output),
        },
      })),
    });

    if (text) {
      out.push({ role: 'assistant', content: text });
    }
  }

  return out;
}

/** @deprecated Prefer toModelMessages - kept for unit tests / callers. */
function normalizeMessages(messages) {
  return toModelMessages(messages).filter((m) => m.role === 'user' || m.role === 'assistant');
}

async function resolveCurrentContext(store, pageContext, userId) {
  if (!pageContext) return null;

  if (pageContext.type === 'support') {
    return { type: 'support' };
  }

  if (pageContext.type === 'ticket' && pageContext.id) {
    try {
      const ticket = await findUserTicket(userId, { ticketId: pageContext.id });
      if (!ticket) return { type: 'ticket', id: pageContext.id, summary: 'unknown ticket' };
      return {
        type: 'ticket',
        id: ticket.id,
        summary: `#${ticket.number} "${ticket.subject}" (${ticket.status})`,
      };
    } catch (err) {
      console.warn('[assistant] failed to resolve ticket context:', err.message);
      return { type: 'ticket', id: pageContext.id, summary: 'ticket' };
    }
  }

  if (pageContext.type === 'signals') {
    return { type: 'signals' };
  }

  if (pageContext.type === 'signal' && pageContext.id) {
    try {
      const { getMonitor } = require('../monitors/store');
      const { describeMonitorStatus } = require('../monitors/engine');
      const monitor = await getMonitor(userId, pageContext.id);
      if (!monitor) return { type: 'signal', id: pageContext.id, summary: 'unknown signal' };
      const summary = describeMonitorStatus(monitor);
      return {
        type: 'signal',
        id: pageContext.id,
        summary: `${monitor.name} (${monitor.type}${summary.kind === 'budget' ? `, $${summary.spent ?? 0}/$${summary.amount ?? 0}` : summary.dueDate ? `, due ${summary.dueDate}` : ''})`,
      };
    } catch (err) {
      console.warn('[assistant] failed to resolve signal context:', err.message);
      return { type: 'signal', id: pageContext.id, summary: 'signal' };
    }
  }

  const helpContext = resolveHelpContext(pageContext);
  if (helpContext) return helpContext;

  if (pageContext.type !== 'receipt' || !pageContext.id) {
    return null;
  }
  try {
    const [receipt] = await store.getByIds([pageContext.id]);
    if (!receipt) return null;
    const groupNames = await store.getGroupNames();
    const detailed = toDetailedReceipt(receipt, groupNames);
    const itemBits = detailed.lineItems.slice(0, 40).map((item) => {
      const price =
        typeof item.total === 'number'
          ? ` $${item.total}`
          : typeof item.unitPrice === 'number'
            ? ` $${item.unitPrice}`
            : '';
      return `${item.name}${price}`;
    });
    const itemsPart =
      itemBits.length > 0
        ? `, items (${detailed.lineItems.length}): ${itemBits.join('; ')}${
            detailed.lineItems.length > itemBits.length ? '; …' : ''
          }`
        : ', items: none saved - call getReceiptDetails or readReceiptFile if the user asks what was purchased';

    return {
      type: 'receipt',
      id: pageContext.id,
      summary: `${detailed.vendor}, ${detailed.date ?? 'no date'}, $${detailed.total}${
        detailed.tags.length ? `, tags: ${detailed.tags.join(', ')}` : ''
      }${detailed.group ? `, group: ${detailed.group}` : ''}${
        detailed.notes ? `, notes: ${detailed.notes}` : ''
      }${
        detailed.subtotal != null ? `, subtotal $${detailed.subtotal}` : ''
      }${
        Array.isArray(detailed.taxLines) && detailed.taxLines.length > 1
          ? `, taxes: ${detailed.taxLines.map((line) => `${line.name} $${line.amount}`).join(', ')}`
          : detailed.tax != null
            ? `, tax $${detailed.tax}`
            : ''
      }${
        detailed.tip != null ? `, tip $${detailed.tip}` : ''
      }${itemsPart}`,
    };
  } catch (err) {
    console.warn('[assistant] failed to resolve page context:', err.message);
    return null;
  }
}

function collectToolInvocations(steps) {
  const byId = new Map();

  for (const step of steps || []) {
    for (const call of step.toolCalls || []) {
      byId.set(call.toolCallId, {
        toolName: call.toolName,
        toolCallId: call.toolCallId,
        input: call.input ?? {},
        output: undefined,
      });
    }
    for (const result of step.toolResults || []) {
      const existing = byId.get(result.toolCallId) || {
        toolName: result.toolName || result.type,
        toolCallId: result.toolCallId,
        input: result.input ?? {},
      };
      existing.toolName = result.toolName || existing.toolName;
      existing.input = result.input ?? existing.input ?? {};
      existing.output = result.output ?? result.result ?? result;
      byId.set(result.toolCallId, existing);
    }
  }

  return [...byId.values()];
}

function extractLatestAttachments(messages) {
  if (!Array.isArray(messages)) return [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message?.role !== 'user') continue;
    if (Array.isArray(message.attachments) && message.attachments.length > 0) {
      return message.attachments
        .filter((a) => a && typeof a.url === 'string')
        .map((a) => ({
          mediaType: a.mediaType,
          filename: a.filename || a.name,
          url: a.url,
        }));
    }
    break;
  }
  return [];
}

async function runAssistantChat({ userId, messages, pageContext, support, activitySource }) {
  if (!process.env.OPENAI_API_KEY) {
    const error = new Error('OPENAI_API_KEY is not configured');
    error.statusCode = 503;
    throw error;
  }

  const modelMessages = toModelMessages(messages);
  if (modelMessages.length === 0) {
    const error = new Error('messages must be a non-empty array');
    error.statusCode = 400;
    throw error;
  }

  const store = createReceiptStore(userId);
  const profile = await store.getProfile();
  // Contact-support chats send support=true even when the route-derived
  // pageContext is still "home" / "settings".
  const effectivePageContext =
    support && (!pageContext || (pageContext.type !== 'support' && pageContext.type !== 'ticket'))
      ? { type: 'support' }
      : pageContext;
  const currentContext = await resolveCurrentContext(store, effectivePageContext, userId);

  const uploadedAttachments = await uploadChatAttachments(
    userId,
    extractLatestAttachments(messages)
  );

  let userEmail = '';
  try {
    const record = await auth.getUser(userId);
    userEmail = record.email || '';
  } catch {
    /* optional for screenshot change emails */
  }

  const { createOpenAI } = await import('@ai-sdk/openai');
  const openai = createOpenAI();

  const tools = {
    ...createReadTools({ store, userId }),
    ...createWriteTools({ userId, store, attachments: uploadedAttachments }),
    ...createMonitorManageTools(userId, activitySource),
    ...createProposeMonitorTools(userId),
    ...createHelpTools(),
    ...createSupportTools(userId, { attachments: uploadedAttachments, userEmail }),
  };

  const result = await generateTrackedText({
    userId,
    feature: 'assistant_chat',
    modelId: CHAT_MODEL,
    // GPT-6 tool calling requires the Responses API.
    model: openai.responses(CHAT_MODEL),
    system: buildSystemPrompt(profile, currentContext, uploadedAttachments),
    messages: modelMessages,
    tools,
    stopWhen: stepCountIs(MAX_STEPS),
  });

  const toolInvocations = collectToolInvocations(result.steps);

  return {
    reply: result.text || '',
    model: CHAT_MODEL,
    profile: {
      receiptCount: profile.receiptCount,
      today: profile.today,
    },
    currentContext,
    toolInvocations,
    finishReason: result.finishReason,
    usage: result.totalUsage || result.usage || null,
  };
}

module.exports = {
  runAssistantChat,
  normalizeMessages,
  toModelMessages,
  collectToolInvocations,
  sanitizeToolOutputForHistory,
};
