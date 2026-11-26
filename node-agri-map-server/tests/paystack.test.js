process.env.PAYSTACK_SECRET_KEY = 'test-paystack-secret';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const axios = require('axios');
const paystack = require('../src/services/paystackService');

const withPost = async (implementation, run) => {
  const original = axios.post;
  axios.post = implementation;
  try {
    return await run();
  } finally {
    axios.post = original;
  }
};

test('initializePayment sends kobo, KES, channels and metadata', async () => {
  let payload;
  let config;
  await withPost(async (url, body, cfg) => {
    payload = { url, body };
    config = cfg;
    return { data: { data: { authorization_url: 'https://paystack.test/pay', reference: 'repay_1', access_code: 'AC_1' } } };
  }, async () => {
    const result = await paystack.initializePayment({
      amountKes: 1234.567,
      email: 'farmer@example.com',
      reference: 'repay_1',
      metadata: { type: 'loan_repayment', user_id: '42', reference_id: 'loan_1' }
    });
    assert.deepEqual(result, { authorization_url: 'https://paystack.test/pay', reference: 'repay_1', access_code: 'AC_1' });
  });
  assert.equal(payload.url, 'https://api.paystack.co/transaction/initialize');
  assert.equal(payload.body.amount, 123457);
  assert.equal(payload.body.currency, 'KES');
  assert.deepEqual(payload.body.channels, ['mobile_money', 'card', 'bank']);
  assert.equal(payload.body.metadata.type, 'loan_repayment');
  assert.equal(payload.body.metadata.user_id, '42');
  assert.equal(payload.body.metadata.reference_id, 'loan_1');
  assert.equal(config.headers.Authorization, `Bearer ${process.env.PAYSTACK_SECRET_KEY}`);
  assert.ok(config.timeout > 0);
});

test('normalizeKenyanPhone normalizes Safaricom numbers and rejects invalid input', () => {
  assert.equal(paystack.normalizeKenyanPhone('0712345678'), '+254712345678');
  assert.equal(paystack.normalizeKenyanPhone('  +254 712 345 678 '), '+254712345678');
  assert.equal(paystack.normalizeKenyanPhone('0100000000'), '+254100000000');
  assert.throws(() => paystack.normalizeKenyanPhone('12345'), /Invalid Kenyan phone number/);
  assert.throws(() => paystack.normalizeKenyanPhone(''), /Invalid Kenyan phone number/);
});

test('Mpesa recipient and transfer payloads are correct', async () => {
  const calls = [];
  await withPost(async (url, body) => {
    calls.push({ url, body });
    if (url.endsWith('/transferrecipient')) return { data: { data: { recipient_code: 'RCP_1' } } };
    return { data: { data: { status: 'pending', transfer_code: 'TRF_1' } } };
  }, async () => {
    const recipient = await paystack.createMpesaRecipient({ phone: '0712345678', name: 'Farmer One' });
    assert.equal(recipient.recipient_code, 'RCP_1');
    const transfer = await paystack.initiateTransfer({
      amountKes: 99.5, recipientCode: 'RCP_1', reference: 'payout_1', reason: 'Loan disbursement'
    });
    assert.equal(transfer.reference, 'payout_1');
    assert.equal(transfer.transfer_code, 'TRF_1');
  });
  assert.deepEqual(calls[0].body, {
    type: 'mobile_money', bank_code: 'MPESA', account_number: '+254712345678',
    name: 'Farmer One', currency: 'KES'
  });
  assert.deepEqual(calls[1].body, {
    source: 'balance', amount: 9950, recipient: 'RCP_1', currency: 'KES',
    reference: 'payout_1', reason: 'Loan disbursement'
  });
});

test('webhook HMAC-SHA512 verification rejects missing and invalid signatures', () => {
  const raw = Buffer.from('{"event":"charge.success"}');
  const signature = crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex');
  assert.equal(paystack.verifyWebhookSignature(raw, signature), true);
  assert.equal(paystack.verifyWebhookSignature(raw.toString(), signature), true);
  assert.equal(paystack.verifyWebhookSignature(raw, 'deadbeef'), false);
  assert.equal(paystack.verifyWebhookSignature(raw, undefined), false);
  assert.equal(paystack.verifyWebhookSignature(undefined, signature), false);
});
