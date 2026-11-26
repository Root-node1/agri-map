const test = require('node:test');
const assert = require('node:assert/strict');
const axios = require('axios');
const { getUsdToKesRate, clearCache } = require('../src/services/fxService');

const withGet = async (implementation, run) => {
  const original = axios.get;
  axios.get = implementation;
  try {
    return await run();
  } finally {
    axios.get = original;
  }
};

test('USD→KES rate is fetched with app_id and cached for 12 hours', async () => {
  await clearCache();
  process.env.OPEN_EXCHANGE_RATES_APP_ID = 'oa-test';
  let calls = [];
  await withGet(async (url, config) => {
    calls.push({ url, config });
    return { data: { rates: { KES: 133.5 } } };
  }, async () => {
    assert.equal(await getUsdToKesRate(), 133.5);
    assert.equal(await getUsdToKesRate(), 133.5);
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://openexchangerates.org/api/latest.json');
  assert.deepEqual(calls[0].config.params, { app_id: 'oa-test', symbols: 'KES' });
  assert.ok(calls[0].config.timeout > 0);
  delete process.env.OPEN_EXCHANGE_RATES_APP_ID;
});

test('clearCache forces a refetch', async () => {
  await clearCache();
  process.env.OPEN_EXCHANGE_RATES_APP_ID = 'oa-test';
  let count = 0;
  await withGet(async () => {
    count++;
    return { data: { rates: { KES: 129 } } };
  }, async () => {
    assert.equal(await getUsdToKesRate(), 129);
    await clearCache();
    assert.equal(await getUsdToKesRate(), 129);
  });
  assert.equal(count, 2);
  delete process.env.OPEN_EXCHANGE_RATES_APP_ID;
});

test('any upstream error falls back to the configured default rate', async () => {
  await clearCache();
  process.env.OPEN_EXCHANGE_RATES_APP_ID = 'oa-test';
  await withGet(async () => { throw new Error('upstream down'); }, async () => {
    assert.equal(await getUsdToKesRate(), 130);
  });
  process.env.FALLBACK_USD_TO_KES_RATE = '145.75';
  delete process.env.OPEN_EXCHANGE_RATES_APP_ID;
  await withGet(async () => { throw new Error('should not be called'); }, async () => {
    assert.equal(await getUsdToKesRate(), 145.75);
  });
  process.env.FALLBACK_USD_TO_KES_RATE = '130';
});
