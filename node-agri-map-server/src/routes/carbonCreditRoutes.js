const axios = require('axios');
const express = require('express');
const crypto = require('crypto');
const CarbonCredit = require('../models/CarbonCredit');
const Transaction = require('../models/Transaction');
const { authMiddleware } = require('../middleware/auth');
const ApiError = require('../utils/ApiError');
const { round2 } = require('../utils/money');
const { getOrCreateWallet, addTransaction } = require('../services/walletService');
const { getUsdToKesRate } = require('../services/fxService');
const auditService = require('../services/auditService');

const router = express.Router();

const fetchCarbon = async (fieldId, authorization) => {
  const base = String(process.env.DJANGO_API_URL || '').replace(/\/$/, '');
  const url = `${base}/carbon/${encodeURIComponent(fieldId)}/`;
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const response = await axios.get(url, { headers: { Authorization: authorization }, timeout: 5000 });
      return (response.data && response.data.data) || response.data || {};
    } catch (error) {
      lastError = error;
      const status = error.response && error.response.status;
      if (status >= 400 && status < 500) throw error;
      if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 50 * (attempt + 1)));
    }
  }
  throw lastError;
};

router.get('/', authMiddleware, async (req, res, next) => {
  try {
    const credits = await CarbonCredit.find({ userId: String(req.user.id) }).sort({ createdAt: -1 });
    res.json({ success: true, data: credits });
  } catch (error) {
    next(error);
  }
});

router.post('/tokenize', authMiddleware, async (req, res, next) => {
  try {
    const fieldId = req.body.field_id;
    if (!fieldId) throw new ApiError(400, 'field_id is required');

    let djangoData;
    try {
      djangoData = await fetchCarbon(fieldId, req.headers.authorization);
    } catch (error) {
      const status = error.response && error.response.status;
      throw new ApiError(status && status < 500 ? status : 502, 'Could not fetch carbon data from Django');
    }

    const tons = Number(djangoData.carbon_tons ?? djangoData.carbonTons);
    if (!Number.isFinite(tons) || tons <= 0) throw new ApiError(502, 'Invalid carbon data from Django');

    const usdRate = await getUsdToKesRate();
    const pricePerTonUsd = Number(process.env.CARBON_PRICE_PER_TON_USD) || 50;
    const pricePerTon = round2(pricePerTonUsd * usdRate);
    const totalValue = round2(tons * pricePerTon);

    const credit = new CarbonCredit({
      creditId: `cc_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`,
      userId: String(req.user.id),
      cooperativeId: req.user.cooperative_ids[0] == null ? undefined : String(req.user.cooperative_ids[0]),
      fieldId: String(fieldId),
      amount: totalValue,
      amountInTons: tons,
      methodology: djangoData.methodology || 'NDVI-based estimation',
      verificationStatus: 'verified',
      verificationDate: new Date(),
      confidenceScore: Number(djangoData.confidence_score ?? 0.87),
      tokenized: true,
      status: 'available',
      pricePerTon,
      totalValue,
      metadata: djangoData.metadata || {}
    });
    await credit.save();

    const wallet = await getOrCreateWallet(req.user.id);
    // shortcut: tokenization records the asset; cash is only credited on sale.
    const transaction = new Transaction({
      walletId: String(wallet._id),
      userId: String(req.user.id),
      amount: totalValue,
      type: 'credit',
      category: 'carbon_credit_purchase',
      status: 'completed',
      description: `Carbon credits tokenized for field ${fieldId}`,
      reference: credit.creditId
    });
    await transaction.save();

    await auditService.claim(`carbon.tokenize:${credit.creditId}`, req.user.id, 'carbon.tokenize', {
      field_id: fieldId,
      carbon_tons: tons,
      value_kes: totalValue
    });

    res.json({ success: true, data: credit });
  } catch (error) {
    next(error);
  }
});

router.post('/sell', authMiddleware, async (req, res, next) => {
  try {
    const creditId = req.body.credit_id;
    if (!creditId) throw new ApiError(400, 'credit_id is required');

    const credit = await CarbonCredit.findOne({ _id: creditId, userId: String(req.user.id) });
    if (!credit) throw new ApiError(404, 'Carbon credit not found');
    if (credit.status === 'sold') throw new ApiError(409, 'Carbon credit already sold');

    const value = round2(Number(credit.totalValue ?? credit.amount));
    if (!Number.isFinite(value) || value <= 0) throw new ApiError(400, 'Carbon credit has no sale value');

    credit.status = 'sold';
    credit.soldTo = { userId: String(req.user.id), date: new Date(), amount: value };
    await credit.save();

    const wallet = await getOrCreateWallet(req.user.id);
    const transaction = await addTransaction({
      wallet,
      userId: req.user.id,
      amount: value,
      type: 'credit',
      category: 'carbon_credit_sale',
      description: 'Carbon credit sale',
      reference: String(credit._id)
    });

    await auditService.claim(`carbon.sell:${credit._id}`, req.user.id, 'carbon.sell', {
      credit_id: String(credit._id),
      value_kes: value
    });

    res.json({
      success: true,
      data: { credit, transaction, wallet_balance_kes: wallet.balance }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
