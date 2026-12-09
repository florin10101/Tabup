const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { writeActivityEvent } = require('../services/activity-log');
const { loginActivityDetails } = require('../services/login-activity');

const router = express.Router();

router.post('/login', requireAuth, async (req, res) => {
  try {
    const details = loginActivityDetails(req.user, req.body);
    await writeActivityEvent(req.user.uid, details);
    res.json({ success: true });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    console.error('[activity] Failed to record login:', error);
    res.status(500).json({ error: 'Failed to record login activity' });
  }
});

module.exports = router;
