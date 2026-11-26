const express = require('express');
const Loan = require('../models/Loan');
const Payment = require('../models/Payment');
const Wallet = require('../models/Wallet');
const paystackService = require('../services/paystackService');
const auditService = require('../services/auditService');
const { getOrCreateWallet, addTransaction } = require('../services/walletService');
const { round2 } = require('../utils/money');

const router = express.Router();

router.post('/', async (req, res, next) => {
  const rawBody = Buffer.isBuffer(req.body) ? req.body : Buffer.from('');
  if (!paystackService.verifyWebhookSignature(rawBody, req.headers['x-paystack-signature'])) {
    return res.status(401).json({ success: false, message: 'Invalid webhook signature' });
  }

  let event;
  try {
    event = JSON.parse(rawBody.toString('utf8'));
  } catch (error) {
    return res.status(400).json({ success: false, message: 'Invalid webhook payload' });
  }

  const data = event.data || {};
  if (!data.reference) return res.status(400).json({ success: false, message: 'Missing payment reference' });

  const eventKey = `paystack:${event.event}:${data.reference}`;
  let claimed = false;
  try {
    const payment = await Payment.findOne({ reference: data.reference });
    claimed = await auditService.claim(eventKey, payment && payment.userId, event.event, data);
    if (!claimed) return res.json({ success: true, data: { duplicate: true }, message: 'Duplicate webhook ignored' });

    const amount = round2(data.amount != null ? Number(data.amount) / 100 : (payment ? payment.amount : 0));

    if (event.event === 'charge.success') {
      if (!payment) throw new Error('Unknown payment reference');
      payment.status = 'completed';
      payment.paidAt = new Date();
      payment.webhookReceived = true;
      await payment.save();

      if (payment.paymentType === 'deposit') {
        const wallet = await getOrCreateWallet(payment.userId);
        await addTransaction({
          wallet,
          userId: payment.userId,
          amount,
          type: 'credit',
          category: 'deposit',
          description: 'Paystack deposit',
          reference: data.reference
        });
      } else if (payment.loanId) {
        const loan = await Loan.findOne({ _id: payment.loanId, userId: payment.userId });
        if (loan) {
          loan.totalPaid = round2((Number(loan.totalPaid) || 0) + amount);
          loan.remainingBalance = round2(Math.max(0, (Number(loan.remainingBalance) || loan.amount) - amount));
          loan.status = loan.remainingBalance === 0 ? 'completed' : 'active';
          await loan.save();
        }
        const wallet = await Wallet.findOne({ userId: String(payment.userId) });
        if (wallet && Number(wallet.balance) >= amount && amount > 0) {
          await addTransaction({
            wallet,
            userId: payment.userId,
            amount,
            type: 'debit',
            category: 'loan_repayment',
            description: 'Loan repayment via Paystack',
            reference: data.reference
          });
        }
      }
    } else if (event.event === 'transfer.success') {
      if (!payment) throw new Error('Unknown payment reference');
      payment.status = 'completed';
      payment.paidAt = new Date();
      payment.webhookReceived = true;
      await payment.save();
      if (payment.loanId) {
        const loan = await Loan.findOne({ _id: payment.loanId, userId: payment.userId });
        if (loan) {
          loan.status = 'active';
          loan.disbursementDate = new Date();
          await loan.save();
        }
      }
    } else if (event.event === 'transfer.failed') {
      if (!payment) throw new Error('Unknown payment reference');
      payment.status = 'failed';
      payment.failureReason = data.reason || 'Transfer failed';
      payment.webhookReceived = true;
      await payment.save();
      if (payment.loanId) {
        const loan = await Loan.findOne({ _id: payment.loanId, userId: payment.userId });
        if (loan && loan.status === 'disbursed') {
          loan.status = 'approved';
          await loan.save();
        }
      }
    }

    res.json({ success: true, data: { processed: true, event: event.event } });
  } catch (error) {
    if (claimed) await auditService.release(eventKey);
    next(error);
  }
});

module.exports = router;
