const express = require('express');
const crypto = require('crypto');
const Loan = require('../models/Loan');
const Payment = require('../models/Payment');
const { authMiddleware } = require('../middleware/auth');
const ApiError = require('../utils/ApiError');
const paystackService = require('../services/paystackService');
const auditService = require('../services/auditService');

const router = express.Router();

const newReference = prefix => `${prefix}_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

router.post('/repay', authMiddleware, async (req, res, next) => {
  try {
    const { loan_id } = req.body;
    if (!loan_id) throw new ApiError(400, 'loan_id is required');
    const loan = await Loan.findOne({ _id: loan_id, userId: String(req.user.id) });
    if (!loan) throw new ApiError(404, 'Loan not found');

    const amount = Number(req.body.amount || loan.remainingBalance || loan.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'Invalid repayment amount');
    const reference = newReference('repay');

    const result = await paystackService.initializePayment({
      amountKes: amount,
      email: req.user.email,
      reference,
      metadata: { type: 'loan_repayment', user_id: req.user.id, reference_id: String(loan._id) }
    });

    const payment = new Payment({
      userId: String(req.user.id),
      loanId: String(loan._id),
      cooperativeId: loan.cooperativeId || undefined,
      reference,
      amount,
      currency: 'KES',
      paymentMethod: 'card',
      paymentType: 'loan_repayment',
      status: 'pending',
      gatewayResponse: { reference, status: 'pending', raw: result }
    });
    await payment.save();

    await auditService.claim(`payment.repay:${reference}`, req.user.id, 'payment.repay', {
      loan_id: String(loan._id), reference, amount_kes: amount
    });

    res.json({ success: true, data: { authorization_url: result.authorization_url, reference } });
  } catch (error) {
    next(error);
  }
});

router.post('/deposit', authMiddleware, async (req, res, next) => {
  try {
    const amount = Number(req.body.amount);
    if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'Invalid deposit amount');
    const reference = newReference('deposit');

    const result = await paystackService.initializePayment({
      amountKes: amount,
      email: req.user.email,
      reference,
      metadata: { type: 'deposit', user_id: req.user.id }
    });

    const payment = new Payment({
      userId: String(req.user.id),
      reference,
      amount,
      currency: 'KES',
      paymentMethod: 'card',
      paymentType: 'deposit',
      status: 'pending',
      gatewayResponse: { reference, status: 'pending', raw: result }
    });
    await payment.save();

    await auditService.claim(`payment.deposit:${reference}`, req.user.id, 'payment.deposit', {
      reference, amount_kes: amount
    });

    res.json({ success: true, data: { authorization_url: result.authorization_url, reference } });
  } catch (error) {
    next(error);
  }
});

router.post('/disburse', authMiddleware, async (req, res, next) => {
  try {
    const { loan_id, user_id, phone } = req.body;
    if (!phone) throw new ApiError(400, 'phone is required');
    if (!loan_id && !user_id) throw new ApiError(400, 'loan_id or user_id is required');

    let loan = null;
    let amount;
    if (loan_id) {
      loan = await Loan.findOne({ _id: loan_id, userId: String(req.user.id) });
      if (!loan) throw new ApiError(404, 'Loan not found');
      if (loan.status !== 'approved') throw new ApiError(400, 'Loan is not approved for disbursement');
      amount = Number(req.body.amount || loan.amount);
    } else {
      if (String(user_id) !== String(req.user.id) && !['admin', 'cooperative_admin'].includes(req.user.role)) {
        throw new ApiError(403, 'Cannot disburse to another user');
      }
      amount = Number(req.body.amount);
    }
    if (!Number.isFinite(amount) || amount <= 0) throw new ApiError(400, 'Invalid disbursement amount');
    try {
      paystackService.normalizeKenyanPhone(phone);
    } catch (error) {
      throw new ApiError(400, 'Invalid Kenyan phone number');
    }

    const recipient = await paystackService.createMpesaRecipient({
      phone,
      name: req.body.name || req.user.email
    });
    if (!recipient.recipient_code) throw new ApiError(502, 'Paystack did not return a recipient code');

    const reference = newReference('payout');
    const transfer = await paystackService.initiateTransfer({
      amountKes: amount,
      recipientCode: recipient.recipient_code,
      reference,
      reason: loan ? 'Loan disbursement' : 'Payout'
    });

    const payment = new Payment({
      userId: String(req.user.id),
      loanId: loan ? String(loan._id) : undefined,
      reference,
      amount,
      currency: 'KES',
      paymentMethod: 'mpesa',
      paymentType: 'loan_disbursement',
      status: 'processing',
      gatewayResponse: { reference, status: transfer.status || 'pending', raw: transfer }
    });
    await payment.save();

    if (loan) {
      loan.status = 'disbursed';
      loan.disbursementDate = new Date();
      await loan.save();
    }

    await auditService.claim(`payment.disburse:${reference}`, req.user.id, 'payment.disburse', {
      reference, amount_kes: amount, recipient_code: recipient.recipient_code
    });

    res.json({ success: true, data: transfer });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
