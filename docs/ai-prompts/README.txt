Tab Up AI PROMPT INVENTORY
=============================

Branch reviewed: ai-agent
Purpose: Plain-text copies of the AI instructions currently present across Tab Up for client review.

ACTIVE RUNTIME PROMPTS
----------------------
01-receipt-image-extraction.txt
  Used when the LLM extracts structured data from receipt images and PDFs.
  Aligned with v0-6789676769678-main RECEIPT_EXTRACTION_PROMPT.

02-sms-receipt-extraction.txt
  Used when an inbound Twilio SMS contains a text expense.
  Aligned with v0 telnyx processTextReceiptInBackground prompt.

03-email-receipt-extraction.txt
  Used when an inbound email contains a text expense.
  Mirrors the v0 SMS text prompt (v0 has no separate email-text prompt).

04-receiptly-assistant-system.txt
  Main Tab Up Assistant system prompt. Runtime-only user profile, page context,
  attachment context, and current date are represented with {{PLACEHOLDERS}}.

05-assistant-utility-prompts.txt
  Focused prompts used when the Assistant reads an original receipt or searches the web.

06-assistant-tool-instructions.txt
  Tool descriptions supplied to the Assistant model for tool selection and safe actions.

DEFINED BUT NOT ACTIVE
----------------------
07-defined-but-inactive-prompts.txt
  Prompt constants found in the codebase that are not currently connected to a runtime
  model call. They are included so the review does not mistake them for active behavior.

NOTES
-----
- Zod output schemas are also supplied to the model by the AI SDK. They constrain the
  response shape but are not duplicated in full here as prose prompts.
- User messages, receipt contents, email bodies, SMS bodies, dates, and account data are
  runtime inputs and are represented as placeholders; no customer data or secrets are
  included in these files.
- These are review copies. The JavaScript/TypeScript source remains the runtime source of truth.

