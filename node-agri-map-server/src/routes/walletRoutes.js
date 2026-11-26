const express = require('express');
const Transaction = require('../models/Transaction');
const { authMiddleware } = require('../middleware/auth');
const { getOrCreateWallet } = require('../services/walletService');

const router = express.Router();

router.get('/', authMiddleware, async (req, res, next) => {
  try {
    const wallet = await getOrCreateWallet(req.user.id);
    res.json({
      success: true,
      data: {
        user_id: req.user.id,
        balance_kes: wallet.balance,
        balance: wallet.balance,
        currency: 'KES'
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/transactions', authMiddleware, async (req, res, next) => {
  try {
    const wallet = await getOrCreateWallet(req.user.id);
    const transactions = await Transaction.find({ walletId: String(wallet._id) }).sort({ createdAt: -1 });
    res.json({ success: true, data: transactions });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
