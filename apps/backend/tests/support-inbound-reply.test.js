const test = require('node:test');
const assert = require('node:assert/strict');

process.env.SUPPORT_EMAIL = 'support@mail.tabup.co';
process.env.SUPPORT_EXCHANGE_EMAIL = 'support@tabup.co';

const {
  ticketReplyToAddress,
  buildTicketMessageId,
  normalizeMessageId,
  isSupportInboundEmail,
  parseTicketNumberFromPlusAddress,
  parseTicketNumberFromSubject,
  parseMessageIdsFromHeaders,
  exchangeMailbox,
} = require('../services/support/support-addresses');
const { extractReplyText } = require('../services/support/inbound-reply');

test('ticket Reply-To uses plus addressing with the ticket number', () => {
  assert.equal(ticketReplyToAddress(42), 'support+t42@mail.tabup.co');
  assert.equal(ticketReplyToAddress('7'), 'support+t7@mail.tabup.co');
});

test('exchange mailbox stays on apex tabup.co', () => {
  assert.equal(exchangeMailbox(), 'support@tabup.co');
});

test('support inbound detection covers bare and plus-addressed mailboxes', () => {
  assert.equal(isSupportInboundEmail({ to: ['support@mail.tabup.co'] }), true);
  assert.equal(isSupportInboundEmail({ to: ['support+t12@mail.tabup.co'] }), true);
  assert.equal(isSupportInboundEmail({ received_for: ['support+t99@mail.tabup.co'] }), true);
  assert.equal(isSupportInboundEmail({ to: ['r4821@mail.tabup.co'] }), false);
  assert.equal(isSupportInboundEmail({ to: ['support@tabup.co'] }), false);
});

test('plus-address and subject parsers extract ticket numbers', () => {
  assert.equal(parseTicketNumberFromPlusAddress('support+t42@mail.tabup.co'), 42);
  assert.equal(parseTicketNumberFromPlusAddress('Support+T7@mail.tabup.co'), 7);
  assert.equal(parseTicketNumberFromPlusAddress('r4821@mail.tabup.co'), null);
  assert.equal(parseTicketNumberFromSubject('Re: New update on your request #42: Hello'), 42);
  assert.equal(parseTicketNumberFromSubject('We got your request #7: Thing'), 7);
});

test('message-id normalization and header parsing', () => {
  const id = buildTicketMessageId('abc123');
  assert.match(id, /^<tabup-ticket-abc123-[^>]+@mail\.tabup\.co>$/);
  assert.equal(normalizeMessageId(id), id.slice(1, -1).toLowerCase());
  assert.deepEqual(
    parseMessageIdsFromHeaders({
      'In-Reply-To': '<tabup-ticket-abc-1@mail.tabup.co>',
      References: '<tabup-ticket-abc-0@mail.tabup.co> <tabup-ticket-abc-1@mail.tabup.co>',
    }),
    ['tabup-ticket-abc-1@mail.tabup.co', 'tabup-ticket-abc-0@mail.tabup.co'],
  );
});

test('reply text strips quoted history', () => {
  const text = [
    'Still broken on my end.',
    '',
    'On Mon, someone wrote:',
    '> Earlier message',
  ].join('\n');
  assert.equal(extractReplyText(text), 'Still broken on my end.');
});
