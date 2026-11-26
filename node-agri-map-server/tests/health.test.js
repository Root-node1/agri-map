const test = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');
const { request } = require('./helpers/http');

const descriptor = Object.getOwnPropertyDescriptor(mongoose.connection, 'readyState');
if (descriptor) Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });

test('GET /health reports 503 while Mongo is disconnected', async () => {
  Object.defineProperty(mongoose.connection, 'readyState', { value: 0, configurable: true });
  const response = await request('/health');
  assert.equal(response.status, 503);
  assert.equal(response.body.status, 'degraded');
  assert.equal(response.body.mongodb, 'disconnected');
});

test('GET /health reports 200 when mongoose is connected', async () => {
  Object.defineProperty(mongoose.connection, 'readyState', { value: 1, configurable: true });
  const response = await request('/health');
  assert.equal(response.status, 200);
  assert.equal(response.body.status, 'OK');
  assert.equal(response.body.mongodb, 'connected');
  if (descriptor) Object.defineProperty(mongoose.connection, 'readyState', descriptor);
  else delete mongoose.connection.readyState;
});
