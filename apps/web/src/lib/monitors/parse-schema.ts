import { z } from "zod"

/**
 * Schema for AI-parsed alert intent. The user describes what they want in
 * plain language ("alert me if I spend more than $300 on dining this
 * month") and the model extracts one of these two shapes. Every field maps
 * 1:1 to BudgetMonitorConfig / DateMonitorConfig so the parsed result can be
 * edited in place (as chips) and saved without any reshaping.
 */

export const signalChipSchema = z.object({
  value: z.string().describe("The keyword itself, lowercase where natural (e.g. 'home depot', 'fish')."),
  kind: z.enum(["literal", "semantic", "tag", "group"]).optional(),
  exclude: z.boolean().optional(),
  terms: z.array(z.string()).optional(),
  scope: z.enum(["receipt", "item"]).optional(),
  itemTerms: z.array(z.string()).optional(),
  avoid: z.array(z.string()).optional(),
  resolved: z.boolean().optional(),
})

export const budgetIntentSchema = z.object({
  kind: z.literal("budget"),
  name: z.string().describe("Short human-readable name for this alert, e.g. 'Dining budget'"),
  matchValues: z
    .array(signalChipSchema)
    .describe(
      "Keyword chips defining this alert's scope - fires if spend on ANY chip crosses the threshold. Empty array tracks total spending. Split multiple stores/categories joined by 'and'/'or'/commas (e.g. 'salmon or tuna') into separate chips.",
    ),
  amount: z
    .number()
    .min(0)
    .describe("The dollar threshold that triggers the alert. Use 0 only when trackOnly is true (no threshold)."),
  period: z
    .enum(["weekly", "monthly", "annual"])
    .describe("How often the budget resets. Default to 'monthly' if unspecified."),
  trackOnly: z
    .boolean()
    .optional()
    .default(false)
    .describe("True only if the user wants to track/watch spending with no alert threshold (e.g. no dollar amount mentioned)."),
  metric: z
    .enum(["spend", "avg_price", "purchases"])
    .optional()
    .describe(
      "What a tracker charts over time (only meaningful when trackOnly is true). 'spend' = total spent (default), 'avg_price' = average price paid per item, so price changes over time are visible, 'purchases' = how often it was bought.",
    ),
  objective: z
    .string()
    .optional()
    .describe(
      "A short plain-language description of what to track, e.g. 'home repairs that may be tax deductible'. Keep all context the user gave (addresses, 'including mileage'). It is used as the scope itself when matchValues is empty, so leave matchValues empty for objective-style requests.",
    ),
  taxYear: z
    .number()
    .int()
    .nullable()
    .optional()
    .describe("A specific calendar year (e.g. 2025) to track instead of a recurring period. Use for tax questions."),
})

export const signalReferenceSchema = z.object({
  id: z.string().optional(),
  kind: z.enum(["url", "phone", "address", "email", "note"]),
  label: z.string().optional(),
  value: z.string(),
})

export const dateIntentSchema = z.object({
  kind: z.literal("date"),
  name: z.string().describe("Short human-readable label for this reminder, e.g. 'REI return deadline'"),
  dueDate: z.string().describe("The date being tracked, in ISO 8601 format YYYY-MM-DD"),
  reminderDaysBefore: z
    .number()
    .int()
    .min(0)
    .max(60)
    .describe("How many days before dueDate to send the reminder. Default to 3 if unspecified."),
  vendorName: z.string().nullable().describe("Vendor/store name mentioned, if any, otherwise null"),
  recurring: z
    .boolean()
    .optional()
    .default(false)
    .describe(
      "True if this repeats on a schedule rather than happening once - subscriptions, rent, memberships, recurring bills. False for one-time things like return windows or warranty deadlines.",
    ),
  cadence: z
    .enum(["monthly", "annual"])
    .optional()
    .describe("How often it repeats, only meaningful when recurring is true. Default to 'monthly' if unspecified (e.g. most subscriptions)."),
  references: z.array(signalReferenceSchema).optional().describe("Leave unset; users add supporting links/phones/addresses manually."),
})

export const monitorIntentSchema = z.discriminatedUnion("kind", [budgetIntentSchema, dateIntentSchema])

export type SignalChipIntent = z.infer<typeof signalChipSchema>
export type BudgetIntent = z.infer<typeof budgetIntentSchema>
export type DateIntent = z.infer<typeof dateIntentSchema>
export type MonitorIntent = z.infer<typeof monitorIntentSchema>

// Keep chip wording (literal/semantic) - vibe defers classification to
// resolve-chips, which we have not ported yet.
export const MONITOR_INTENT_PROMPT = `You turn a plain-language request into a structured spending alert or date reminder.

Today's date is {TODAY}. Resolve relative dates ("in two weeks", "next Friday", "March 5th") against it.

Choose "budget" when the user wants to be notified about spending crossing a dollar threshold, recurring weekly, monthly, or annually.
Choose "date" when the user wants a one-time reminder tied to a specific date (return windows, warranty expirations, bill due dates, etc.).

Rules:
- For ordinary scopes, fill matchValues with plain keywords for what to track ("groceries", "Home Depot", "salmon"), and put anything the user says to leave out (e.g. "but not alcohol") into matchValues as a chip with exclude set to true.
- When the request is a judgment a keyword cannot express ("tax-deductible expenses for my rental property", "business meals"), set "objective" to a short description that keeps every detail the user gave (addresses, "including mileage", years) and leave matchValues EMPTY. Only add a keyword to an objective signal when the user explicitly asks to limit it to a specific store or category, or as an exclusion.
- Set "taxYear" to the calendar year when the user asks about a specific year ("my 2025 deductions", "last year's taxes"); otherwise leave it unset.
- Normalize each chip's value to lowercase, singular where natural (e.g. "groceries" not "Groceries", "whole foods" not "Whole Foods"). Split out separate categories/vendors joined by "and"/"or"/commas into separate chips (e.g. "salmon or tuna" → two semantic chips).
- Infer period from phrasing: "a week"/"weekly" → "weekly", "a month"/"monthly" → "monthly", "a year"/"annually"/"yearly"/"per year" → "annual". Default period to "monthly" and reminderDaysBefore to 3 when not stated.
- Keep "name" short (2-4 words) and human readable.
- If the request is ambiguous between budget and date, prefer budget when a dollar amount is present, date when a calendar date is present.
- For budget alerts, set trackOnly to true when the user just wants to watch/track/monitor spending (e.g. "track my home improvement spending", "keep an eye on salmon purchases") without mentioning any dollar threshold. In that case still pick a reasonable placeholder amount for the amount field, but trackOnly means it will not be used to send an alert.
- For trackers (trackOnly true), set metric to "avg_price" when the user wants to see how the price of something changes ("how much I pay for eggs over time", "is coffee getting more expensive"), "purchases" when they care about how often they buy something, otherwise omit it (defaults to total spend).
- For date reminders, set recurring to true for anything that repeats on its own - subscriptions ("Netflix renews monthly", "remind me about my gym membership"), rent, insurance premiums, recurring bills. Set cadence to "annual" only when the user says yearly/annually (e.g. domain renewal, annual insurance); otherwise default cadence to "monthly". Keep recurring false for one-time things like return windows, warranty deadlines, or a single bill due once.`
