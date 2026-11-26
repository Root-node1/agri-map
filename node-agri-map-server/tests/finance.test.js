const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const axios = require('axios');
const mongoose = require('mongoose');
const { request, tokenFor } = require('./helpers/http');
const { getStore } = require('./helpers/mongoose-mocks');

const token = tokenFor();

const seed = (name, data) => {
  const Model = require(`../src/models/${name}`);
  const doc = new Model({ _id: new mongoose.Types.ObjectId(), createdAt: new Date(), ...data });
  getStore(name).push(doc);
  return doc;
};

const withPost = async (implementation, run) => {
  const original = axios.post;
  axios.post = implementation;
  try {
    return await run();
  } finally {
    axios.post = original;
  }
};

const webhook = (event, data, signatureOverride) => {
  const raw = JSON.stringify({ event, data });
  const signature = signatureOverride === undefined
    ? crypto.createHmac('sha512', process.env.PAYSTACK_SECRET_KEY).update(raw).digest('hex')
    : signatureOverride;
  return request('/api/webhooks/paystack', {
    method: 'POST',
    body: raw,
    headers: { 'x-paystack-signature': signature }
  });
};

test('wallet auto-creates for the JWT user and lists transactions', async () => {
  const wallet = await request('/api/wallet', { token });
  assert.equal(wallet.status, 200);
  assert.deepEqual(wallet.body.data, {
    user_id: '42', balance_kes: 0, balance: 0, currency: 'KES'
  });
  assert.equal(getStore('Wallet').length, 1);

  const transactions = await request('/api/wallet/transactions', { token });
  assert.equal(transactions.status, 200);
  assert.deepEqual(transactions.body, { success: true, data: [] });
  assert.equal(getStore('Wallet').length, 1);
});

test('loans can be applied, listed and read only by their owner', async () => {
  const created = await request('/api/loans/apply', {
    method: 'POST', token, body: { cooperative_id: '7', amount: 5000, purpose: 'irrigation' }
  });
  assert.equal(created.status, 201);
  assert.equal(created.body.success, true);
  const loan = getStore('Loan')[0];
  assert.equal(loan.userId, '42');
  assert.equal(loan.amount, 5000);
  assert.equal(loan.status, 'pending');

  const list = await request('/api/loans', { token });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);

  const detail = await request(`/api/loans/${loan._id}`, { token });
  assert.equal(detail.status, 200);
  assert.equal(String(detail.body.data._id), String(loan._id));

  const otherUser = await request(`/api/loans/${loan._id}`, { token: tokenFor({ user_id: '99' }) });
  assert.equal(otherUser.status, 404);
});

test('tokenization calls Django with the JWT and computes KES value', async () => {
  const calls = [];
  const originalGet = axios.get;
  axios.get = async (url, config) => {
    calls.push({ url, config });
    return { data: { carbon_tons: 2, methodology: 'NDVI-based estimation', confidence_score: 0.9 } };
  };
  try {
    const response = await request('/api/carbon-credits/tokenize', {
      method: 'POST', token, body: { field_id: 'field-1' }
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.success, true);
    assert.equal(response.body.data.totalValue, 13000);
    assert.equal(response.body.data.userId, '42');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'http://django.test/api/carbon/field-1/');
    assert.equal(calls[0].config.headers.Authorization, `Bearer ${token}`);
  } finally {
    axios.get = originalGet;
  }

  assert.equal(getStore('CarbonCredit').length, 1);
  assert.equal(getStore('Transaction').length, 1);
  assert.equal(getStore('Wallet')[0].balance, 0);
  assert.equal(getStore('AuditLog')[0].action, 'carbon.tokenize');

  const list = await request('/api/carbon-credits', { token });
  assert.equal(list.status, 200);
  assert.equal(list.body.data.length, 1);
});

test('selling a credit credits the wallet exactly once', async () => {
  const credit = seed('CarbonCredit', {
    userId: '42', fieldId: 'f1', amount: 6500, amountInTons: 2,
    totalValue: 6500, status: 'available', pricePerTon: 3250
  });

  const sold = await request('/api/carbon-credits/sell', {
    method: 'POST', token, body: { credit_id: String(credit._id) }
  });
  assert.equal(sold.status, 200);
  assert.equal(sold.body.data.credit.status, 'sold');
  assert.equal(sold.body.data.wallet_balance_kes, 6500);
  assert.equal(getStore('Wallet')[0].balance, 6500);
  assert.equal(getStore('Transaction')[0].category, 'carbon_credit_sale');
  assert.equal(getStore('AuditLog')[0].action, 'carbon.sell');

  const again = await request('/api/carbon-credits/sell', {
    method: 'POST', token, body: { credit_id: String(credit._id) }
  });
  assert.equal(again.status, 409);
  assert.equal(getStore('Wallet')[0].balance, 6500);
});

test('repay initializes a Paystack charge and stores a pending Payment', async () => {
  const loan = seed('Loan', { userId: '42', amount: 1000, remainingBalance: 600, status: 'approved' });
  let payload;
  await withPost(async (url, body) => {
    payload = { url, body };
    return { data: { data: { authorization_url: 'https://paystack.test/repay', reference: body.reference, access_code: 'AC' } } };
  }, async () => {
    const response = await request('/api/payments/repay', {
      method: 'POST', token, body: { loan_id: String(loan._id), amount: 500 }
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.authorization_url, 'https://paystack.test/repay');
    assert.match(response.body.data.reference, /^repay_/);
  });
  assert.equal(payload.url, 'https://api.paystack.co/transaction/initialize');
  assert.equal(payload.body.amount, 50000);
  assert.deepEqual(payload.body.channels, ['mobile_money', 'card', 'bank']);
  assert.equal(payload.body.metadata.type, 'loan_repayment');

  const payment = getStore('Payment')[0];
  assert.equal(payment.status, 'pending');
  assert.equal(payment.paymentType, 'loan_repayment');
  assert.equal(payment.userId, '42');
});

test('deposit initializes a Paystack charge with deposit metadata', async () => {
  let payload;
  await withPost(async (url, body) => {
    payload = { url, body };
    return { data: { data: { authorization_url: 'https://paystack.test/deposit', reference: body.reference, access_code: 'AC' } } };
  }, async () => {
    const response = await request('/api/payments/deposit', {
      method: 'POST', token, body: { amount: 2500 }
    });
    assert.equal(response.status, 200);
    assert.deepEqual(Object.keys(response.body.data).sort(), ['authorization_url', 'reference']);
    assert.equal(response.body.data.authorization_url, 'https://paystack.test/deposit');
    assert.match(response.body.data.reference, /^deposit_/);
  });
  assert.equal(payload.body.amount, 250000);
  assert.equal(payload.body.metadata.type, 'deposit');
  assert.equal(payload.body.metadata.user_id, '42');

  const payment = getStore('Payment')[0];
  assert.equal(payment.paymentType, 'deposit');
  assert.equal(payment.status, 'pending');
  assert.equal(payment.reference, payload.body.reference);
});

test('disburse requires an approved loan and sends KES via Paystack', async () => {
  const loan = seed('Loan', { userId: '42', amount: 1000, status: 'approved' });
  const calls = [];
  await withPost(async (url, body) => {
    calls.push({ url, body });
    if (url.endsWith('/transferrecipient')) return { data: { data: { recipient_code: 'RCP_1' } } };
    return { data: { data: { status: 'pending', transfer_code: 'TRF_1', reference: body.reference } } };
  }, async () => {
    const response = await request('/api/payments/disburse', {
      method: 'POST', token, body: { loan_id: String(loan._id), phone: '0712345678' }
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.data.transfer_code, 'TRF_1');
  });
  assert.equal(calls[0].body.account_number, '+254712345678');
  assert.equal(calls[1].body.amount, 100000);
  assert.equal(calls[1].body.currency, 'KES');
  assert.equal(getStore('Payment')[0].status, 'processing');
  assert.equal(getStore('Loan')[0].status, 'disbursed');
  assert.equal(getStore('AuditLog')[0].action, 'payment.disburse');

  const invalidPhone = await request('/api/payments/disburse', {
    method: 'POST', token, body: { loan_id: String(loan._id), phone: 'abc' }
  });
  assert.equal(invalidPhone.status, 400);
});

test('deposit webhook is signature-checked, idempotent and credits the wallet', async () => {
  seed('Payment', { userId: '42', reference: 'charge_ref', amount: 1000, paymentType: 'deposit', status: 'pending' });

  const bad = await webhook('charge.success', { reference: 'charge_ref', amount: 100000 }, 'bad-signature');
  assert.equal(bad.status, 401);

  const first = await webhook('charge.success', { reference: 'charge_ref', amount: 100000 });
  assert.equal(first.status, 200);
  assert.equal(first.body.data.processed, true);
  assert.equal(getStore('Payment')[0].status, 'completed');
  assert.equal(getStore('Wallet')[0].balance, 1000);
  assert.equal(getStore('Transaction')[0].category, 'deposit');

  const duplicate = await webhook('charge.success', { reference: 'charge_ref', amount: 100000 });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.data.duplicate, true);
  assert.equal(getStore('Transaction').length, 1);
  assert.equal(getStore('Wallet')[0].balance, 1000);
});

test('transfer webhooks update loan and payment state', async () => {
  const successLoan = seed('Loan', { userId: '42', amount: 1000, status: 'disbursed' });
  seed('Payment', { userId: '42', reference: 'trf_ok', amount: 1000, loanId: String(successLoan._id), status: 'processing' });
  const success = await webhook('transfer.success', { reference: 'trf_ok', amount: 100000 });
  assert.equal(success.status, 200);
  assert.equal(getStore('Payment').find(p => p.reference === 'trf_ok').status, 'completed');
  assert.equal(successLoan.status, 'active');

  const failedLoan = seed('Loan', { userId: '42', amount: 2000, status: 'disbursed' });
  seed('Payment', { userId: '42', reference: 'trf_fail', amount: 2000, loanId: String(failedLoan._id), status: 'processing' });
  const failed = await webhook('transfer.failed', { reference: 'trf_fail', reason: 'Invalid account' });
  assert.equal(failed.status, 200);
  assert.equal(getStore('Payment').find(p => p.reference === 'trf_fail').status, 'failed');
  assert.equal(failedLoan.status, 'approved');
});
