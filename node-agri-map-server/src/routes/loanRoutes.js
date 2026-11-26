const express = require('express');
const Loan = require('../models/Loan');
const { authMiddleware } = require('../middleware/auth');
const ApiError = require('../utils/ApiError');
const auditService = require('../services/auditService');

const router = express.Router();

router.get('/', authMiddleware, async (req, res, next) => {
  try {
    const loans = await Loan.find({ userId: String(req.user.id) }).sort({ createdAt: -1 });
    res.json({ success: true, data: loans });
  } catch (error) {
    next(error);
  }
});

router.get('/:id', authMiddleware, async (req, res, next) => {
  try {
    const loan = await Loan.findOne({ _id: req.params.id, userId: String(req.user.id) });
    if (!loan) throw new ApiError(404, 'Loan not found');
    res.json({ success: true, data: loan });
  } catch (error) {
    next(error);
  }
});

router.post('/apply', authMiddleware, async (req, res, next) => {
  try {
    const { cooperative_id, amount, purpose } = req.body;
    if (!cooperative_id || !purpose) throw new ApiError(400, 'cooperative_id and purpose are required');
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) throw new ApiError(400, 'Invalid loan amount');

    const loan = new Loan({
      userId: String(req.user.id),
      cooperativeId: String(cooperative_id),
      amount: value,
      purpose: String(purpose),
      interestRate: Number(process.env.LOAN_INTEREST_RATE) || 0,
      tenureMonths: Number(process.env.LOAN_TENURE_MONTHS) || 12,
      status: 'pending'
    });
    await loan.save();

    await auditService.claim(`loan.apply:${loan._id}`, req.user.id, 'loan.apply', {
      cooperative_id: String(cooperative_id),
      amount: value
    });

    res.status(201).json({ success: true, data: loan });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
