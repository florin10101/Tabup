/**
 * Support ticket emails via Resend HTTP API.
 */

const { recordOutboundMessageId } = require('./tickets-store');
const {
  ticketReplyToAddress,
  buildTicketMessageId,
  normalizeMessageId,
  exchangeMailbox,
  extractBareEmail,
} = require('./support-addresses');

function fromAddress() {
  if (process.env.SUPPORT_FROM_EMAIL) return process.env.SUPPORT_FROM_EMAIL;
  const domain = process.env.RESEND_INBOUND_DOMAIN || 'mail.tabup.co';
  return `Tab Up Support <support@${domain}>`;
}

/** BCC the Exchange support inbox unless already a To recipient. */
function withExchangeBcc(payload, { skip = false } = {}) {
  if (skip) return payload;
  const bccAddr = exchangeMailbox();
  if (!bccAddr) return payload;
  const to = (payload.to || []).map((entry) => extractBareEmail(entry).toLowerCase());
  if (to.includes(bccAddr)) return payload;
  const existing = Array.isArray(payload.bcc) ? payload.bcc : payload.bcc ? [payload.bcc] : [];
  return { ...payload, bcc: [...existing, bccAddr] };
}

async function sendCustomerTicketEmail({ ticketId, ticketNumber, to, subject, text, html }) {
  const messageId = buildTicketMessageId(ticketId);
  const result = await sendResendEmail(
    withExchangeBcc({
      from: fromAddress(),
      to: [to],
      reply_to: ticketReplyToAddress(ticketNumber),
      subject,
      text,
      html,
      headers: {
        'Message-ID': messageId,
      },
    }),
  );
  await recordOutboundMessageId(ticketId, messageId).catch((error) => {
    console.log('[support] failed to record outbound message id:', error.message);
  });
  // Also keep Resend's id in case we ever need ops lookups.
  if (result?.id) {
    await recordOutboundMessageId(ticketId, result.id).catch(() => {});
  }
  return { ...result, messageId: normalizeMessageId(messageId) };
}

function escapeHtml(value) {
  return String(value || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function stripMarkdown(value) {
  return String(value || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*(.+?)\*\*/g, '$1')
    .replace(/__(.+?)__/g, '$1')
    .replace(/(^|[^*])\*(?!\s)(.+?)\*(?!\*)/g, '$1$2')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/^\s*[-*+]\s+/gm, '• ');
}

function inlineMarkdown(value) {
  return escapeHtml(value)
    .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
    .replace(/__(.+?)__/g, '<strong>$1</strong>')
    .replace(
      /`([^`]+)`/g,
      '<code style="background:#f1f5f9;padding:1px 4px;border-radius:4px;font-size:13px">$1</code>',
    );
}

function markdownToHtml(value) {
  const blocks = [];
  let list = null;
  let paragraph = [];

  const flushParagraph = () => {
    if (paragraph.length) {
      blocks.push(`<p style="margin:0 0 12px">${paragraph.map(inlineMarkdown).join('<br>')}</p>`);
    }
    paragraph = [];
  };
  const flushList = () => {
    if (list) {
      blocks.push(
        `<${list.tag} style="margin:0 0 12px;padding-left:20px">${list.items
          .map((item) => `<li style="margin:0 0 4px">${inlineMarkdown(item)}</li>`)
          .join('')}</${list.tag}>`,
      );
    }
    list = null;
  };

  for (const rawLine of String(value || '').split(/\r?\n/)) {
    const line = rawLine.trimEnd();
    const bullet = line.match(/^\s*[-*+]\s+(.*)$/);
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/);
    const headingMatch = line.match(/^#{1,6}\s+(.*)$/);

    if (!line.trim()) {
      flushParagraph();
      flushList();
    } else if (headingMatch) {
      flushParagraph();
      flushList();
      blocks.push(`<p style="margin:0 0 8px;font-weight:600">${inlineMarkdown(headingMatch[1])}</p>`);
    } else if (bullet || numbered) {
      flushParagraph();
      const tag = bullet ? 'ul' : 'ol';
      if (!list || list.tag !== tag) {
        flushList();
        list = { tag, items: [] };
      }
      list.items.push((bullet || numbered)[1]);
    } else {
      flushList();
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return blocks.join('');
}

function formatDate(value) {
  if (!value) return 'Never';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return (
    date.toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: 'America/New_York',
    }) + ' ET'
  );
}

function humanize(key) {
  return String(key || '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());
}

function countsToText(counts) {
  const entries = Object.entries(counts || {});
  if (entries.length === 0) return 'None';
  return entries.map(([key, count]) => `${humanize(key)}: ${count}`).join(', ');
}

function listOrNone(values) {
  return values && values.length ? values.join(', ') : 'None';
}

function logoUrl() {
  return process.env.SUPPORT_LOGO_URL || '';
}

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function layout(title, body) {
  const logo = logoUrl();
  const logoHtml = logo
    ? `<td style="vertical-align:middle;padding-right:10px"><img src="${escapeHtml(logo)}" width="32" height="32" alt="Tab Up" style="display:block;border:0;width:32px;height:32px"></td>`
    : '';
  return `<!doctype html><html><body style="margin:0;padding:0;background:#f4f4f5;font-family:${FONT};color:#18181b">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;background:#ffffff;border:1px solid #e4e4e7;border-radius:12px">
<tr><td style="padding:24px 28px 8px">
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr>
${logoHtml}
<td style="vertical-align:middle;font-size:12px;letter-spacing:.06em;text-transform:uppercase;color:#71717a">Tab Up Support</td>
</tr></table>
<h1 style="margin:0;font-size:20px;line-height:1.35;font-weight:600">${escapeHtml(title)}</h1>
</td></tr>
<tr><td style="padding:12px 28px 28px;font-size:15px;line-height:1.55">${body}</td></tr>
</table>
</td></tr></table></body></html>`;
}

function heading(text) {
  return `<h2 style="margin:24px 0 8px;font-size:13px;letter-spacing:.06em;text-transform:uppercase;color:#71717a;font-weight:600">${escapeHtml(text)}</h2>`;
}

function table(rows) {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">${rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:6px 12px 6px 0;color:#71717a;vertical-align:top;white-space:nowrap;width:160px;border-bottom:1px solid #f4f4f5">${escapeHtml(label)}</td><td style="padding:6px 0;vertical-align:top;word-break:break-word;border-bottom:1px solid #f4f4f5">${escapeHtml(value)}</td></tr>`,
    )
    .join('')}</table>`;
}

function transcriptHtml(transcript) {
  if (!transcript || transcript.length === 0) {
    return `<p style="margin:0;color:#71717a">Not included</p>`;
  }
  return transcript
    .map((m) => {
      const isUser = m.role === 'user';
      return `<div style="margin:0 0 10px;padding:10px 12px;border-radius:8px;background:${isUser ? '#eff6ff' : '#f4f4f5'}">
<p style="margin:0 0 4px;font-size:12px;font-weight:600;color:${isUser ? '#1d4ed8' : '#52525b'}">${isUser ? 'Customer' : 'Assistant'}</p>
<div style="font-size:14px">${markdownToHtml(m.text)}</div></div>`;
    })
    .join('');
}

function accountSections(input) {
  const { profile, forwarding, receipts, signals } = input.diagnostics;
  const client =
    input.clientContext && typeof input.clientContext === 'object'
      ? Object.entries(input.clientContext)
          .filter(([, value]) => value !== null && value !== undefined && value !== '')
          .map(([key, value]) => [humanize(key), typeof value === 'string' ? value : JSON.stringify(value)])
      : [];

  return [
    {
      title: 'Customer',
      rows: [
        ['Name', profile.fullName ?? 'Not set'],
        ['Account email', input.userEmail],
        ['Phone', profile.phoneNumber ?? 'Not set'],
        ['Account created', formatDate(profile.accountCreatedAt)],
        [
          'Onboarding',
          profile.onboardingCompleted
            ? `Completed ${formatDate(profile.onboardingCompletedAt)}`
            : 'Not completed',
        ],
        ['Identity signals', countsToText(profile.identitySignals)],
        ['User ID', input.userId],
      ],
    },
    {
      title: 'Forwarding setup',
      rows: [
        [
          'Inbound addresses',
          listOrNone(
            forwarding.inboundEmailAddresses.map((a) => `${a.address}${a.active ? '' : ' (inactive)'}`),
          ),
        ],
        ['Matching emails', listOrNone(forwarding.matchingEmailAddresses)],
        [
          'Phone numbers',
          listOrNone(
            forwarding.phoneNumbers.map((p) => `${p.number}${p.verified ? '' : ' (unverified)'}`),
          ),
        ],
      ],
    },
    {
      title: 'Receipts',
      rows: [
        ['Total', `${receipts.sampleSize}${receipts.sampleCapped ? '+' : ''}`],
        ['By status', countsToText(receipts.byStatus)],
        ['Stuck (over 10 min)', String(receipts.stuckCount)],
        ...Object.entries(receipts.lastReceivedBySource).map(([source, at]) => [
          `Last via ${source}`,
          formatDate(at),
        ]),
      ],
    },
    {
      title: 'Signals and alerts',
      rows: [
        [
          'Signals',
          `${signals.total}${signals.total ? ` (${countsToText(signals.byStatus)})` : ''}`,
        ],
        ['Unread alerts', String(signals.unreadAlerts)],
        ['Last alert', formatDate(signals.lastAlertAt)],
      ],
    },
    ...(client.length ? [{ title: 'Device', rows: client }] : []),
  ];
}

async function sendResendEmail(payload) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) throw new Error('RESEND_API_KEY missing');

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(body?.message || body?.error || `Resend ${response.status}`);
  }
  return body;
}

async function downloadReceivingAttachments(emailId) {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || !emailId) return [];

  const listResponse = await fetch(
    `https://api.resend.com/emails/receiving/${emailId}/attachments`,
    {
      method: 'GET',
      headers: { Authorization: `Bearer ${apiKey}` },
    },
  );
  if (!listResponse.ok) {
    const errText = await listResponse.text();
    throw new Error(`attachment list failed (${listResponse.status}): ${errText}`);
  }

  const listBody = await listResponse.json().catch(() => ({}));
  const items = Array.isArray(listBody?.data) ? listBody.data : [];
  const attachments = [];

  for (const item of items) {
    if (!item?.download_url) continue;
    try {
      const downloadResp = await fetch(item.download_url);
      if (!downloadResp.ok) {
        console.log('[support] skipped inbound attachment download:', item.filename, downloadResp.status);
        continue;
      }
      const buffer = Buffer.from(await downloadResp.arrayBuffer());
      attachments.push({
        filename: item.filename || 'attachment',
        content: buffer.toString('base64'),
        ...(item.content_type ? { content_type: item.content_type } : {}),
      });
    } catch (error) {
      console.log('[support] skipped inbound attachment:', item.filename, error.message);
    }
  }

  return attachments;
}

/**
 * Forward the raw inbound customer reply to the Exchange support inbox.
 * Used instead of BCC on the ticket-change summary for inbound replies.
 */
async function forwardInboundTicketEmailToExchange({
  emailId,
  ticketNumber,
  from,
  subject,
  text,
  html,
}) {
  const apiKey = process.env.RESEND_API_KEY;
  const exchangeInbox = exchangeMailbox();
  if (!apiKey || !exchangeInbox) return;

  const tag = `#${ticketNumber}`;
  const originalSubject = String(subject || '').trim() || '(no subject)';
  let attachments = [];
  try {
    attachments = await downloadReceivingAttachments(emailId);
  } catch (error) {
    console.log('[support] failed to load inbound attachments for forward:', error.message);
  }

  try {
    await sendResendEmail({
      from: fromAddress(),
      to: [exchangeInbox],
      reply_to: from || undefined,
      subject: `Fwd: [Ticket ${tag}] ${originalSubject}`,
      text: text || '',
      ...(html ? { html } : {}),
      ...(attachments.length ? { attachments } : {}),
    });
  } catch (error) {
    console.log('[support] failed to forward inbound reply to exchange:', error.message);
  }
}

async function sendTicketChangeEmail(input) {
  const apiKey = process.env.RESEND_API_KEY;
  const supportInbox = process.env.SUPPORT_EMAIL;
  if (!apiKey || !supportInbox) return;

  const tag = `#${input.number}`;
  const closed = input.kind === 'closed';
  const reply = input.kind === 'reply';
  const screenshotNote =
    input.attachmentCount > 0 ? `${input.attachmentCount} attached` : 'None';

  let text;
  let html;
  if (closed) {
    text = [
      `Ticket ${tag} was closed by the customer as resolved. No reply needed.`,
      '',
      `Subject: ${input.subject}`,
    ];
    html = layout(
      `Ticket ${tag} closed`,
      `<p style="margin:0 0 12px">The customer closed this ticket as resolved. No reply needed.</p>${table([
        ['Subject', input.subject],
        ['Customer', input.userEmail],
      ])}`,
    );
  } else if (reply) {
    text = [
      `Ticket ${tag} received a customer update.`,
      `Screenshots: ${screenshotNote}`,
      '',
      `Subject: ${input.subject}`,
      '',
      stripMarkdown(input.summary),
    ];
    html = layout(
      `Ticket ${tag} customer update`,
      `<p style="margin:0 0 12px">The customer sent an update on this ticket.</p>${table([
        ['Subject', input.subject],
        ['Customer', input.userEmail],
        ['Screenshots', screenshotNote],
      ])}${heading('Update')}${markdownToHtml(input.summary)}`,
    );
  } else {
    text = [
      `Ticket ${tag} was edited by the customer. Use this version.`,
      `Topic: ${humanize(input.category)}`,
      '',
      `Subject: ${input.subject}`,
      '',
      stripMarkdown(input.summary),
    ];
    html = layout(
      `Ticket ${tag} updated`,
      `<p style="margin:0 0 12px">The customer edited this ticket. Use this version.</p>${table([
        ['Subject', input.subject],
        ['Topic', humanize(input.category)],
        ['Customer', input.userEmail],
      ])}${heading('Summary')}${markdownToHtml(input.summary)}`,
    );
  }

  try {
    // Customer inbound replies are forwarded raw to Exchange instead of BCC.
    await sendResendEmail(
      withExchangeBcc(
        {
          from: fromAddress(),
          to: [supportInbox],
          reply_to: input.userEmail,
          subject: `[Ticket ${tag} ${input.kind}] ${input.subject}`,
          text: text.join('\n'),
          html,
        },
        { skip: reply },
      ),
    );
  } catch (error) {
    console.log('[support] failed to email ticket change:', error.message);
  }
}

/**
 * Notify the customer when an admin updates ticket fields or posts a comment.
 * Uses the same layout as other support emails.
 */
async function sendAdminTicketUpdateEmail(input) {
  const apiKey = process.env.RESEND_API_KEY;
  const supportInbox = process.env.SUPPORT_EMAIL;
  if (!apiKey || !supportInbox || !input.userEmail || !input.ticketId) return;

  const tag = `#${input.number}`;
  const greeting = 'Hi,';
  const isComment = input.kind === 'comment';
  const title = isComment
    ? `New update on your request ${tag}`
    : `Update on your request ${tag}`;
  const intro = isComment
    ? `Our support team sent an update on your ticket ${tag}.`
    : `Our support team updated your ticket ${tag}.`;

  const changeRows = Array.isArray(input.changes)
    ? input.changes.map((change) => [change.label, `${change.from} → ${change.to}`])
    : [];

  const textParts = [greeting, '', intro, '', `Subject: ${input.subject}`];
  if (changeRows.length) {
    textParts.push('', 'What changed:');
    for (const [label, value] of changeRows) textParts.push(`${label}: ${value}`);
  }
  if (isComment && input.commentText) {
    textParts.push('', 'Update from support:', stripMarkdown(input.commentText));
  }
  textParts.push('', 'You can reply to this email if you need anything else.');

  const htmlParts = [
    `<p style="margin:0 0 12px">${escapeHtml(greeting)}</p>`,
    `<p style="margin:0 0 12px">${escapeHtml(intro)}</p>`,
    table([
      ['Ticket', tag],
      ['Subject', input.subject],
      ...changeRows,
    ]),
  ];
  if (isComment && input.commentText) {
    htmlParts.push(heading('Update from support'), markdownToHtml(input.commentText));
  }
  htmlParts.push(
    `<p style="margin:20px 0 0;color:#71717a;font-size:14px">You can reply to this email if you need anything else.</p>`,
  );

  try {
    await sendCustomerTicketEmail({
      ticketId: input.ticketId,
      ticketNumber: input.number,
      to: input.userEmail,
      subject: `${title}: ${input.subject}`,
      text: textParts.join('\n'),
      html: layout(title, htmlParts.join('')),
    });
  } catch (error) {
    console.log('[support] failed to email customer about admin ticket update:', error.message);
  }
}

/**
 * Sends support-inbox + user confirmation. Returns true only when the support
 * inbox email went out.
 */
async function sendTicketEmails(input) {
  const apiKey = process.env.RESEND_API_KEY;
  const supportInbox = process.env.SUPPORT_EMAIL;
  if (!apiKey || !supportInbox) {
    console.log('[support] RESEND_API_KEY or SUPPORT_EMAIL missing, ticket saved without email');
    return false;
  }

  const from = fromAddress();
  const tag = `#${input.number}`;
  const sections = accountSections(input);
  const customerName = input.diagnostics?.profile?.fullName;
  const screenshots = input.attachments?.length ? `${input.attachments.length} attached` : 'None';

  const supportText = [
    `Ticket ${tag}: ${input.subject}`,
    `Topic: ${humanize(input.category)}`,
    `Screenshots: ${screenshots}`,
    '',
    'SUMMARY',
    stripMarkdown(input.summary),
    ...sections.flatMap((section) => [
      '',
      section.title.toUpperCase(),
      ...section.rows.map(([label, value]) => `${label}: ${value}`),
    ]),
    '',
    'CONVERSATION',
    input.transcript?.length
      ? input.transcript
          .map((m) => `${m.role === 'user' ? 'Customer' : 'Assistant'}: ${stripMarkdown(m.text)}`)
          .join('\n\n')
      : 'Not included',
  ].join('\n');

  const supportHtml = layout(
    `Ticket ${tag}: ${input.subject}`,
    [
      table([
        ['From', customerName ? `${customerName} <${input.userEmail}>` : input.userEmail],
        ['Topic', humanize(input.category)],
        ['Screenshots', screenshots],
      ]),
      heading('Summary'),
      markdownToHtml(input.summary),
      ...sections.flatMap((section) => [heading(section.title), table(section.rows)]),
      heading('Conversation'),
      transcriptHtml(input.transcript),
    ].join(''),
  );

  const emailAttachments = (input.attachments || []).map((a) => ({
    filename: a.filename,
    content: Buffer.isBuffer(a.content) ? a.content.toString('base64') : a.content,
  }));

  let delivered = false;
  try {
    await sendResendEmail(
      withExchangeBcc({
        from,
        to: [supportInbox],
        reply_to: input.userEmail,
        subject: `[Ticket ${tag}] ${input.subject}`,
        text: supportText,
        html: supportHtml,
        ...(emailAttachments.length ? { attachments: emailAttachments } : {}),
      }),
    );
    delivered = true;
  } catch (error) {
    console.log('[support] failed to email support inbox:', error.message);
  }

  const greeting = customerName ? `Hi ${customerName.split(' ')[0]},` : 'Hi,';
  const confirmationIntro = `Thanks for reaching out. Your support ticket ${tag} is in. A Tab Up support representative will be in touch within 72 hours at this email address.`;

  if (input.ticketId && input.userEmail) {
    try {
      await sendCustomerTicketEmail({
        ticketId: input.ticketId,
        ticketNumber: input.number,
        to: input.userEmail,
        subject: `We got your request ${tag}: ${input.subject}`,
        text: [
          greeting,
          '',
          confirmationIntro,
          '',
          'What you sent us:',
          stripMarkdown(input.summary),
          '',
          'You can reply to this email to add anything else.',
        ].join('\n'),
        html: layout(
          `We got your request ${tag}`,
          [
            `<p style="margin:0 0 12px">${escapeHtml(greeting)}</p>`,
            `<p style="margin:0 0 12px">${escapeHtml(confirmationIntro)}</p>`,
            heading('What you sent us'),
            `<p style="margin:0 0 8px;font-weight:600">${escapeHtml(input.subject)}</p>`,
            markdownToHtml(input.summary),
            `<p style="margin:20px 0 0;color:#71717a;font-size:14px">You can reply to this email to add anything else.</p>`,
          ].join(''),
        ),
      });
    } catch (error) {
      console.log('[support] failed to send confirmation email:', error.message);
    }
  }

  return delivered;
}

module.exports = {
  sendTicketEmails,
  sendTicketChangeEmail,
  sendAdminTicketUpdateEmail,
  forwardInboundTicketEmailToExchange,
};
