const DEFAULT_APP_ORIGIN = 'https://receiptly-8440b.web.app'

/**
 * Public web origin for links sent outside the app (SMS).
 * PUBLIC_APP_URL wins. PUBLIC_BACKEND_URL is the same Hosting origin when set.
 */
function appOrigin() {
  const configured = String(process.env.PUBLIC_APP_URL || process.env.PUBLIC_BACKEND_URL || '').trim()
  if (!configured) return DEFAULT_APP_ORIGIN
  try {
    const withProtocol = /^https?:\/\//i.test(configured) ? configured : `https://${configured}`
    const url = new URL(withProtocol)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return DEFAULT_APP_ORIGIN
    return url.origin
  } catch {
    return DEFAULT_APP_ORIGIN
  }
}

function billingPageUrl() {
  return `${appOrigin()}/settings/billing`
}

module.exports = {
  appOrigin,
  billingPageUrl,
}
