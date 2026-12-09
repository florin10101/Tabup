import { generateText, Output } from "ai"
import { z } from "zod"

const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL!
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY!

// Schema for AI duplicate analysis response
const duplicateAnalysisSchema = z.object({
  isDuplicate: z.boolean().describe("Whether this appears to be a duplicate receipt"),
  confidence: z.enum(["high", "medium", "low"]).describe("Confidence level of the duplicate detection"),
  matchedReceiptId: z.string().nullable().describe("ID of the matched receipt if duplicate found"),
  reasoning: z.string().describe("Brief explanation of why this is or isn't a duplicate"),
  similarityScore: z.number().min(0).max(100).describe("Overall similarity percentage (0-100)"),
})

const DUPLICATE_CHECK_PROMPT = `You are an expert at detecting duplicate receipts. Given a new receipt and a list of existing receipts, determine if the new receipt is a duplicate of any existing one.

DUPLICATE INDICATORS (check these carefully):
1. **Same Vendor**: The store/business name is the same or very similar (e.g., "STARBUCKS" vs "Starbucks Coffee", "WALMART" vs "Wal-Mart", "imagenit" vs "Imagenit")
2. **Same Amount**: The total amount is identical or nearly identical (within $0.05 due to rounding)
3. **Same Date**: The receipt date is the same or within 1 day
4. **Same Items**: Similar line items or item count
5. **Same Tax/Subtotal**: Matching subtotal, tax, or tip amounts

DECISION RULES:
- If vendor + amount + date all match closely → HIGH confidence duplicate
- If vendor + amount match but date differs by 1-2 days → MEDIUM confidence duplicate (could be receipt re-scan)
- If only vendor matches but amount/date differ significantly → NOT a duplicate (regular repeat purchase)
- If amounts match but vendors differ → NOT a duplicate (coincidence)

RESPONSE REQUIREMENTS:
- Set isDuplicate to true only if you're reasonably confident it's the same transaction
- Provide the matchedReceiptId of the most likely duplicate
- Explain your reasoning briefly
- Give a similarityScore from 0-100

Remember: Regular repeat purchases (e.g., daily coffee) are NOT duplicates unless they have the exact same total and date.`

export interface ReceiptForDuplicateCheck {
  vendorName?: string | null
  totalAmount?: number | null
  receiptDate?: string | null
  subtotal?: number | null
  taxAmount?: number | null
  tipAmount?: number | null
  lineItems?: Array<{ name: string; total: number }> | null
}

export interface DuplicateCheckResult {
  isDuplicate: boolean
  confidence: "high" | "medium" | "low"
  matchedReceiptId: string | null
  reasoning: string
  similarityScore: number
}

interface ExistingReceipt {
  id: string
  vendor_name: string | null
  total_amount: number | null
  receipt_date: string | null
  subtotal: number | null
  tax_amount: number | null
  tip_amount: number | null
  line_items: Array<{ name: string; total: number }> | null
  created_at: string
}

/**
 * Check if a receipt is a potential duplicate of existing receipts for a user.
 * Uses AI to perform semantic comparison of receipt metadata.
 */
export async function checkForDuplicate(
  userId: string,
  newReceipt: ReceiptForDuplicateCheck
): Promise<DuplicateCheckResult | null> {
  try {
    // Fetch existing receipts from the user's database for AI comparison
    const ninetyDaysAgo = new Date()
    ninetyDaysAgo.setDate(ninetyDaysAgo.getDate() - 90)
    
    let queryUrl = `${SUPABASE_URL}/rest/v1/receipts?user_id=eq.${userId}&select=id,vendor_name,total_amount,receipt_date,subtotal,tax_amount,tip_amount,line_items,created_at&order=created_at.desc&limit=200`
    
    // If we have a receipt date, prioritize receipts around that date
    if (newReceipt.receiptDate) {
      const targetDate = new Date(newReceipt.receiptDate)
      const weekBefore = new Date(targetDate)
      weekBefore.setDate(weekBefore.getDate() - 7)
      queryUrl = `${SUPABASE_URL}/rest/v1/receipts?user_id=eq.${userId}&or=(receipt_date.gte.${weekBefore.toISOString().split('T')[0]},created_at.gte.${ninetyDaysAgo.toISOString()})&select=id,vendor_name,total_amount,receipt_date,subtotal,tax_amount,tip_amount,line_items,created_at&order=created_at.desc&limit=200`
    }
    
    console.log('[v0] Duplicate check: fetching existing receipts for AI comparison')
    
    const existingReceiptsResponse = await fetch(queryUrl, {
      headers: {
        'apikey': SUPABASE_SERVICE_KEY,
        'Authorization': `Bearer ${SUPABASE_SERVICE_KEY}`,
      },
    })

    if (!existingReceiptsResponse.ok) {
      console.error('[v0] Duplicate check: failed to fetch existing receipts')
      return null
    }
    
    const existingReceipts: ExistingReceipt[] = await existingReceiptsResponse.json()
    console.log('[v0] Duplicate check: fetched', existingReceipts.length, 'receipts for AI comparison')
    
    if (existingReceipts.length === 0) {
      return null
    }

    // Format the new receipt for AI analysis
    const newReceiptInfo = {
      vendorName: newReceipt.vendorName,
      totalAmount: newReceipt.totalAmount,
      receiptDate: newReceipt.receiptDate,
      subtotal: newReceipt.subtotal,
      taxAmount: newReceipt.taxAmount,
      tipAmount: newReceipt.tipAmount,
      lineItemsCount: newReceipt.lineItems?.length || 0,
      lineItemsSummary: newReceipt.lineItems?.slice(0, 5).map((item) => `${item.name}: $${item.total}`).join(', ') || 'N/A',
    }

    // Format existing receipts for AI comparison
    const existingReceiptsInfo = existingReceipts.map((r) => ({
      id: r.id,
      vendorName: r.vendor_name,
      totalAmount: r.total_amount,
      receiptDate: r.receipt_date,
      subtotal: r.subtotal,
      taxAmount: r.tax_amount,
      tipAmount: r.tip_amount,
      lineItemsCount: r.line_items?.length || 0,
      uploadedAt: r.created_at,
    }))

    console.log('[v0] Duplicate check: calling AI for analysis')
    const aiStartTime = Date.now()
    
    const { output: aiResult } = await generateText({
      model: "openai/gpt-6-luna",
      output: Output.object({
        schema: duplicateAnalysisSchema,
      }),
      messages: [
        {
          role: "system",
          content: DUPLICATE_CHECK_PROMPT,
        },
        {
          role: "user",
          content: `NEW RECEIPT TO CHECK:
${JSON.stringify(newReceiptInfo, null, 2)}

EXISTING RECEIPTS TO COMPARE AGAINST:
${JSON.stringify(existingReceiptsInfo, null, 2)}

Analyze if the new receipt is a duplicate of any existing receipt.`,
        },
      ],
    })

    const aiDuration = Date.now() - aiStartTime
    console.log('[v0] Duplicate check: AI analysis completed in', aiDuration, 'ms, result:', aiResult)
    
    if (aiResult) {
      return {
        isDuplicate: aiResult.isDuplicate,
        confidence: aiResult.confidence,
        matchedReceiptId: aiResult.matchedReceiptId,
        reasoning: aiResult.reasoning,
        similarityScore: aiResult.similarityScore,
      }
    }
    
    return null
  } catch (error) {
    console.error('[v0] Duplicate check: AI analysis failed', error)
    return null
  }
}
