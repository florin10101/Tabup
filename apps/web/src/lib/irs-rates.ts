export interface IrsMileageRate {
  id: string
  taxYear: number
  value: number
  effectiveFrom: string
  effectiveTo: string | null
  unit: string
  label: string
}

function formatRateValue(value: number) {
  const three = Number(value).toFixed(3)
  return three.endsWith("0") ? Number(value).toFixed(2) : three
}

function isoDate(date: Date) {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}-${month}-${day}`
}

function rateCoversDate(rate: IrsMileageRate, iso: string) {
  return rate.effectiveFrom <= iso && (!rate.effectiveTo || rate.effectiveTo >= iso)
}

export function getIrsRateForDate(
  rates: IrsMileageRate[],
  date: Date | string | null | undefined
) {
  if (!date) return undefined
  const target = typeof date === "string" ? date.match(/^\d{4}-\d{2}-\d{2}/)?.[0] : isoDate(date)
  if (!target) return undefined
  return rates.find((rate) => rateCoversDate(rate, target))
}

export function sortIrsRates(rates: IrsMileageRate[]) {
  return [...rates].sort((a, b) => {
    if (b.taxYear !== a.taxYear) return b.taxYear - a.taxYear
    return b.effectiveFrom.localeCompare(a.effectiveFrom)
  })
}

export function getLatestIrsRate(rates: IrsMileageRate[]) {
  return sortIrsRates(rates)[0]
}

export function getDefaultIrsRate(rates: IrsMileageRate[], date = new Date()) {
  return getIrsRateForDate(rates, date) ?? getLatestIrsRate(rates)
}

export function findIrsRate(rates: IrsMileageRate[], id: string | null | undefined) {
  if (!id) return undefined
  return rates.find((rate) => rate.id === id)
}

export function matchIrsRate(
  rates: IrsMileageRate[],
  parsed: { irsYear: string; rateValue: number | null },
  receiptDate?: string | null
) {
  if (!rates.length) return undefined

  const yearRates = parsed.irsYear
    ? rates.filter((rate) => String(rate.taxYear) === parsed.irsYear)
    : rates
  const pool = yearRates.length ? yearRates : rates
  const dateIso = receiptDate ? receiptDate.split("T")[0] : null
  const dateRate = dateIso ? getIrsRateForDate(rates, dateIso) : undefined

  let notesRate: IrsMileageRate | undefined

  if (parsed.rateValue != null) {
    const byValue = pool.filter((rate) => Math.abs(rate.value - parsed.rateValue!) < 0.0001)
    if (byValue.length === 1) {
      notesRate = byValue[0]
    } else if (byValue.length > 1 && dateIso) {
      notesRate = byValue.find((rate) => rateCoversDate(rate, dateIso)) ?? getLatestIrsRate(byValue)
    } else if (byValue.length) {
      notesRate = getLatestIrsRate(byValue)
    }
  }

  if (!notesRate && dateIso) {
    notesRate = pool.find((rate) => rateCoversDate(rate, dateIso))
  }

  if (!notesRate) {
    notesRate = getLatestIrsRate(pool)
  }

  // Trip date wins when saved notes still point at a rate that doesn't cover it
  // (e.g. after a date change before notes were rewritten).
  if (dateRate && dateIso && notesRate && !rateCoversDate(notesRate, dateIso)) {
    return dateRate
  }

  return notesRate ?? dateRate
}

export function formatIrsRateNote(totalMiles: number, rate: IrsMileageRate) {
  return `${totalMiles} miles × $${formatRateValue(rate.value)}/mi (IRS ${rate.taxYear})`
}

export function formatIrsRatePreview(rate: IrsMileageRate | undefined) {
  if (!rate) return ""
  return `$${formatRateValue(rate.value)}/mi`
}

export async function fetchIrsRates(token: string): Promise<IrsMileageRate[]> {
  const response = await fetch("/api/irs-rates", {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!response.ok) {
    throw new Error("Failed to load IRS rates")
  }
  const data = await response.json()
  return sortIrsRates(Array.isArray(data.rates) ? data.rates : [])
}
