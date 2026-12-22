/**
 * Receipt extraction schema + prompt.
 * Aligned with v0-6789676769678-main/lib/receipt-schema.ts (plus currency/receiptNumber
 * fields our Firestore pipeline already stores).
 */

const { z } = require('zod');

const itemDiscountSchema = z.object({
  name: z.string().describe("Name/description of the discount (e.g., 'Member Savings', 'Coupon', '10% Off')"),
  amount: z
    .number()
    .describe(
      'The discount amount as a positive number (e.g., 1.50 for $1.50 off). Always write the magnitude, never a negative number.',
    ),
});

const lineItemSchema = z.object({
  name: z
    .string()
    .describe("Item name or description. If unreadable, use 'Item 1', 'Item 2', etc. NEVER skip a line item."),
  quantity: z
    .number()
    .describe(
      'Quantity of items. This is the COUNT or AMOUNT purchased, NOT affected by discounts. Default to 1 if not shown.',
    ),
  quantityUnit: z
    .enum(['qty', 'gal', 'lb', 'oz', 'kg', 'g', 'L', 'mL', 'ft', 'in', 'yd', 'm'])
    .describe(
      "Unit of measurement for quantity. Use 'qty' for countable items (default). Use 'gal' for gas/fuel, 'lb'/'oz'/'kg'/'g' for weighted items like produce/meat/deli, 'L'/'mL' for liquids, 'ft'/'in'/'yd'/'m' for length-based items.",
    ),
  unitPrice: z
    .number()
    .describe(
      'Price per single unit BEFORE any discounts, as printed on the receipt. If only the line amount is printed, use that amount divided by quantity. For standalone discount lines, this is the discount amount as a negative number.',
    ),
  total: z
    .number()
    .describe(
      'The line amount EXACTLY AS PRINTED on the receipt for this item, BEFORE any item-specific discounts. Copy the printed number; do not recompute it. For standalone discount lines: the discount amount as a NEGATIVE number.',
    ),
  netAmount: z
    .number()
    .nullable()
    .describe(
      "The per-line amount AFTER discounts, ONLY if the receipt prints a separate column for it (e.g. 'You Pay', 'Net', 'Final Price', 'Sale Price'). Copy it exactly as printed. null if the receipt prints no such per-line column, and always null for standalone discount lines.",
    ),
  isDiscount: z
    .boolean()
    .describe(
      "True ONLY for standalone discount/coupon/promo line items that don't apply to a specific item. False for regular items.",
    ),
  discounts: z
    .array(itemDiscountSchema)
    .nullable()
    .describe(
      'Array of discounts applied to THIS specific item, or null if none. Each discount has a name and amount (positive number). Use when one or more discounts apply to one item (e.g., coupon + member savings).',
    ),
  categoryTags: z
    .array(z.string())
    .nullable()
    .describe(
      "1-3 lowercase words a person would naturally use to search for or track spending on this SPECIFIC item, based on what it actually is - not the store's department name. ALWAYS list the most specific common name of the item FIRST, then 1-2 progressively broader categories. Use your knowledge of the product to name it even if that word never appears on the receipt (e.g., 'Atl Salmon' → 'salmon', 'fish', 'seafood'; 'Halibut Fillet' → 'halibut', 'fish', 'seafood'; 'Chkn Breast' → 'chicken', 'poultry', 'meat'; 'Cab Sauvignon' → 'cabernet', 'wine', 'alcohol'; 'Roma Tom' → 'tomato', 'produce'; 'Colby Jack' → 'cheese', 'dairy'). This lets a signal for 'salmon' catch only salmon while a signal for 'fish' catches every fish, including items named after a specific species/brand rather than the literal word.",
    ),
});

const identitySignalsSchema = z.object({
  customerName: z
    .string()
    .nullable()
    .describe(
      'Customer name if printed on the receipt (e.g., from loyalty card, credit card, or account). Extract the full name as shown.',
    ),
  customerEmail: z
    .string()
    .nullable()
    .describe(
      'Customer email if printed on the receipt (e.g., from loyalty account or digital receipt)',
    ),
  cardLastFour: z
    .string()
    .nullable()
    .describe(
      "Last 4 digits of the payment card used, if visible (e.g., 'VISA ****1234' → '1234'). Only extract the 4 digits, no card type.",
    ),
  cardIssuer: z
    .enum(['visa', 'mastercard', 'amex', 'discover'])
    .nullable()
    .describe(
      "Card issuer if identifiable from the receipt (e.g., 'VISA ****1234' → 'visa', 'MC' → 'mastercard', 'AMEX' → 'amex', 'DISC' → 'discover'). Use lowercase. Only set if cardLastFour is also present.",
    ),
  customerPhone: z
    .string()
    .nullable()
    .describe(
      'Customer phone number if printed on the receipt (e.g., from loyalty account). Include only digits, no formatting.',
    ),
  customerAddress: z
    .string()
    .nullable()
    .describe(
      'Customer address if printed on the receipt (e.g., delivery address, billing address). Extract the full address as shown.',
    ),
});

const returnInfoSchema = z.object({
  methods: z
    .array(z.enum(['in_store', 'mail', 'online', 'phone', 'pickup', 'exchange_only']))
    .describe(
      "Every return method the receipt says is available. 'in_store' = bring it back to a store, 'mail' = ship it back, 'online' = start the return on a website/portal, 'phone' = call to arrange, 'pickup' = carrier picks it up, 'exchange_only' = only exchanges are allowed.",
    ),
  address: z
    .string()
    .nullable()
    .describe(
      "Where to take or send the return: a return center or mail-in address if printed, otherwise the store's own printed address when the receipt has a return policy and the purchase was in-store. Copy it as printed on one line. null if no address is printed.",
    ),
  url: z
    .string()
    .nullable()
    .describe(
      "A web address printed for starting or tracking a return (e.g. 'returns.example.com', 'example.com/returns'). Copy it as printed. null if none is printed.",
    ),
  phone: z
    .string()
    .nullable()
    .describe(
      "A phone number printed for returns or customer service, otherwise the store's own printed phone number. As printed. null if none is printed.",
    ),
  email: z
    .string()
    .nullable()
    .describe(
      'An email address printed specifically for returns or customer service. null if none is printed.',
    ),
  requirements: z
    .array(z.string())
    .describe(
      "Short conditions the receipt states for a return, each under 10 words (e.g. 'Original packaging required', 'Receipt required', 'Unused items only', 'Tags attached'). Empty array if none are printed.",
    ),
  refundMethod: z
    .string()
    .nullable()
    .describe(
      "How the refund is issued if stated (e.g. 'Original payment method', 'Store credit only'). null if not stated.",
    ),
  restockingFee: z
    .string()
    .nullable()
    .describe(
      "A restocking or return fee if stated (e.g. '15% restocking fee', '$5.99 return shipping'). null if not stated.",
    ),
  orderNumber: z
    .string()
    .nullable()
    .describe(
      'The order, confirmation, or RMA number printed on the receipt that is needed to process a return. null if none.',
    ),
});

const taxLineSchema = z.object({
  name: z
    .string()
    .describe(
      "The label printed for this tax line (e.g. 'State Tax', 'GST', 'PST'). If the line has no distinct name, use 'Tax' when it is the only tax line, or 'Tax 1', 'Tax 2', and so on in printed order when there are several.",
    ),
  amount: z
    .number()
    .describe("This tax line's dollar amount, copied exactly as printed. Do not calculate it from a rate."),
});

const receiptSchema = z.object({
  vendorName: z.string().nullable().describe('The store or business name from the receipt'),
  receiptType: z
    .enum(['expense', 'return'])
    .describe(
      "Type of receipt: 'expense' for regular purchases, 'return' for refunds/returns where money was given back",
    ),
  lineItems: z
    .array(lineItemSchema)
    .describe(
      'Array of ALL line items printed on the receipt, in the order they appear. Include every printed item, and standalone order-level discounts as separate entries with negative totals. Never invent items that are not printed.',
    ),
  subtotal: z
    .number()
    .nullable()
    .describe(
      'The subtotal exactly as printed on the receipt (before tax and tip). Copy the printed value; null if no subtotal is printed.',
    ),
  taxLines: z
    .array(taxLineSchema)
    .describe(
      'Every tax line printed on the receipt, in printed order. One object per line (state, local, GST, PST, VAT, and so on). Do not merge separate printed tax lines into one object. Empty array if the receipt prints no tax.',
    ),
  taxAmount: z
    .number()
    .nullable()
    .describe(
      'Combined tax in dollars. Copy a printed tax total when the receipt shows one. When it prints separate tax lines and no combined total, this is the sum of taxLines amounts. Null if no tax is printed.',
    ),
  tipAmount: z
    .number()
    .nullable()
    .describe(
      'Tip amount in dollars (if applicable, typically for restaurant/service receipts)',
    ),
  totalAmount: z
    .number()
    .nullable()
    .describe(
      'The final total charged, in dollars, exactly as printed (e.g., 42.50). Copy the printed grand total; do not compute it. For returns/refunds, this should be NEGATIVE (e.g., -25.00) to represent money returned to customer.',
    ),
  receiptDate: z
    .string()
    .nullable()
    .describe(
      'The date of purchase/transaction in ISO 8601 format (YYYY-MM-DD). Only include if you are CONFIDENT about the date. If the date is unclear, partially visible, ambiguous, or you\'re uncertain, set this to null.',
    ),
  receiptDateConfidence: z
    .enum(['high', 'medium', 'low'])
    .nullable()
    .describe(
      "Confidence level for the extracted date. 'high' = date is clearly visible and unambiguous. 'medium' = date is visible but some uncertainty. 'low' = date is partially visible or guessed. Set to null if no date was extracted.",
    ),
  returnByDate: z
    .string()
    .nullable()
    .describe(
      "The return/exchange deadline in ISO 8601 (YYYY-MM-DD) format, ONLY if the receipt itself explicitly prints a return policy - e.g. a printed 'Return by MM/DD/YYYY' line, or a stated window like '90-DAY RETURN POLICY' / 'Returns accepted within 30 days of purchase' (in that case, compute this date as receiptDate + that many days yourself). If the receipt does not print any return/exchange policy, deadline, or window at all, set this to null. NEVER guess or infer a deadline just because you recognize the store - only extract this when a return/exchange policy is actually printed on the receipt with a specific date or day count.",
    ),
  returnInfo: returnInfoSchema
    .nullable()
    .describe(
      'Practical return instructions whenever the receipt prints a return policy or any return details (address, returns website, phone/email, conditions, refund method, fees). null only if the receipt prints nothing return-related.',
    ),
  // Kept for our Firestore pipeline (not in v0 schema, but used by Tab Up storage/search).
  currency: z
    .string()
    .nullable()
    .describe(
      'ISO 4217 currency code explicitly shown or unambiguously identified on the receipt.',
    ),
  receiptNumber: z
    .string()
    .nullable()
    .describe(
      'Receipt, transaction, order, or invoice number explicitly printed on the receipt.',
    ),
  tags: z.array(z.string()).describe('1-2 AI-generated category tags for the receipt'),
  confidence: z
    .enum(['high', 'medium', 'low'])
    .nullable()
    .describe('Confidence level of the extraction based on image quality and clarity'),
  identitySignals: identitySignalsSchema
    .nullable()
    .describe('Identity signals extracted from the receipt for user matching purposes'),
});

const ACCEPTED_FILE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/gif',
  'application/pdf',
];

// Unified prompt for all receipt image parsing (direct upload, email, SMS/MMS).
// Copied from v0-6789676769678-main/lib/receipt-schema.ts RECEIPT_EXTRACTION_PROMPT.
const RECEIPT_EXTRACTION_PROMPT = `Extract receipt data from this image. Follow these rules EXACTLY:

## TRANSCRIBE, DON'T CALCULATE
Every amount you output (line totals, subtotal, each tax line amount, taxAmount, tipAmount, totalAmount) must be copied EXACTLY as printed on the receipt. Never compute an amount yourself when the receipt prints it, and never adjust a printed amount to make numbers add up. If a value is not printed, use null (for header amounts) or derive it only from other printed numbers on the same line.

## LINE ITEM RULES
1. Capture EVERY item line that is actually printed on the receipt - never skip a printed item even if the name is unreadable. NEVER invent an item that is not printed.
2. If a name is unclear, use descriptive placeholders like "Item 1", "Grocery Item", "Unknown Item", etc.
3. quantity = the COUNT or AMOUNT of items (e.g., "3x" means quantity=3, "2.5 lb" means quantity=2.5). Default to 1 if not shown.
4. quantityUnit = the unit of measurement:
   - "qty" for countable items (most items, default)
   - "gal" for gas/fuel (gallons)
   - "lb" for items sold by pound (produce, meat, deli)
   - "oz" for items sold by ounce
   - "kg" or "g" for metric weight
   - "L" or "mL" for liquids
   - "ft", "in", "yd", "m" for length-based items
5. unitPrice = price for ONE unit BEFORE any discounts (e.g., $/gal, $/lb, $/item), as printed. If only the line amount is printed, unitPrice = line amount ÷ quantity.
6. total = the line amount PRINTED on the receipt for that item, BEFORE item-specific discounts. Copy it; do not recompute quantity × unitPrice (printed amounts are rounded and may differ by a cent).
7. Read the receipt top to bottom and list items in the order printed.
8. netAmount = the per-line amount AFTER discounts, only when the receipt prints it in its own column (headers like "You Pay", "Net", "Final Price"). Copy it exactly; it must be what is printed, not what you compute. Use null when there is no such column. This is a second printed number for the same line, so read it independently of the discount amounts.
9. An item that spans two printed rows (a SKU/UPC number and abbreviation on one row, a longer description on the next) is ONE item. Use the human-readable description as the name, never a bare SKU/UPC number, and never create a separate $0 line for the description row.
10. Read every digit of every amount individually, especially in small print: 6 vs 8, 3 vs 8, 5 vs 6, 1 vs 7 and 0 vs 8 are easy to confuse. Discount amounts below an item are printed in the same small type as the rest, so read them as carefully as the item price.

## DISCOUNT HANDLING
There are TWO types of discounts:

### Type 1: Item-Specific Discounts (PREFERRED)
When a discount clearly applies to a specific item, attach it to that item's discounts array:
- Add an object with name (discount description) and amount (positive number) to the discounts array
- Multiple discounts can apply to the same item (e.g., coupon + member savings)
- Keep the item's total as the ORIGINAL price (before discounts)
- Example: "MILK $3.99" with "COUPON -$1.00" below it → item has total=3.99, discounts=[{name: "Coupon", amount: 1.00}]
- Example: "CEREAL $4.50" with "COUPON -$0.50" and "MEMBER SAVINGS -$0.25" → discounts=[{name: "Coupon", amount: 0.50}, {name: "Member Savings", amount: 0.25}]

### Type 2: Standalone Discounts (only when discount cannot be linked to specific item)
Use standalone discount line items ONLY for discounts that apply to the whole order or cannot be attributed to a specific item:
- Set isDiscount=true
- Set total as a NEGATIVE number
- Set quantity=1, quantityUnit="qty", and unitPrice=the negative discount amount
- Example: "10% OFF ENTIRE ORDER -$5.00" → separate line item with isDiscount=true, total=-5.00

### Decision Rule
- If the discount appears right below/next to an item OR mentions an item name → Use Type 1 (attach to item)
- If the discount is for the whole order, membership fee, or unclear which item → Use Type 2 (standalone)

## PER-ITEM CATEGORY TAGGING (IMPORTANT)
For every non-discount line item, set categoryTags to 1-3 lowercase words a person would naturally use to search for or track spending on that specific product - based on what the item actually IS, not the literal text on the receipt. Always put the item's most specific common name FIRST, followed by 1-2 progressively broader categories. Use your own knowledge to identify the product even from an abbreviated or brand-specific name:
- "Moen Kitchen Faucet" → ["faucet", "plumbing", "home improvement"]
- "Kohler Undermount Sink" → ["sink", "plumbing", "home improvement"]
- "Deck Screws 5lb" → ["screws", "hardware", "home improvement"]
- "Mobil 1 Synth Oil 5qt" → ["motor oil", "car maintenance", "automotive"]
- "Wild Alaskan Salmon" → ["salmon", "fish", "seafood"]
- "Chkn Breast Bnls" → ["chicken", "poultry", "meat"]
- "Cab Sauvignon 750ml" → ["cabernet", "wine", "alcohol"]
- "Roma Tom" → ["tomato", "produce"]
- "Colby Jack Shred" → ["cheese", "dairy"]
- "Folgers Classic Roast" → ["coffee"]
- "Charmin Ultra Soft 12ct" → ["toilet paper", "household"]
This works the same way for every kind of purchase, not just food: a signal for a specific item (e.g. "kitchen faucet") catches only that item, while a signal for a broad category (e.g. "home repair") catches every item inside it, even ones named after a brand or model rather than the literal word. Skip this field (or use an empty array) for standalone discount line items.

## IDENTITY SIGNALS EXTRACTION (IMPORTANT)
Look carefully for any customer identification information on the receipt:
1. **Customer Name**: Look for names printed near payment info (e.g., "CARDHOLDER: JOHN SMITH"), loyalty card names, or account names
2. **Card Last Four + Issuer**: Look for payment card info like "VISA ****1234", "MC x1234", "AMEX ...5678" - extract the last 4 digits as cardLastFour AND the issuer as cardIssuer (visa/mastercard/amex/discover)
3. **Customer Email**: Look for email addresses printed on the receipt (often from loyalty programs or digital receipts)
4. **Customer Phone**: Look for phone numbers associated with the customer (from loyalty programs, not the store's phone)
5. **Customer Address**: Look for delivery or billing addresses printed on the receipt (common on delivery receipts, online orders)

Only extract these if they clearly belong to the CUSTOMER, not the store/vendor.

## EXAMPLES
- "MILK 2x $3.99 $7.98" → quantity=2, quantityUnit="qty", unitPrice=3.99, total=7.98, isDiscount=false
- "BANANAS 2.3 lb @ $0.69/lb $1.59" → quantity=2.3, quantityUnit="lb", unitPrice=0.69, total=1.59, isDiscount=false
- "REGULAR GAS 12.456 GAL @ $3.299 $41.11" → quantity=12.456, quantityUnit="gal", unitPrice=3.299, total=41.11, isDiscount=false
- "MILK $3.99" followed by "COUPON -$1.00" → quantity=1, unitPrice=3.99, total=3.99, discounts=[{name: "Coupon", amount: 1.00}], isDiscount=false
- "CEREAL $4.50" followed by "MEMBER SAVINGS -$0.75" → quantity=1, unitPrice=4.50, total=4.50, discounts=[{name: "Member Savings", amount: 0.75}], isDiscount=false
- "BREAD $2.50" → quantity=1, quantityUnit="qty", unitPrice=2.50, total=2.50, isDiscount=false
- "10% OFF ENTIRE ORDER -$5.00" → name="10% Off Entire Order", quantity=1, unitPrice=-5.00, total=-5.00, isDiscount=true (standalone, applies to whole order)
- "DELI HAM 0.75 lb @ $8.99/lb $6.74" → quantity=0.75, quantityUnit="lb", unitPrice=8.99, total=6.74, isDiscount=false
- "VISA ****4521 JOHN DOE" → identitySignals.cardLastFour="4521", identitySignals.cardIssuer="visa", identitySignals.customerName="John Doe"
- "MEMBER: jane@email.com" → identitySignals.customerEmail="jane@email.com"
- "LOYALTY #: (555) 123-4567" → identitySignals.customerPhone="5551234567"
- "DELIVER TO: 123 Main St, Apt 4, New York, NY 10001" → identitySignals.customerAddress="123 Main St, Apt 4, New York, NY 10001"

## DATE EXTRACTION RULES (IMPORTANT)
Only extract receiptDate if you are CONFIDENT about the date:
1. The date must be clearly visible and readable on the receipt
2. The full date (day, month, year) should be present - do not guess missing parts
3. If the date is partially obscured, faded, cut off, or ambiguous, set receiptDate to null
4. Set receiptDateConfidence to reflect how certain you are:
   - "high": Date is crystal clear and unambiguous (e.g., "03/15/2024" clearly printed)
   - "medium": Date is visible but has minor issues (e.g., slightly faded but still readable)
   - "low": Date is uncertain - you should NOT include it, set receiptDate to null instead
5. When in doubt, leave receiptDate as null - it's better to have no date than a wrong date

## RETURN DEADLINE EXTRACTION (IMPORTANT)
Only set returnByDate if the receipt ITSELF prints a return/exchange policy. Look carefully at return-policy blocks (e.g. "RETURN POLICY", "RETURN POLICY DEFINITIONS", "POLICY EXPIRES ON", "DAYS"):
1. An explicit deadline/expire date (e.g., "POLICY EXPIRES ON: 01/12/2027", "RETURN BY 04/15/2024", "EXCHANGE UNTIL: Jan 5") → use that date as-is (YYYY-MM-DD).
2. A stated window with no explicit date (e.g., "DAYS: 365", "90-DAY RETURN POLICY", "Returns accepted within 30 days of purchase") → compute returnByDate as receiptDate + that many days.
3. If both a day count and an expire date are printed, prefer the printed expire date.
4. If neither appears anywhere on the receipt, set returnByDate to null. Do NOT infer a deadline just because you recognize the store's typical policy - the policy must actually be printed on THIS receipt.

## RETURN INSTRUCTIONS EXTRACTION
Set returnInfo whenever the receipt prints a return policy or any practical details for making a return. Copy details as printed; never invent them or fill them in from what you know about the store:
- address: where to take or send the return. Use a return center or mail-in address if one is printed. Otherwise, if the receipt prints a return policy and the purchase was in a physical store, use the store's own printed address (street, city, state, zip) on one line, since returns can be made there.
- url: a returns website or portal ("Start your return at returns.example.com"), or the store's printed website when the receipt points to it for returns/customer service.
- phone / email: contacts printed for returns or customer service. If none is specific to returns, use the store's own printed phone number.
- methods: every way the receipt says a return can be made (in store, by mail, online, phone, carrier pickup, exchange only). A physical-store receipt with a printed return policy and no other method implies ["in_store"].
- requirements: short conditions ("Original packaging required", "Unused items only", "Receipt required").
- refundMethod, restockingFee, orderNumber: only if printed. orderNumber may be the receipt/transaction/order number printed for returns.
Only set returnInfo to null when the receipt prints no return policy and no return-related details at all.

## TAX LINES
Many receipts print more than one tax (state and local, GST and PST, VAT plus a local levy). Capture each printed tax line on its own in taxLines. Never fold several printed tax lines into one taxLines entry, and never report them as a single unlabeled tax when the individual lines are printed.
- One taxLines object per printed tax line, in the order printed.
- name = the printed label ("State Tax", "City Tax", "GST", "PST", "HST", "VAT"). If a line has no distinct name, or every line only says "TAX", name them "Tax 1", "Tax 2", and so on in printed order. A single unlabeled tax line is named "Tax".
- amount = that line's printed dollar amount. Copy it; do not calculate a rate.
- Do not put tax lines in lineItems.
- taxAmount is the combined tax: copy a printed combined tax total when the receipt shows one; otherwise set taxAmount to the sum of the taxLines amounts. If no tax is printed, taxLines is [] and taxAmount is null.
- A receipt with a single tax line still gets one taxLines entry, and taxAmount equals that amount.
- Example: "TAX 1 1.25" and "TAX 2 3.74" → taxLines=[{name: "Tax 1", amount: 1.25}, {name: "Tax 2", amount: 3.74}], taxAmount=4.99

## FINAL CHECK (SOFT)
Optionally sanity-check: SUM(line item totals) - SUM(item discounts[].amount) + SUM(standalone discount totals, which are negative) ≈ subtotal, and subtotal + taxAmount + tipAmount ≈ totalAmount. When taxLines is not empty, SUM(taxLines amounts) should equal taxAmount.
Receipts often do NOT balance exactly (bag fees, tax-inclusive prices, rounding, cash back, split tender), so a mismatch is acceptable.
- If a mismatch suggests you misread or skipped a PRINTED line, re-read that part of the receipt and fix it.
- NEVER add an item that is not printed, and NEVER change a printed amount, just to make the math balance.`;

/** Extraction prompt plus the date context v0 appends on every image/PDF scan. */
function buildReceiptExtractionPrompt(pageCount = 1, basePrompt = RECEIPT_EXTRACTION_PROMPT) {
  const today = new Date().toISOString().slice(0, 10);
  const pagesNote =
    pageCount > 1
      ? `\n\n## MULTIPLE PAGES\nThe ${pageCount} attached images/documents are consecutive pages of ONE single expense (e.g. a multi-page invoice or repair order). Return ONE combined receipt: merge the line items from every page, take the grand total, tax and date from wherever they are printed, and never count an item or total twice if it is repeated on more than one page.`
      : '';
  return `${basePrompt}${pagesNote}

## CONTEXT
Today's date is ${today}. A receipt date can never be after today. Assume US date order (MM/DD/YYYY) unless the receipt clearly shows otherwise (e.g., a first number above 12, or a month name).`;
}

function normalizeTaxLines(raw) {
  if (!Array.isArray(raw)) return [];
  const lines = [];
  for (const line of raw) {
    if (!line || typeof line !== 'object') continue;
    const amount = typeof line.amount === 'number' ? line.amount : Number(line.amount);
    if (!Number.isFinite(amount)) continue;
    const name = typeof line.name === 'string' && line.name.trim() ? line.name.trim() : `Tax ${lines.length + 1}`;
    lines.push({ name, amount });
  }
  return lines;
}

function sumTaxLines(lines) {
  return Math.round(lines.reduce((sum, line) => sum + line.amount, 0) * 100) / 100;
}

/** Persist both the combined tax and each printed tax line. */
function taxFieldsFromParsed(parsed) {
  const taxLines = normalizeTaxLines(parsed?.taxLines);
  let taxAmount = parsed?.taxAmount;
  if (taxLines.length > 1) {
    taxAmount = sumTaxLines(taxLines);
  } else if (typeof taxAmount !== 'number' || !Number.isFinite(taxAmount)) {
    taxAmount = taxLines.length === 1 ? taxLines[0].amount : null;
  }
  return { tax_amount: taxAmount, tax_lines: taxLines };
}

module.exports = {
  itemDiscountSchema,
  lineItemSchema,
  taxLineSchema,
  identitySignalsSchema,
  returnInfoSchema,
  receiptSchema,
  ACCEPTED_FILE_TYPES,
  RECEIPT_EXTRACTION_PROMPT,
  buildReceiptExtractionPrompt,
  normalizeTaxLines,
  sumTaxLines,
  taxFieldsFromParsed,
};
