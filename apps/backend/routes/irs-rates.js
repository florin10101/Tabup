const express = require('express');
const { requireAuth } = require('../middleware/auth');
const { syncAndListIrsRates } = require('../services/irs-rates');

const router = express.Router();

router.get('/', requireAuth, async (req, res) => {
  try {
    const rates = await syncAndListIrsRates();
    res.json({ rates });
  } catch (error) {
    console.error('Error fetching IRS mileage rates:', error);
    res.status(500).json({ error: 'Failed to fetch IRS mileage rates' });
  }
});

module.exports = router;
