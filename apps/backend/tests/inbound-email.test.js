const test = require('node:test');
const assert = require('node:assert/strict');

process.env.RESEND_INBOUND_DOMAIN = 'mail.tabup.co';

const {
  generateRandomLocalPart,
  isValidInboundEmail,
  buildInboundAddress,
  allocateInboundLocalPart,
} = require('../utils/inbound-email');

function localPart(n) {
  return `r${String(n).padStart(4, '0')}`;
}

test('new inbound local-parts are r plus four digits, not a sequence', () => {
  const generated = [];
  for (let i = 0; i < 40; i += 1) {
    const value = generateRandomLocalPart();
    assert.match(value, /^r\d{4}$/);
    generated.push(Number(value.slice(1)));
  }
  const unique = new Set(generated);
  assert.ok(unique.size > 1);
  const sequential = generated.slice(1).every((value, index) => value === generated[index] + 1);
  assert.equal(sequential, false);
});

test('only r####@mail.tabup.co addresses are valid', () => {
  assert.equal(isValidInboundEmail('r4821@mail.tabup.co'), true);
  assert.equal(isValidInboundEmail('r0001@mail.tabup.co'), true);
  assert.equal(isValidInboundEmail('R0042@Mail.TabUp.co'), true);
  assert.equal(isValidInboundEmail('r0037@mail.tabup.co'), true);
  assert.equal(isValidInboundEmail('r7@mail.tabup.co'), false);
  assert.equal(isValidInboundEmail('r00001@mail.tabup.co'), false);
  assert.equal(isValidInboundEmail('rk3m9xq2ab3@mail.tabup.co'), false);
  assert.equal(isValidInboundEmail('r4821@other.test'), false);
  assert.equal(isValidInboundEmail('r4821@tabup.co'), false);
  assert.equal(isValidInboundEmail('user@mail.tabup.co'), false);
  assert.equal(isValidInboundEmail(''), false);
});

test('allocation skips four-digit addresses that are already taken', async () => {
  const issued = ['r1111', 'r2222', 'r3333'];
  let i = 0;
  const seen = [];
  const value = await allocateInboundLocalPart({
    randomLocalPart: () => issued[i++],
    isTaken: async (email) => {
      seen.push(email);
      return email !== 'r3333@mail.tabup.co';
    },
  });
  assert.equal(value, 'r3333');
  assert.deepEqual(seen, issued.map((part) => `${part}@mail.tabup.co`));
  assert.equal(buildInboundAddress(value), 'r3333@mail.tabup.co');
});

test('allocation picks a random free number when the first guesses are taken', async () => {
  const value = await allocateInboundLocalPart({
    randomLocalPart: () => 'r0001',
    isTaken: async (email) => email === 'r0001@mail.tabup.co' || email === 'r0000@mail.tabup.co',
    listTaken: async () => new Set(['r0000', 'r0001']),
    randomInt: () => 0,
  });
  assert.equal(value, 'r0002');
});

test('allocation fails when every four-digit address is used', async () => {
  const taken = new Set();
  for (let n = 0; n < 10000; n += 1) taken.add(localPart(n));
  await assert.rejects(
    () => allocateInboundLocalPart({
      randomLocalPart: () => 'r0001',
      isTaken: async () => true,
      listTaken: async () => taken,
    }),
    /pool exhausted/
  );
});
