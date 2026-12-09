const SMS_ACKNOWLEDGEMENT = 'Tab Up: Message received. Please check the app shortly.';
const SMS_STOP_REPLY = 'Tab Up: You are opted out of text messages. Reply START to opt in. Msg and data rates may apply.';
const SMS_START_REPLY = 'Tab Up: You are opted in to transactional texts about receipt submissions. Reply STOP to opt out. Msg and data rates may apply.';
const SMS_HELP_REPLY = 'Tab Up: Text expenses, mileage, or send a receipt photo. Reply STOP to opt out, START to opt in. Msg and data rates may apply.';

const STOP_KEYWORDS = new Set(['STOP', 'STOPALL', 'UNSUBSCRIBE', 'CANCEL', 'END', 'QUIT']);
const START_KEYWORDS = new Set(['START', 'YES', 'UNSTOP']);
const HELP_KEYWORDS = new Set(['HELP', 'INFO']);

function getSmsKeyword(body) {
  const normalized = String(body || '').trim().toUpperCase();
  if (STOP_KEYWORDS.has(normalized)) return 'stop';
  if (START_KEYWORDS.has(normalized)) return 'start';
  if (HELP_KEYWORDS.has(normalized)) return 'help';
  return null;
}

function buildTwimlMessage(text) {
  const message = text ? `<Message>${text}</Message>` : '';
  return `<?xml version="1.0" encoding="UTF-8"?><Response>${message}</Response>`;
}

function buildSmsWebhookResponse(includeAcknowledgement) {
  return buildTwimlMessage(includeAcknowledgement ? SMS_ACKNOWLEDGEMENT : '');
}

function buildSmsKeywordResponse(keyword) {
  if (keyword === 'stop') return buildTwimlMessage(SMS_STOP_REPLY);
  if (keyword === 'start') return buildTwimlMessage(SMS_START_REPLY);
  return buildTwimlMessage(SMS_HELP_REPLY);
}

module.exports = {
  SMS_ACKNOWLEDGEMENT,
  SMS_HELP_REPLY,
  SMS_START_REPLY,
  SMS_STOP_REPLY,
  buildSmsKeywordResponse,
  buildSmsWebhookResponse,
  getSmsKeyword,
};
