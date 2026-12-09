/**
 * Support / troubleshooting tools for the assistant.
 */

const { tool } = require('ai');
const { z } = require('zod');
const { collectDiagnostics, listProblemReceipts } = require('../support/diagnostics');
const {
  findUserTicket,
  listUserTickets,
  setTicketAttachments,
} = require('../support/tickets-store');
const { deleteAttachments, storeChatImages } = require('../support/attachments');
const { sendTicketChangeEmail } = require('../support/ticket-email');
const {
  DEFAULT_TICKET_URGENCY,
  EDITABLE_TICKET_STATUS,
  MAX_ATTACHMENTS,
  TICKET_CATEGORIES,
  TICKET_URGENCIES,
} = require('../support/schema');

/**
 * @param {string} userId
 * @param {{ attachments?: Array<{ index: number, filename: string, base64: string, mediaType?: string }>, userEmail?: string }} [options]
 */
function createSupportTools(userId, options = {}) {
  const chatAttachments = options.attachments || [];

  return {
    getAccountDiagnostics: tool({
      description:
        "Read a snapshot of the user's setup and recent activity: their profile (full name, phone, account created date, onboarding status, identity signals), forwarding email addresses and phone numbers, receipt processing counts, when the last receipt arrived per channel (upload, email, SMS), and signal/alert status. Call this before guessing at the cause of any problem.",
      inputSchema: z.object({}),
      execute: async () => ({
        success: true,
        diagnostics: await collectDiagnostics(userId),
      }),
    }),

    listRecentFailures: tool({
      description:
        "List receipts that failed to process or have been stuck pending/processing for over 10 minutes, with the processing error and the channel they came from. Use for 'my receipt didn't import' problems.",
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Max receipts to return (default 10)'),
      }),
      execute: async ({ limit }) => {
        const failures = await listProblemReceipts(userId, limit ?? 10);
        return { success: true, count: failures.length, failures };
      },
    }),

    proposeSupportTicket: tool({
      description:
        "Draft a support ticket from this conversation for the user to review and send. Renders an editable card; nothing is submitted until the user confirms it. Call this when you cannot resolve the problem, after two failed attempts, or whenever the user asks to file a ticket, contact support, or talk to a person. The user's profile, account status, and diagnostics are attached to the ticket automatically, so never copy them into the summary.",
      inputSchema: z.object({
        subject: z
          .string()
          .min(1)
          .max(200)
          .describe(
            "Short, specific subject naming the actual problem, e.g. 'Forwarded receipts from Gmail not importing'. Never generic like 'Support request'.",
          ),
        summary: z
          .string()
          .min(1)
          .max(4000)
          .describe(
            "What needs help, written in the user's voice as 1-4 short plain-text sentences (no markdown, headings, bullets, or labels like 'Problem:'). Include only what is relevant to this issue: what is going wrong, what they expected, and, only if they actually happened, what was already tried and one or two specific findings (e.g. '3 receipts failed with a parsing error since Oct 20'). Omit anything unknown instead of writing placeholders like 'not specified'. Do not include the chat transcript, greetings, account details, IDs, or unrelated topics from earlier in the conversation. If the user only said they want to contact support, write one sentence stating what they need help with.",
          ),
        category: z.enum(TICKET_CATEGORIES),
      }),
      execute: async (draft) => ({
        success: true,
        draft: { ...draft, urgency: DEFAULT_TICKET_URGENCY },
      }),
    }),

    listMyTickets: tool({
      description:
        "List the user's own support tickets, newest first, with number, subject, status, topic, and urgency. Use it to find which ticket they mean before proposing an edit or close, or to answer 'what tickets do I have'.",
      inputSchema: z.object({
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Max tickets to return (default 10)'),
      }),
      execute: async ({ limit }) => {
        try {
          const tickets = await listUserTickets(userId, limit ?? 10);
          return {
            success: true,
            count: tickets.length,
            tickets: tickets.map(
              ({ id, number, subject, category, urgency, status, created_at }) => ({
                id,
                number,
                subject,
                category,
                urgency,
                status,
                created_at,
              }),
            ),
          };
        } catch (error) {
          console.log('[support] listMyTickets failed:', error.message);
          return { success: false, error: "Couldn't load your tickets right now." };
        }
      },
    }),

    proposeTicketEdit: tool({
      description:
        "Propose changes to one of the user's existing tickets. Renders an editable card with the new values; nothing is saved until the user confirms on the card. Identify the ticket by ticketId or ticketNumber. Pass only the fields that should change. Only tickets with status \"new\" can be edited; in_progress or closed tickets are refused. The card also lets the user remove screenshots or add more themselves. To add images the user attached to their chat message, call addScreenshotsToTicket instead. For removing photos only, set manageScreenshots to true and change no other fields.",
      inputSchema: z.object({
        ticketId: z.string().optional().describe('Ticket id'),
        ticketNumber: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('The ticket number shown to the user, e.g. 12'),
        subject: z.string().min(1).max(200).optional(),
        summary: z
          .string()
          .min(1)
          .max(4000)
          .optional()
          .describe('The full replacement summary, not a diff'),
        category: z.enum(TICKET_CATEGORIES).optional(),
        urgency: z.enum(TICKET_URGENCIES).optional(),
        manageScreenshots: z
          .boolean()
          .optional()
          .describe(
            'True when the user wants to add or remove screenshots; opens the card with no text changes',
          ),
      }),
      execute: async ({
        ticketId,
        ticketNumber,
        subject,
        summary,
        category,
        urgency,
        manageScreenshots,
      }) => {
        try {
          const ticket = await findUserTicket(userId, { ticketId, ticketNumber });
          if (!ticket) {
            return {
              success: false,
              error:
                "I couldn't find that ticket. Ask which one they mean, or call listMyTickets.",
            };
          }
          if (ticket.status !== EDITABLE_TICKET_STATUS) {
            return {
              success: false,
              error: `Ticket #${ticket.number} is ${ticket.status}, so it can't be edited. The team is already working on it; the user can send an update from My tickets or reply by email.`,
            };
          }
          if (
            !manageScreenshots &&
            subject === undefined &&
            summary === undefined &&
            category === undefined &&
            urgency === undefined
          ) {
            return {
              success: false,
              error: 'No changes were given. Ask what they want to change.',
            };
          }
          const draft = {
            subject: subject ?? ticket.subject,
            summary: summary ?? ticket.summary,
            category: category ?? ticket.category,
            urgency: urgency ?? ticket.urgency,
          };
          return {
            success: true,
            ticket: {
              id: ticket.id,
              number: ticket.number,
              subject: ticket.subject,
              summary: ticket.summary,
              category: ticket.category,
              urgency: ticket.urgency,
              attachments: ticket.attachments || [],
            },
            draft,
          };
        } catch (error) {
          console.log('[support] proposeTicketEdit failed:', error.message);
          return { success: false, error: "Couldn't look that ticket up right now." };
        }
      },
    }),

    addScreenshotsToTicket: tool({
      description:
        "Attach the images the user sent with their latest chat message to one of their existing new tickets as screenshots. This saves immediately, so call it only when the user asked to add the photos to a ticket. Identify the ticket by ticketId or ticketNumber. By default every image on the message is attached; pass attachmentIndexes to pick specific ones from the Attached files list. A ticket holds at most 5 screenshots, and only new tickets can change.",
      inputSchema: z.object({
        ticketId: z.string().optional().describe('Ticket id'),
        ticketNumber: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('The ticket number shown to the user'),
        attachmentIndexes: z
          .array(z.number().int().min(0))
          .max(MAX_ATTACHMENTS)
          .optional()
          .describe('Indexes from the Attached files list; omit to attach all images'),
      }),
      execute: async ({ ticketId, ticketNumber, attachmentIndexes }) => {
        if (chatAttachments.length === 0) {
          return {
            success: false,
            error:
              "There are no images on the user's latest message. Ask them to attach the photos to a chat message (the paperclip) and try again.",
          };
        }
        try {
          const ticket = await findUserTicket(userId, { ticketId, ticketNumber });
          if (!ticket) {
            return {
              success: false,
              error:
                "I couldn't find that ticket. Ask which one they mean, or call listMyTickets.",
            };
          }
          if (ticket.status !== EDITABLE_TICKET_STATUS) {
            return {
              success: false,
              error: `Ticket #${ticket.number} is ${ticket.status}, so screenshots can't be added this way. The team is already working on it; the user can send an update from My tickets or reply by email.`,
            };
          }

          const existing = ticket.attachments || [];
          const room = MAX_ATTACHMENTS - existing.length;
          if (room <= 0) {
            return {
              success: false,
              error: `Ticket #${ticket.number} already has ${MAX_ATTACHMENTS} screenshots, the maximum. They can remove one from the edit card first.`,
            };
          }

          const imageAttachments = chatAttachments.filter((a) =>
            String(a.mediaType || '').startsWith('image/'),
          );
          const wanted = attachmentIndexes
            ? imageAttachments.filter((attachment) =>
                attachmentIndexes.includes(attachment.index),
              )
            : imageAttachments;
          if (wanted.length === 0) {
            return {
              success: false,
              error: "None of those attachment indexes match the user's latest message.",
            };
          }

          const candidates = wanted.slice(0, room);
          const overflow = wanted.length - candidates.length;
          const { stored, skipped } = await storeChatImages(
            userId,
            candidates.map(({ filename, base64 }) => ({ filename, base64 })),
          );
          if (overflow > 0) {
            skipped.push(
              `${overflow} more image(s) wouldn't fit under the ${MAX_ATTACHMENTS}-screenshot limit`,
            );
          }
          if (stored.length === 0) {
            return {
              success: false,
              error: `Nothing was attached: ${skipped.join('; ')}.`,
            };
          }

          const saved = await setTicketAttachments(userId, ticket.id, [
            ...existing,
            ...stored,
          ]);
          if (!saved) {
            await deleteAttachments(
              userId,
              stored.map((attachment) => attachment.pathname),
            );
            return {
              success: false,
              error:
                'The ticket changed before I could save, so nothing was attached. Ask them to try again.',
            };
          }

          await sendTicketChangeEmail({
            kind: 'updated',
            number: ticket.number,
            subject: ticket.subject,
            summary: ticket.summary,
            category: ticket.category,
            urgency: ticket.urgency,
            userEmail: options.userEmail || '',
          });

          return {
            success: true,
            ticket: { id: ticket.id, number: ticket.number },
            added: stored.length,
            total: existing.length + stored.length,
            skipped,
          };
        } catch (error) {
          console.log('[support] addScreenshotsToTicket failed:', error.message);
          return { success: false, error: "Couldn't attach the screenshots right now." };
        }
      },
    }),

    proposeTicketClose: tool({
      description:
        "Propose closing (marking as resolved) one of the user's tickets. Tickets are never deleted, only closed. Renders a confirmation card; nothing is closed until the user confirms on the card. Identify the ticket by ticketId or ticketNumber.",
      inputSchema: z.object({
        ticketId: z.string().optional().describe('Ticket id'),
        ticketNumber: z
          .number()
          .int()
          .positive()
          .optional()
          .describe('The ticket number shown to the user'),
      }),
      execute: async ({ ticketId, ticketNumber }) => {
        try {
          const ticket = await findUserTicket(userId, { ticketId, ticketNumber });
          if (!ticket) {
            return {
              success: false,
              error:
                "I couldn't find that ticket. Ask which one they mean, or call listMyTickets.",
            };
          }
          if (ticket.status === 'closed') {
            return {
              success: false,
              error: `Ticket #${ticket.number} is already closed.`,
            };
          }
          return {
            success: true,
            ticket: {
              id: ticket.id,
              number: ticket.number,
              subject: ticket.subject,
              status: ticket.status,
            },
          };
        } catch (error) {
          console.log('[support] proposeTicketClose failed:', error.message);
          return { success: false, error: "Couldn't look that ticket up right now." };
        }
      },
    }),
  };
}

module.exports = { createSupportTools };
