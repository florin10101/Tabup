const test = require('node:test');
const assert = require('node:assert/strict');
const {
  MAX_EMAIL_HTML_LENGTH,
  MAX_EMAIL_TEXT_LENGTH,
  getEmailPreviewHtml,
  getEmailReceiptContent,
  getForwardedFromNote,
  htmlToPlainText,
} = require('../utils/email-content');

test('plain text is preferred over the HTML fallback', () => {
  assert.deepEqual(getEmailReceiptContent({
    subject: '  Grocery   receipt ',
    text: 'Bought 1kg sugar for $4',
    html: '<p>This should not be used</p>',
  }), {
    subject: 'Grocery receipt',
    body: 'Bought 1kg sugar for $4',
  });
});

test('HTML-only email content is converted to readable plain text', () => {
  assert.equal(
    htmlToPlainText('<style>p { color: red }</style><p>Bought &amp; paid $10</p><div>Thank you<br>Shop</div>'),
    'Bought & paid $10\nThank you\nShop'
  );
});

test('email body is bounded before it is sent to the AI model', () => {
  const content = getEmailReceiptContent({ text: 'x'.repeat(MAX_EMAIL_TEXT_LENGTH + 50) });
  assert.equal(content.body.length, MAX_EMAIL_TEXT_LENGTH);
});

test('preview HTML prefers the original email HTML', () => {
  const html = '<table><tr><td>Starbucks $5.25</td></tr></table>';
  assert.equal(getEmailPreviewHtml({ html, text: 'ignored' }), html);
});

test('plain-text emails are wrapped as HTML for the preview', () => {
  const preview = getEmailPreviewHtml({ text: 'Bought coffee for $5 <extra>' });
  assert.match(preview, /Bought coffee for \$5 &lt;extra&gt;/);
  assert.match(preview, /<!DOCTYPE html>/);
});

test('oversized HTML falls back to a capped text preview', () => {
  const preview = getEmailPreviewHtml({
    html: `<p>${'x'.repeat(MAX_EMAIL_HTML_LENGTH + 50)}</p>`,
  });
  assert.ok(preview.length < MAX_EMAIL_HTML_LENGTH);
  assert.match(preview, /<!DOCTYPE html>/);
});

test('forwarded-from note uses the original sender', () => {
  assert.equal(
    getForwardedFromNote('Jane Doe <jane@example.com>'),
    'Forwarded from: Jane Doe <jane@example.com>'
  );
  assert.equal(getForwardedFromNote('  '), 'Forwarded from:');
});

test('email receipts keep only the forwarded-from description', () => {
  const { withForwardedFromNote } = require('../utils/email-content');
  assert.equal(
    withForwardedFromNote({
      source: 'email-upload',
      notes: 'Office supplies',
      sender_email: 'jane@example.com',
    }).notes,
    'Forwarded from: jane@example.com'
  );
  assert.equal(
    withForwardedFromNote({
      source: 'email-entry',
      notes: 'Lunch | Forwarded from: jane@example.com',
      email_sender_display: 'Jane Doe <jane@example.com>',
    }).notes,
    'Forwarded from: Jane Doe <jane@example.com>'
  );
});

test('legacy email-entry receipts get a preview from stored plain text', () => {
  const { attachEmailPreview } = require('../utils/email-content');
  const receipt = attachEmailPreview({
    source: 'email-entry',
    email_body: 'Bought coffee for $5',
    image_pathname: 'email-receipts/user/abc.pdf',
  });
  assert.match(receipt.email_html, /Bought coffee for \$5/);
});
