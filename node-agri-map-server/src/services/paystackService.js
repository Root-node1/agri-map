const axios = require('axios');
const crypto = require('crypto');

const BASE_URL = 'https://api.paystack.co';
const headers = () => ({
  Authorization: `Bearer ${process.env.PAYSTACK_SECRET_KEY || ''}`,
  'Content-Type': 'application/json'
});

const initializePayment = async ({ amountKes, email, reference, metadata }) => {
  const amount = Number(amountKes);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Invalid amount');

  const { data } = await axios.post(`${BASE_URL}/transaction/initialize`, {
    amount: Math.round(amount * 100),
    currency: 'KES',
    email,
    reference,
    channels: ['mobile_money', 'card', 'bank'],
    metadata: {
      ...(metadata || {}),
      type: metadata && metadata.type,
      user_id: metadata && metadata.user_id,
      reference_id: metadata && metadata.reference_id
    }
  }, { headers: headers(), timeout: 10000 });

  const result = (data && data.data) || {};
  return {
    authorization_url: result.authorization_url,
    reference: result.reference || reference,
    access_code: result.access_code
  };
};

const normalizeKenyanPhone = phone => {
  const value = String(phone || '').replace(/[\s()-]/g, '');
  if (/^0[17]\d{8}$/.test(value)) return `+254${value.slice(1)}`;
  if (/^\+254[17]\d{8}$/.test(value)) return value;
  if (/^254[17]\d{8}$/.test(value)) return `+${value}`;
  throw new Error('Invalid Kenyan phone number');
};

const createMpesaRecipient = async ({ phone, name }) => {
  const { data } = await axios.post(`${BASE_URL}/transferrecipient`, {
    type: 'mobile_money',
    bank_code: 'MPESA',
    account_number: normalizeKenyanPhone(phone),
    name,
    currency: 'KES'
  }, { headers: headers(), timeout: 10000 });
  return (data && data.data) || {};
};

const initiateTransfer = async ({ amountKes, recipientCode, reference, reason }) => {
  const amount = Number(amountKes);
  if (!Number.isFinite(amount) || amount <= 0) throw new Error('Invalid amount');

  const { data } = await axios.post(`${BASE_URL}/transfer`, {
    source: 'balance',
    amount: Math.round(amount * 100),
    recipient: recipientCode,
    currency: 'KES',
    reference,
    reason
  }, { headers: headers(), timeout: 10000 });

  const result = (data && data.data) || {};
  return { ...result, reference: result.reference || reference };
};

const verifyWebhookSignature = (rawBody, signatureHeader) => {
  const secret = process.env.PAYSTACK_SECRET_KEY;
  if (!secret || !signatureHeader || typeof signatureHeader !== 'string') return false;
  if (!Buffer.isBuffer(rawBody) && typeof rawBody !== 'string') return false;

  const expected = crypto.createHmac('sha512', secret).update(rawBody).digest('hex');
  const received = Buffer.from(signatureHeader, 'utf8');
  const calculated = Buffer.from(expected, 'utf8');
  return received.length === calculated.length && crypto.timingSafeEqual(received, calculated);
};

module.exports = {
  initializePayment,
  normalizeKenyanPhone,
  createMpesaRecipient,
  initiateTransfer,
  verifyWebhookSignature
};
