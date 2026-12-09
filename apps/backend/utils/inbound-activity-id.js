const { createHash } = require('node:crypto');

function inboundActivityId(channel, providerId, outcome, part = '') {
  const digest = createHash('sha256')
    .update(`${providerId}\0${part}`)
    .digest('hex')
    .slice(0, 32);
  return `inbound-${channel}-${digest}-${outcome}`;
}

module.exports = { inboundActivityId };
