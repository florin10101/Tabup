/**
 * Write tools for the receipt assistant (Firestore port of v0 SMS agent tools).
 */

const { tool } = require('ai');
const { z } = require('zod');
const { db } = require('../../config/firebase');
const { normalizeReceiptDate } = require('../../utils/duplicate-detection');
const { getManualReceiptSource, RECEIPT_SOURCES } = require('../../utils/receipt-source');
const {
  detectPotentialDuplicateSafely,
  findExactFileDuplicate,
} = require('../duplicate-detector');
const { syncAndListIrsRates } = require('../irs-rates');
const { findRateForDate } = require('../../utils/irs-rates');
const { applyMileageRateForDateChange } = require('../../utils/mileage-notes');
const { runAiExtraction } = require('../process-receipt');
const { LimitReachedError, limitToolOutput } = require('../billing/entitlements');
const { taxFieldsFromParsed } = require('../../utils/receipt-schema');
const {
  lineItemInputSchema,
  normalizeLineItems,
  computeSubtotalFromLineItems,
  isMileageReceipt,
  roundMoney,
} = require('../../utils/line-items');
const {
  maybeCreateReturnDeadlineMonitor,
  sweepBudgetMonitors,
  runPostReceiptMonitorHooks,
} = require('../monitors/sweep');
async function geocodeAddress(address) {
  const key = process.env.GOOGLE_MAPS_SERVER_API_KEY;
  if (!key) return null;

  const params = new URLSearchParams({
    address: String(address).trim(),
    key,
    region: (process.env.GOOGLE_MAPS_REGION || 'us').toLowerCase(),
    language: process.env.GOOGLE_MAPS_LANGUAGE || 'en',
  });
  const response = await fetch(`https://maps.googleapis.com/maps/api/geocode/json?${params}`);
  if (!response.ok) return null;
  const data = await response.json();
  const result = data.results?.[0];
  if (!result?.geometry?.location) return null;
  return {
    formatted: result.formatted_address,
    lat: result.geometry.location.lat,
    lon: result.geometry.location.lng,
  };
}

async function calculateDrivingDistance(from, to) {
  const GOOGLE_ROUTES_URL = 'https://routes.googleapis.com/directions/v2:computeRoutes';
  const apiKey = process.env.GOOGLE_MAPS_SERVER_API_KEY;

  if ((process.env.MAP_PROVIDER || '').toLowerCase() === 'google' && apiKey) {
    const response = await fetch(GOOGLE_ROUTES_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Goog-Api-Key': apiKey,
        'X-Goog-FieldMask': 'routes.distanceMeters',
      },
      body: JSON.stringify({
        origin: { location: { latLng: { latitude: from.lat, longitude: from.lon } } },
        destination: { location: { latLng: { latitude: to.lat, longitude: to.lon } } },
        travelMode: 'DRIVE',
        routingPreference: 'TRAFFIC_UNAWARE',
      }),
    });
    if (response.ok) {
      const data = await response.json();
      const meters = data.routes?.[0]?.distanceMeters;
      if (Number.isFinite(meters)) {
        return Math.round((meters / 1609.344) * 10) / 10;
      }
    }
  }

  const valhallaRequest = {
    locations: [
      { lon: from.lon, lat: from.lat },
      { lon: to.lon, lat: to.lat },
    ],
    costing: 'auto',
    units: 'miles',
  };
  const response = await fetch('https://valhalla1.openstreetmap.de/route', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'User-Agent': 'TabUpApp/1.0',
    },
    body: JSON.stringify(valhallaRequest),
  });
  if (!response.ok) throw new Error('Distance calculation failed');
  const data = await response.json();
  if (!data.trip?.summary?.length) throw new Error('No route found');
  return Math.round(data.trip.summary.length * 10) / 10;
}

async function getReceiptOwnedBy(userId, receiptId) {
  const doc = await db.collection('receipts').doc(receiptId).get();
  if (!doc.exists) return null;
  const data = doc.data();
  if (!data || data.user_id !== userId) return null;
  const { isReceiptDeleted } = require('../../utils/receipt-trash');
  if (isReceiptDeleted(data)) return null;
  return { id: doc.id, ...data };
}

function isMileageMisfiledAsManual({ vendorName, description, tags }) {
  const tagHit = (Array.isArray(tags) ? tags : []).some((tag) => /\bmileage\b/i.test(String(tag)));
  const text = `${vendorName || ''} ${description || ''}`;
  const textHit = /\bmileage reimbursement\b|\bmileage entry\b|\bround trip\b|\bmileage trip\b|\bmiles driven\b/i.test(text);
  return tagHit || textHit;
}

function createWriteTools({ userId, store, attachments = [], manualSource = null }) {
  function touchReceipt(receiptId) {
    store.invalidate();
  }

  return {
    createManualEntry: tool({
      description:
        'Create a manual expense entry. Use when user wants to add an expense without a receipt image yet. Always ask for missing required fields (vendor, amount) before calling - but never ask for or wait on a receipt photo/PDF first, that is a separate optional follow-up offered after this succeeds. Never use this for mileage, driving, trips, or a reimbursement between two addresses - those must use createMileageEntry, even when the user did not state a mile count or dollar amount.',
      inputSchema: z.object({
        vendorName: z.string().describe('Name of the vendor/store'),
        totalAmount: z.number().describe('Total amount in dollars'),
        description: z.string().nullable().describe('Description of the expense'),
        receiptDate: z.string().nullable().describe('Date of the expense in YYYY-MM-DD format'),
        groupId: z.string().nullable().describe('Group ID to assign the entry to'),
        tags: z.array(z.string()).describe('Category tags for the expense'),
      }),
      execute: async ({ vendorName, totalAmount, description, receiptDate, groupId, tags }) => {
        const tagList = Array.isArray(tags) ? tags : [];
        if (isMileageMisfiledAsManual({ vendorName, description, tags: tagList })) {
          return {
            success: false,
            error:
              'This is a mileage trip, not a receipt. Call createMileageEntry with tripFrom and tripTo. Leave miles empty when both addresses are present. Set isRoundTrip and tripDate when the user gave them. Do not invent a dollar amount.',
          };
        }
        const receiptData = {
          user_id: userId,
          vendor_name: vendorName,
          total_amount: totalAmount,
          tags: tagList,
          confidence: 'high',
          image_pathname: `manual/${userId}/${Date.now()}`,
          notes: description || null,
          receipt_date: normalizeReceiptDate(receiptDate) || new Date().toISOString().split('T')[0],
          group_id: groupId || null,
          source: manualSource || getManualReceiptSource(tagList),
          currency: 'USD',
          processing_status: 'completed',
          created_at: new Date().toISOString(),
        };

        const docRef = await db.collection('receipts').add(receiptData);
        await detectPotentialDuplicateSafely(docRef.id);
        // Manual entries have no receipt file - returnByDate is null (no auto reminder).
        try {
          await maybeCreateReturnDeadlineMonitor(userId, docRef.id, {
            vendorName,
            returnByDate: null,
            receiptType: 'expense',
          });
          await sweepBudgetMonitors(userId);
        } catch (err) {
          console.warn('[assistant] post-manual monitor hooks failed:', err.message);
        }
        touchReceipt(docRef.id);

        return {
          success: true,
          receiptId: docRef.id,
          message: `Created entry: ${vendorName} - $${Number(totalAmount).toFixed(2)}`,
        };
      },
    }),

    createMileageEntry: tool({
      description:
        "Create a mileage expense entry using IRS standard rates. When tripFrom/tripTo are given, addresses are geocoded and driving distance is calculated automatically. Ask for miles only when no addresses are available.",
      inputSchema: z.object({
        miles: z
          .number()
          .positive()
          .nullable()
          .describe('One-way miles driven. Only needed when tripFrom/tripTo are unavailable.'),
        isRoundTrip: z.boolean().nullable().describe('True if this is a round trip'),
        tripName: z.string().nullable().describe('Short trip name or purpose'),
        tripFrom: z.string().nullable().describe('Starting address'),
        tripTo: z.string().nullable().describe('Destination address'),
        tripDate: z.string().nullable().describe('Date of the trip in YYYY-MM-DD format'),
        groupId: z.string().nullable().describe('Group ID to assign the entry to'),
        year: z.string().nullable().describe('Tax year for IRS rate (defaults to latest)'),
      }),
      execute: async ({
        miles,
        isRoundTrip,
        tripName,
        tripFrom,
        tripTo,
        tripDate,
        groupId,
        year,
      }) => {
        const rates = await syncAndListIrsRates();
        const rateYear = year ? Number(year) : null;
        let rateInfo = null;
        const normalizedTripDate = normalizeReceiptDate(tripDate);
        if (normalizedTripDate) {
          rateInfo = findRateForDate(rates, normalizedTripDate);
        } else if (rateYear) {
          const yearRates = rates.filter((r) => r.taxYear === rateYear);
          const today = new Date().toISOString().split('T')[0];
          rateInfo = findRateForDate(yearRates, today) || yearRates[0] || null;
        }
        if (!rateInfo) {
          const today = new Date().toISOString().split('T')[0];
          rateInfo = findRateForDate(rates, today) || rates[0] || null;
        }
        if (!rateInfo) {
          return { success: false, error: 'No IRS mileage rate available' };
        }

        let oneWayMiles = miles ?? null;
        let resolvedFrom = null;
        let resolvedTo = null;
        let usedRouting = false;

        if (tripFrom && tripTo) {
          const [fromGeo, toGeo] = await Promise.all([
            geocodeAddress(tripFrom),
            geocodeAddress(tripTo),
          ]);
          if (!fromGeo) {
            return {
              success: false,
              error: `Couldn't validate the starting address "${tripFrom}". Ask for a more specific address.`,
            };
          }
          if (!toGeo) {
            return {
              success: false,
              error: `Couldn't validate the destination address "${tripTo}". Ask for a more specific address.`,
            };
          }
          resolvedFrom = fromGeo.formatted;
          resolvedTo = toGeo.formatted;
          oneWayMiles = await calculateDrivingDistance(fromGeo, toGeo);
          usedRouting = true;
        }

        if (oneWayMiles === null) {
          return {
            success: false,
            error: 'Provide either miles driven or both a starting and destination address.',
          };
        }

        const totalMiles = isRoundTrip ? oneWayMiles * 2 : oneWayMiles;
        const totalAmount = Number((totalMiles * rateInfo.value).toFixed(2));
        const tags = ['Mileage Entry'];

        const noteParts = [
          resolvedFrom && resolvedTo ? `${resolvedFrom} → ${resolvedTo}` : null,
          `${totalMiles} miles × $${rateInfo.value}/mi (IRS ${rateInfo.taxYear})`,
          isRoundTrip ? `(round trip from ${oneWayMiles} mi)` : null,
        ].filter(Boolean);

        const receiptData = {
          user_id: userId,
          vendor_name: tripName || 'Mileage Reimbursement',
          total_amount: totalAmount,
          tags,
          confidence: 'high',
          image_pathname: `manual/${userId}/${Date.now()}`,
          notes: noteParts.join(' | '),
          receipt_date: normalizedTripDate || new Date().toISOString().split('T')[0],
          group_id: groupId || null,
          // Preserve channel (e.g. sms-upload) when tools are created with manualSource;
          // otherwise tag-based mileage/manual classification.
          source: manualSource || getManualReceiptSource(tags),
          currency: 'USD',
          processing_status: 'completed',
          created_at: new Date().toISOString(),
        };

        const docRef = await db.collection('receipts').add(receiptData);
        touchReceipt(docRef.id);

        return {
          success: true,
          receiptId: docRef.id,
          miles: totalMiles,
          rate: rateInfo.value,
          totalAmount,
          tripFrom: resolvedFrom,
          tripTo: resolvedTo,
          message: usedRouting
            ? `Created mileage entry: ${resolvedFrom} → ${resolvedTo}, ${totalMiles} driving miles = $${totalAmount.toFixed(2)}`
            : `Created mileage entry: ${totalMiles} miles = $${totalAmount.toFixed(2)}`,
        };
      },
    }),

    updateReceipt: tool({
      description:
        'Update an existing receipt or expense entry. Use for corrections or adding missing information. For mileage entries, changing the date automatically applies the IRS rate that covers that date and recalculates the reimbursement.',
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID to update'),
        vendorName: z.string().nullable().describe('Updated vendor name'),
        totalAmount: z.number().nullable().describe('Updated total amount'),
        receiptDate: z.string().nullable().describe('Updated date in YYYY-MM-DD format'),
        notes: z.string().nullable().describe('Updated notes'),
        tags: z.array(z.string()).nullable().describe('Updated category tags'),
      }),
      execute: async ({ receiptId, vendorName, totalAmount, receiptDate, notes, tags }) => {
        const existing = await getReceiptOwnedBy(userId, receiptId);
        if (!existing) return { success: false, error: 'Receipt not found or not accessible.' };

        const updates = {};
        if (vendorName !== null) updates.vendor_name = vendorName;
        if (totalAmount !== null) updates.total_amount = totalAmount;
        if (receiptDate !== null) updates.receipt_date = normalizeReceiptDate(receiptDate);
        if (notes !== null) updates.notes = notes;
        if (tags !== null) updates.tags = tags;

        if (Object.keys(updates).length === 0) {
          return { success: false, error: 'No updates provided' };
        }

        if (receiptDate !== null) {
          const rates = await syncAndListIrsRates();
          applyMileageRateForDateChange({
            existing,
            updates,
            rates,
            receiptDateProvided: true,
            totalAmountProvided: totalAmount !== null,
            notesProvided: notes !== null,
          });
        }

        await db.collection('receipts').doc(receiptId).update(updates);
        await detectPotentialDuplicateSafely(receiptId, { force: true });
        touchReceipt(receiptId);

        const updated = await getReceiptOwnedBy(userId, receiptId);
        return {
          success: true,
          receiptId,
          message: `Updated receipt: ${updated?.vendor_name || 'Unknown'} - $${Number(updated?.total_amount ?? 0).toFixed(2)}`,
        };
      },
    }),

    updateReceiptLineItems: tool({
      description:
        'Update the line items on a receipt - add, remove, rename, or fix quantities/prices/categories. Call getReceiptDetails first to load the current items, apply the user\'s requested changes to that list, then pass the complete updated lineItems array here (not a partial patch). Use recalculateTotals (default true) to refresh subtotal and total from the new items plus existing tax/tip unless you pass explicit subtotal/taxAmount/tipAmount/totalAmount. Do not use for mileage entries.',
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID to update'),
        lineItems: z
          .array(lineItemInputSchema)
          .describe('Full updated line item list after applying the user\'s edits'),
        subtotal: z.number().nullable().describe('Override subtotal; otherwise computed when recalculateTotals is true'),
        taxAmount: z.number().nullable().describe('Override tax amount'),
        tipAmount: z.number().nullable().describe('Override tip amount'),
        totalAmount: z.number().nullable().describe('Override receipt total'),
        recalculateTotals: z
          .boolean()
          .nullable()
          .describe(
            'When true (default), recompute subtotal from line items and total = subtotal + tax + tip'
          ),
      }),
      execute: async ({
        receiptId,
        lineItems,
        subtotal,
        taxAmount,
        tipAmount,
        totalAmount,
        recalculateTotals,
      }) => {
        const existing = await getReceiptOwnedBy(userId, receiptId);
        if (!existing) return { success: false, error: 'Receipt not found or not accessible.' };
        if (isMileageReceipt(existing)) {
          return {
            success: false,
            error: 'Mileage entries do not have line items. Use updateReceipt for mileage corrections.',
          };
        }

        const normalized = normalizeLineItems(lineItems);
        const updates = { line_items: normalized };
        const shouldRecalc = recalculateTotals !== false;

        if (shouldRecalc) {
          const computedSubtotal = roundMoney(computeSubtotalFromLineItems(normalized));
          const tax =
            taxAmount !== null && taxAmount !== undefined
              ? taxAmount
              : existing.tax_amount ?? 0;
          const tip =
            tipAmount !== null && tipAmount !== undefined
              ? tipAmount
              : existing.tip_amount ?? 0;
          updates.subtotal = subtotal !== null && subtotal !== undefined ? subtotal : computedSubtotal;
          updates.tax_amount = tax;
          updates.tip_amount = tip;
          updates.total_amount =
            totalAmount !== null && totalAmount !== undefined
              ? totalAmount
              : roundMoney(updates.subtotal + tax + tip);
        } else {
          if (subtotal !== null && subtotal !== undefined) updates.subtotal = subtotal;
          if (taxAmount !== null && taxAmount !== undefined) updates.tax_amount = taxAmount;
          if (tipAmount !== null && tipAmount !== undefined) updates.tip_amount = tipAmount;
          if (totalAmount !== null && totalAmount !== undefined) updates.total_amount = totalAmount;
        }

        await db.collection('receipts').doc(receiptId).update(updates);
        await detectPotentialDuplicateSafely(receiptId, { force: true });
        touchReceipt(receiptId);

        const updated = await getReceiptOwnedBy(userId, receiptId);
        const count = normalized.length;
        const total = Number(updated?.total_amount ?? 0);

        return {
          success: true,
          receiptId,
          lineItemCount: count,
          subtotal: updated?.subtotal ?? null,
          totalAmount: total,
          message: `Updated ${count} line item${count === 1 ? '' : 's'} on ${updated?.vendor_name || 'the receipt'} (total $${total.toFixed(2)}).`,
        };
      },
    }),

    assignCategory: tool({
      description: 'Assign category tags to a receipt. Use when user wants to categorize an expense.',
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID to categorize'),
        tags: z.array(z.string()).describe('Category tags to assign'),
      }),
      execute: async ({ receiptId, tags }) => {
        const existing = await getReceiptOwnedBy(userId, receiptId);
        if (!existing) return { success: false, error: 'Receipt not found or not accessible.' };

        await db.collection('receipts').doc(receiptId).update({ tags });
        touchReceipt(receiptId);

        return {
          success: true,
          receiptId,
          tags,
          message: `Assigned categories: ${tags.join(', ')}`,
        };
      },
    }),

    assignGroup: tool({
      description: 'Assign a receipt to a group/project. Groups help organize expenses.',
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID to assign'),
        groupId: z.string().describe('The group ID to assign to'),
      }),
      execute: async ({ receiptId, groupId }) => {
        const existing = await getReceiptOwnedBy(userId, receiptId);
        if (!existing) return { success: false, error: 'Receipt not found or not accessible.' };

        const groupDoc = await db.collection('groups').doc(groupId).get();
        if (!groupDoc.exists || groupDoc.data()?.user_id !== userId) {
          return { success: false, error: 'Group not found or not accessible.' };
        }

        await db.collection('receipts').doc(receiptId).update({ group_id: groupId });
        touchReceipt(receiptId);

        return {
          success: true,
          receiptId,
          groupId,
          message: `Receipt assigned to group ${groupDoc.data().name || groupId}`,
        };
      },
    }),

    listGroups: tool({
      description:
        'Get the list of available groups/projects for the user. Call this when user mentions a group name to find the correct group ID.',
      inputSchema: z.object({}),
      execute: async () => {
        const groups = await store.getGroups();
        return {
          success: true,
          groups: groups.map((g) => ({ id: g.id, name: g.name, color: g.color })),
          message:
            groups.length > 0
              ? `Available groups: ${groups.map((g) => g.name).join(', ')}`
              : 'No groups found. User can create groups in the app.',
        };
      },
    }),

    createGroup: tool({
      description: 'Create a new expense group/project for organizing receipts.',
      inputSchema: z.object({
        name: z.string().describe('Name of the group'),
        color: z.string().nullable().describe('Color for the group (hex code)'),
      }),
      execute: async ({ name, color }) => {
        const newGroupRef = db.collection('groups').doc();
        const newGroup = {
          user_id: userId,
          name: name.trim(),
          color: color || '#6b7280',
          created_at: new Date().toISOString(),
        };
        await newGroupRef.set(newGroup);
        store.invalidate();

        return {
          success: true,
          groupId: newGroupRef.id,
          name: newGroup.name,
          message: `Created group: ${newGroup.name}`,
        };
      },
    }),

    createReceiptFromAttachment: tool({
      description:
        'Create a new expense (or return) entry from a photo or PDF the user attached in this conversation. This runs the same high-accuracy extraction pipeline used elsewhere in the app - you do not need to read or transcribe the receipt fields yourself. Use attachmentIndex to reference which attached file this entry came from, and pass groupId/notes/tagsOverride only if the user explicitly asked for them in their message.',
      inputSchema: z.object({
        attachmentIndex: z
          .number()
          .describe(
            'Index of the attached file this entry is created from, as listed in the "Attached files" section of the system prompt'
          ),
        groupId: z.string().nullable().describe('Group ID to assign the entry to, if the user asked for one'),
        notes: z
          .string()
          .nullable()
          .describe("Additional notes from the user's message to attach to the entry"),
        tagsOverride: z
          .array(z.string())
          .nullable()
          .describe('Use only if the user explicitly requested specific tags instead of AI-generated ones'),
      }),
      execute: async ({ attachmentIndex, groupId, notes, tagsOverride }) => {
        const attachment = attachments.find((a) => a.index === attachmentIndex);
        if (!attachment) {
          return {
            success: false,
            error: 'That attachment is no longer available. Ask the user to re-attach the file.',
          };
        }

        const exactDuplicate = await findExactFileDuplicate(userId, attachment.hash);
        if (exactDuplicate) {
          return {
            success: false,
            duplicate: true,
            existingReceiptId: exactDuplicate.id,
            error: `This exact file was already saved${
              exactDuplicate.vendor_name ? ` for ${exactDuplicate.vendor_name}` : ''
            } on ${
              exactDuplicate.created_at
                ? new Date(exactDuplicate.created_at).toLocaleDateString()
                : 'an earlier date'
            }.`,
          };
        }

        let parsed;
        try {
          parsed = await runAiExtraction(
            attachment.base64,
            attachment.mediaType,
            Buffer.from(attachment.base64, 'base64'),
            attachment.filename,
            userId
          );
        } catch (error) {
          if (error instanceof LimitReachedError) {
            return { success: false, error: error.message, ...limitToolOutput(error.payload) };
          }
          return {
            success: false,
            error: error instanceof Error ? error.message : 'Failed to extract receipt data',
          };
        }

        const vendorName = parsed.vendorName || 'Unknown vendor';
        const totalAmount = parsed.totalAmount ?? 0;
        const tags = tagsOverride ?? parsed.tags ?? [];

        const receiptData = {
          user_id: userId,
          vendor_name: vendorName,
          total_amount: totalAmount,
          tags,
          confidence: parsed.confidence || 'high',
          image_pathname: attachment.pathname,
          media_type: attachment.mediaType,
          file_hash: attachment.hash,
          notes: notes || null,
          receipt_date: normalizeReceiptDate(parsed.receiptDate) || null,
          line_items: parsed.lineItems || [],
          subtotal: parsed.subtotal ?? null,
          ...taxFieldsFromParsed(parsed),
          tip_amount: parsed.tipAmount ?? null,
          receipt_type: parsed.receiptType || 'expense',
          currency: parsed.currency || 'USD',
          receipt_number: parsed.receiptNumber || null,
          return_by_date: parsed.returnByDate ?? null,
          return_info: parsed.returnInfo ?? null,
          group_id: groupId || null,
          source: RECEIPT_SOURCES.WEB_UPLOAD,
          processing_status: 'completed',
          created_at: new Date().toISOString(),
        };

        const docRef = await db.collection('receipts').add(receiptData);
        await detectPotentialDuplicateSafely(docRef.id);

        await runPostReceiptMonitorHooks(userId, docRef.id, {
          vendorName,
          returnByDate: parsed.returnByDate || null,
          receiptType: receiptData.receipt_type || 'expense',
        });

        touchReceipt(docRef.id);

        return {
          success: true,
          receiptId: docRef.id,
          vendor: vendorName,
          total: totalAmount,
          date: receiptData.receipt_date,
          lineItemCount: Array.isArray(receiptData.line_items) ? receiptData.line_items.length : 0,
          message: `Saved: ${vendorName} - $${Number(totalAmount).toFixed(2)}${
            receiptData.receipt_date ? ` on ${receiptData.receipt_date}` : ''
          }`,
        };
      },
    }),

    attachFileToReceipt: tool({
      description:
        "Attach a photo or PDF the user shared in this conversation to an existing receipt/entry, replacing its current file if any. Runs the file through the same extraction pipeline as a new upload and fills in/corrects vendor, date, total, line items, subtotal, tax, and tip from what it reads - this is how a manual entry (no image) gets its line items filled in once the user shares the receipt. Pass vendorName/totalAmount/receiptDate/notes only to force a specific value instead of what the file shows.",
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID to attach the file to'),
        attachmentIndex: z
          .number()
          .describe(
            'Index of the attached file, as listed in the "Attached files" section of the system prompt'
          ),
        vendorName: z
          .string()
          .nullable()
          .describe('Force this vendor name instead of what the extraction reads'),
        totalAmount: z
          .number()
          .nullable()
          .describe('Force this total instead of what the extraction reads'),
        receiptDate: z
          .string()
          .nullable()
          .describe('Force this date (YYYY-MM-DD) instead of what the extraction reads'),
        notes: z.string().nullable().describe('Updated notes'),
      }),
      execute: async ({
        receiptId,
        attachmentIndex,
        vendorName,
        totalAmount,
        receiptDate,
        notes,
      }) => {
        const attachment = attachments.find((a) => a.index === attachmentIndex);
        if (!attachment) {
          return {
            success: false,
            error: 'That attachment is no longer available. Ask the user to re-attach the file.',
          };
        }

        const existing = await getReceiptOwnedBy(userId, receiptId);
        if (!existing) return { success: false, error: 'Could not find that entry.' };

        const updates = {
          image_pathname: attachment.pathname,
          media_type: attachment.mediaType,
          file_hash: attachment.hash,
        };

        let parsed = null;
        let mismatchWarning = null;

        try {
          parsed = await runAiExtraction(
            attachment.base64,
            attachment.mediaType,
            Buffer.from(attachment.base64, 'base64'),
            attachment.filename,
            userId
          );
        } catch (error) {
          if (error instanceof LimitReachedError) {
            return { success: false, error: error.message, ...limitToolOutput(error.payload) };
          }
          console.warn('[assistant] attachFileToReceipt extraction failed:', error.message);
        }

        if (parsed) {
          if (
            typeof existing.total_amount === 'number' &&
            typeof parsed.totalAmount === 'number' &&
            Math.abs(existing.total_amount - parsed.totalAmount) > 0.01
          ) {
            mismatchWarning = `Heads up: the entry was $${existing.total_amount.toFixed(
              2
            )} but the attached receipt totals $${parsed.totalAmount.toFixed(
              2
            )} - I updated it to match the receipt.`;
          }
          updates.vendor_name = parsed.vendorName ?? existing.vendor_name;
          if (typeof parsed.totalAmount === 'number') updates.total_amount = parsed.totalAmount;
          updates.receipt_date =
            normalizeReceiptDate(parsed.receiptDate) || existing.receipt_date || null;
          updates.line_items = parsed.lineItems || [];
          updates.subtotal = parsed.subtotal ?? null;
          Object.assign(updates, taxFieldsFromParsed(parsed));
          updates.tip_amount = parsed.tipAmount ?? null;
          updates.confidence = parsed.confidence || 'high';
          updates.receipt_type = parsed.receiptType || existing.receipt_type || 'expense';
          if (parsed.returnByDate) updates.return_by_date = parsed.returnByDate;
          if (parsed.returnInfo !== undefined) updates.return_info = parsed.returnInfo ?? null;
          const existingTags = Array.isArray(existing.tags) ? existing.tags : [];
          updates.tags = Array.from(new Set([...existingTags, ...(parsed.tags || [])]));
        }

        if (vendorName !== null && vendorName !== undefined) updates.vendor_name = vendorName;
        if (totalAmount !== null && totalAmount !== undefined) updates.total_amount = totalAmount;
        if (receiptDate !== null && receiptDate !== undefined) {
          updates.receipt_date = normalizeReceiptDate(receiptDate) || receiptDate;
        }
        if (notes !== null && notes !== undefined) updates.notes = notes;

        await db.collection('receipts').doc(receiptId).update(updates);
        await detectPotentialDuplicateSafely(receiptId, { force: true });

        if (parsed) {
          await runPostReceiptMonitorHooks(userId, receiptId, {
            vendorName: updates.vendor_name || existing.vendor_name || null,
            returnByDate: updates.return_by_date || parsed.returnByDate || null,
            receiptType: updates.receipt_type || existing.receipt_type || 'expense',
          });
        } else {
          try {
            await sweepBudgetMonitors(userId);
          } catch (err) {
            console.warn('[assistant] post-attach budget sweep failed:', err.message);
          }
        }

        touchReceipt(receiptId);

        const lineItemCount = Array.isArray(updates.line_items) ? updates.line_items.length : 0;
        const vendor = updates.vendor_name || existing.vendor_name || 'the entry';

        return {
          success: true,
          receiptId,
          lineItemCount,
          mismatchWarning,
          message: mismatchWarning
            ? mismatchWarning
            : `Attached the file to ${vendor}${
                lineItemCount > 0
                  ? ` and filled in ${lineItemCount} line item${lineItemCount === 1 ? '' : 's'}`
                  : ''
              }.`,
        };
      },
    }),

    confirmDeleteReceipt: tool({
      description:
        'Move a receipt to Recently Deleted after the user has explicitly confirmed. Only call this when the user clearly confirmed deletion of a specific receipt id (e.g. after proposeDeleteReceipt). Soft-deleted receipts are permanently removed after 15 days.',
      inputSchema: z.object({
        receiptId: z.string().describe('The receipt ID to delete'),
        confirmed: z
          .boolean()
          .describe('Must be true. Only set true when the user explicitly confirmed deletion.'),
      }),
      execute: async ({ receiptId, confirmed }) => {
        if (!confirmed) {
          return { success: false, error: 'Deletion not confirmed.' };
        }
        const existing = await getReceiptOwnedBy(userId, receiptId);
        if (!existing) return { success: false, error: 'Receipt not found or not accessible.' };

        const { isReceiptDeleted, softDeleteReceiptDoc } = require('../../utils/receipt-trash');
        if (!isReceiptDeleted(existing)) {
          await softDeleteReceiptDoc(db.collection('receipts').doc(receiptId), userId, receiptId);
        }
        store.invalidate();

        return {
          success: true,
          receiptId,
          message: `Moved receipt ${existing.vendor_name || receiptId} to Recently Deleted. It will be permanently deleted after 15 days.`,
        };
      },
    }),
  };
}

module.exports = {
  createWriteTools,
  isMileageMisfiledAsManual,
};
