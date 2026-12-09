/** Strip inline data URLs so pasted base64 never rides into a ticket or email. */
function sanitizeText(text) {
  return String(text || '').replace(
    /data:[a-z]+\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]+/gi,
    '[attachment removed]',
  );
}

module.exports = { sanitizeText };
