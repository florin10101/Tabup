/**
 * SMS conversational agent module
 */

const {
  processMessage,
  acknowledgeReceiptSubmission,
  generateReceiptFollowUp,
  needsSmsAssistant,
} = require('./agent');
const { createSmsAgentTools, createDirectMonitorTools } = require('./tools');
const {
  getOrCreateConversation,
  addMessage,
  updateContext,
  clearConversation,
  formatMessagesForAI,
  CONVERSATION_TTL_MS,
} = require('./conversation');

module.exports = {
  processMessage,
  acknowledgeReceiptSubmission,
  generateReceiptFollowUp,
  needsSmsAssistant,
  createSmsAgentTools,
  createDirectMonitorTools,
  getOrCreateConversation,
  addMessage,
  updateContext,
  clearConversation,
  formatMessagesForAI,
  CONVERSATION_TTL_MS,
};
