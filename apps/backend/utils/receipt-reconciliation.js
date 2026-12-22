const RECONCILE_TOLERANCE = 0.011;
const RETRY_ATTEMPTS = 2;

function roundCents(n) {
  return Math.round(n * 100) / 100;
}

function reconciliationResidual(data) {
  if (data.totalAmount == null || data.totalAmount <= 0) return null;
  const expected = data.totalAmount - (data.taxAmount ?? 0) - (data.tipAmount ?? 0);
  const computed = (data.lineItems || []).reduce((sum, item) => {
    const itemDiscounts = (item.discounts ?? []).reduce((s, d) => s + d.amount, 0);
    return sum + item.total - itemDiscounts;
  }, 0);
  return Math.round((expected - computed) * 100) / 100;
}

function isReconciled(residual) {
  return residual === null || Math.abs(residual) < RECONCILE_TOLERANCE;
}

function repairLoneDiscountLine(data, residual) {
  const discountIndexes = (data.lineItems || []).flatMap((item, i) => (item.isDiscount ? [i] : []));
  if (discountIndexes.length !== 1) return data;

  const index = discountIndexes[0];
  const line = data.lineItems[index];
  const repaired = Math.round((line.total + residual) * 100) / 100;
  if (repaired >= 0 || Math.abs(residual) >= Math.abs(line.total)) return data;

  console.log(`[receipt-reconciliation] corrected standalone discount ${line.total} -> ${repaired}`);
  return {
    ...data,
    lineItems: data.lineItems.map((item, i) => (i === index ? { ...item, total: repaired, unitPrice: repaired } : item)),
  };
}

const DIGIT_CONFUSIONS = {
  0: ['8', '6', '9'],
  1: ['7'],
  2: ['7'],
  3: ['8', '5'],
  4: ['9'],
  5: ['6', '8', '3'],
  6: ['8', '5', '0'],
  7: ['1', '2'],
  8: ['6', '3', '0', '9', '5'],
  9: ['8', '4', '0'],
};

function amountVariants(value) {
  const sign = value < 0 ? -1 : 1;
  const magnitude = Math.abs(value);
  const text = magnitude.toFixed(2);
  const variants = new Set();
  for (let i = 0; i < text.length; i++) {
    for (const alt of DIGIT_CONFUSIONS[text[i]] || []) {
      const variant = Number(text.slice(0, i) + alt + text.slice(i + 1));
      if (variant !== magnitude) variants.add(roundCents(sign * variant));
    }
  }
  return [...variants];
}

function discountSum(item) {
  return (item.discounts ?? []).reduce((sum, d) => sum + d.amount, 0);
}

function lineResidual(item) {
  if (item.isDiscount || item.netAmount == null) return null;
  return roundCents(item.total - discountSum(item) - item.netAmount);
}

function isLineBalanced(item) {
  const residual = lineResidual(item);
  return residual === null || Math.abs(residual) < RECONCILE_TOLERANCE;
}

function lineFixes(item) {
  const fixes = [];
  const consider = (candidate) => {
    if (isLineBalanced(candidate)) fixes.push(candidate);
  };

  for (const total of amountVariants(item.total)) {
    const unitPrice = item.quantity === 1 && item.unitPrice === item.total ? total : item.unitPrice;
    consider({ ...item, total, unitPrice });
  }
  (item.discounts ?? []).forEach((_, index) => {
    for (const amount of amountVariants(item.discounts[index].amount)) {
      consider({ ...item, discounts: item.discounts.map((d, i) => (i === index ? { ...d, amount } : d)) });
    }
  });
  for (const netAmount of amountVariants(item.netAmount)) consider({ ...item, netAmount });

  return fixes;
}

function withLineItem(data, index, item) {
  return { ...data, lineItems: data.lineItems.map((existing, i) => (i === index ? item : existing)) };
}

function absResidual(data) {
  const residual = reconciliationResidual(data);
  return residual === null ? 0 : Math.abs(residual);
}

function repairInconsistentLines(data) {
  let current = data;
  data.lineItems.forEach((item, index) => {
    if (isLineBalanced(item)) return;
    const fixes = lineFixes(item);
    if (fixes.length === 0) return;

    const scored = fixes
      .map((fix) => ({ fix, residual: absResidual(withLineItem(current, index, fix)) }))
      .sort((a, b) => a.residual - b.residual);
    const [best, runnerUp] = scored;
    const unambiguous = !runnerUp || (best.residual < RECONCILE_TOLERANCE && runnerUp.residual >= RECONCILE_TOLERANCE);
    if (!unambiguous) return;

    console.log(`[receipt-reconciliation] corrected line "${item.name}" using its printed net amount`);
    current = withLineItem(current, index, best.fix);
  });
  return current;
}

function repairSingleDigit(data) {
  const matches = [];

  data.lineItems.forEach((item, index) => {
    const consider = (candidate) => {
      const repaired = withLineItem(data, index, candidate);
      if (isReconciled(reconciliationResidual(repaired))) matches.push(repaired);
    };
    for (const total of amountVariants(item.total)) consider({ ...item, total });
    (item.discounts ?? []).forEach((_, di) => {
      for (const amount of amountVariants(item.discounts[di].amount)) {
        consider({ ...item, discounts: item.discounts.map((d, i) => (i === di ? { ...d, amount } : d)) });
      }
    });
  });

  if (matches.length !== 1) return data;
  console.log('[receipt-reconciliation] corrected a single misread digit');
  return matches[0];
}

function mergeSkuContinuationLines(data) {
  const looksLikeSku = (name) => /^\d{6,}\b/.test(String(name || '').trim());
  const merged = [];
  for (const item of data.lineItems || []) {
    const previous = merged[merged.length - 1];
    const isContinuation =
      item.total === 0 &&
      !item.isDiscount &&
      !(item.discounts?.length) &&
      previous &&
      !previous.isDiscount &&
      previous.total !== 0 &&
      looksLikeSku(previous.name);
    if (isContinuation) merged[merged.length - 1] = { ...previous, name: item.name };
    else merged.push(item);
  }
  return merged.length === (data.lineItems || []).length ? data : { ...data, lineItems: merged };
}

function repairReceipt(input) {
  if (!input) return input;
  const data = mergeSkuContinuationLines({
    ...input,
    lineItems: Array.isArray(input.lineItems) ? input.lineItems : [],
  });
  if (isReconciled(reconciliationResidual(data))) return data;
  const linesRepaired = repairInconsistentLines(data);
  const residual = reconciliationResidual(linesRepaired);
  if (isReconciled(residual)) return linesRepaired;

  const itemLines = linesRepaired.lineItems.filter((item) => !item.isDiscount);
  const allItemsVerified = itemLines.length > 0 && itemLines.every((item) => item.netAmount != null && isLineBalanced(item));
  if (allItemsVerified && residual !== null) {
    const discountRepaired = repairLoneDiscountLine(linesRepaired, residual);
    if (isReconciled(reconciliationResidual(discountRepaired))) return discountRepaired;
  }

  return repairSingleDigit(linesRepaired);
}

function raceRetries(attempts, firstResidual, controller) {
  return new Promise((resolve) => {
    let pending = attempts.length;
    let best = null;
    const finish = (outcome) => {
      controller.abort();
      resolve(outcome);
    };

    for (const attempt of attempts) {
      attempt
        .then((data) => {
          const residual = reconciliationResidual(data);
          if (isReconciled(residual)) return finish({ data, residual });
          if (residual !== null && Math.abs(residual - firstResidual) < RECONCILE_TOLERANCE) return finish(best);
          if (residual !== null && (!best || Math.abs(residual) < Math.abs(best.residual))) best = { data, residual };
        })
        .catch(() => undefined)
        .finally(() => {
          pending -= 1;
          if (pending === 0) resolve(best);
        });
    }
  });
}

async function reconcileExtraction(firstData, retryExtract) {
  const first = repairReceipt(firstData);
  const firstResidual = reconciliationResidual(first);
  if (isReconciled(firstResidual)) return first;

  console.log(`[receipt-reconciliation] totals off by ${firstResidual}, retrying`);
  if (typeof retryExtract !== 'function') {
    return repairLoneDiscountLine(first, firstResidual);
  }

  const controller = new AbortController();
  const attempts = Array.from({ length: RETRY_ATTEMPTS }, () => retryExtract(controller.signal).then(repairReceipt));
  const retry = await raceRetries(attempts, firstResidual, controller);

  let best = first;
  let bestResidual = firstResidual;
  if (retry && retry.residual !== null && Math.abs(retry.residual) < Math.abs(bestResidual)) {
    best = retry.data;
    bestResidual = retry.residual;
  }
  if (isReconciled(bestResidual)) return best;
  return repairLoneDiscountLine(best, bestResidual);
}

module.exports = {
  reconciliationResidual,
  isReconciled,
  repairReceipt,
  reconcileExtraction,
};
