const test = require('node:test');
const assert = require('node:assert/strict');
const {
  generateReceiptFollowUp,
  buildQuotaDeniedResponse,
  isSmsActionIntent,
  countsTowardAssistantQuota,
  needsSmsAssistant,
  SYSTEM_PROMPT,
} = require('../services/sms-agent/agent');
const { isMileageMisfiledAsManual } = require('../services/assistant/write-tools');
const { formatMessagesForAI, CONVERSATION_TTL_MS } = require('../services/sms-agent/conversation');
const { createDirectMonitorTools } = require('../services/sms-agent/tools');

test('SMS conversation TTL is 30 minutes', () => {
  assert.equal(CONVERSATION_TTL_MS, 30 * 60 * 1000);
});

test('formatMessagesForAI maps roles and content', () => {
  const formatted = formatMessagesForAI([
    { role: 'user', content: 'hi', timestamp: '2026-01-01T00:00:00.000Z' },
    { role: 'assistant', content: 'hello', timestamp: '2026-01-01T00:00:01.000Z' },
  ]);
  assert.deepEqual(formatted, [
    { role: 'user', content: 'hi' },
    { role: 'assistant', content: 'hello' },
  ]);
});

test('generateReceiptFollowUp stays concise and asks to categorize when untagged', () => {
  const text = generateReceiptFollowUp('Staples', 12.5, 'high', ['SMS Entry']);
  assert.match(text, /Staples/);
  assert.match(text, /\$12\.50/);
  assert.ok(text.length <= 320);
});

test('SMS system prompt includes direct monitor tools', () => {
  assert.match(SYSTEM_PROMPT, /createBudgetMonitor/);
  assert.match(SYSTEM_PROMPT, /createDateReminder/);
  assert.match(SYSTEM_PROMPT, /deleteMonitor/);
});

test('SMS system prompt routes address mileage to createMileageEntry', () => {
  assert.match(SYSTEM_PROMPT, /tripFrom/);
  assert.match(SYSTEM_PROMPT, /tripTo/);
  assert.match(SYSTEM_PROMPT, /isRoundTrip/);
  assert.match(SYSTEM_PROMPT, /Do not call createManualEntry/);
  assert.match(SYSTEM_PROMPT, /street number/);
  assert.match(SYSTEM_PROMPT, /new sink/);
  assert.doesNotMatch(SYSTEM_PROMPT, /number of miles is required/);
});

test('manual entry tool rejects a mileage trip so the agent retries the mileage tool', () => {
  assert.equal(
    isMileageMisfiledAsManual({
      vendorName: 'Mileage reimbursement',
      description: '45 Butker Ave, Hinsdale NH to 97 Walnut St 06770. Round trip.',
      tags: [],
    }),
    true,
  );
  assert.equal(
    isMileageMisfiledAsManual({
      vendorName: 'Staples',
      description: 'office supplies',
      tags: ['office'],
    }),
    false,
  );
});

test('direct monitor tools expose create/list/delete', () => {
  const tools = createDirectMonitorTools('user-test');
  assert.ok(tools.createBudgetMonitor);
  assert.ok(tools.createDateReminder);
  assert.ok(tools.listMonitors);
  assert.ok(tools.deleteMonitor);
});

test('quota denial SMS names the quota, next package, and billing link', () => {
  const previousAppUrl = process.env.PUBLIC_APP_URL;
  process.env.PUBLIC_APP_URL = 'https://receiptly-8440b.web.app';
  const billingLink = 'https://receiptly-8440b.web.app/settings/billing';
  try {
    const daily = buildQuotaDeniedResponse({
      kind: 'assistant_input_token_daily',
      planId: 'free',
      planName: 'Free',
      nextPlanId: 'plus',
    });
    assert.match(daily, /daily AI Assistant quota/);
    assert.match(daily, /Upgrade to Plus in the app/);
    assert.match(daily, new RegExp(`${billingLink.replace(/[.]/g, '\\.')}$`));
    assert.ok(daily.length <= 320);

    const withReceipt = buildQuotaDeniedResponse(
      {
        kind: 'assistant_input_token',
        planId: 'plus',
        planName: 'Plus',
        nextPlanId: 'pro',
      },
      [{ vendor: 'Staples', amount: 12.5 }],
    );
    assert.match(withReceipt, /^Receipt saved \(Staples\)\./);
    assert.match(withReceipt, /this month's AI Assistant quota/);
    assert.match(withReceipt, /Upgrade to Pro in the app/);
    assert.match(withReceipt, new RegExp(`${billingLink.replace(/[.]/g, '\\.')}$`));
    assert.ok(withReceipt.length <= 320);

    const longVendor = buildQuotaDeniedResponse(
      {
        kind: 'assistant_input_token',
        planId: 'plus',
        planName: 'Plus',
        nextPlanId: 'pro',
      },
      [{ vendor: 'Northside Office Supply and Printing Company'.repeat(8) }],
    );
    assert.match(longVendor, /Receipt saved/);
    assert.match(longVendor, new RegExp(`${billingLink.replace(/[.]/g, '\\.')}$`));
    assert.ok(longVendor.length <= 320);
  } finally {
    if (previousAppUrl === undefined) delete process.env.PUBLIC_APP_URL;
    else process.env.PUBLIC_APP_URL = previousAppUrl;
  }
});

test('SMS action intents stay outside assistant quota; conversation is metered', () => {
  assert.equal(isSmsActionIntent('Add $50 for office supplies at Staples'), true);
  assert.equal(isSmsActionIntent('Log 45 miles for client visit'), true);
  assert.equal(isSmsActionIntent('tag as food'), true);
  assert.equal(isSmsActionIntent('Let me know when I spent $400 on groceries this month'), true);
  assert.equal(isSmsActionIntent('list my signals'), true);
  assert.equal(isSmsActionIntent('', [{ receiptId: 'r1' }]), true);
  assert.equal(isSmsActionIntent('I sent a receipt photo', [{ receiptId: 'r1' }]), true);

  assert.equal(isSmsActionIntent('How much did I spend on groceries this week?'), false);
  assert.equal(isSmsActionIntent('What did I buy yesterday'), false);
  assert.equal(isSmsActionIntent('summarize my spending'), false);

  assert.equal(countsTowardAssistantQuota('How much did I spend?'), true);
  assert.equal(countsTowardAssistantQuota('Add $12 at Starbucks'), false);
  assert.equal(countsTowardAssistantQuota('', [{ receiptId: 'r1' }]), false);
});

test('receipt-photo submits skip the assistant; follow-ups and text-only use it', () => {
  const receipt = [{ receiptId: 'r1', vendor: 'Staples', amount: 12.5 }];

  assert.equal(needsSmsAssistant('', receipt), false);
  assert.equal(needsSmsAssistant('I sent a receipt photo', receipt), false);
  assert.equal(needsSmsAssistant('client lunch', receipt), false);
  assert.equal(needsSmsAssistant('tag as food', receipt), true);
  assert.equal(needsSmsAssistant('add to Travel group', receipt), true);
  assert.equal(needsSmsAssistant('How much was this?', receipt), true);
  assert.equal(needsSmsAssistant('Add $50 at Staples', null), true);
  assert.equal(needsSmsAssistant('Log 45 miles', []), true);
});
