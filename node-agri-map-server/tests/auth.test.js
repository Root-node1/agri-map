const test = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');
const { authMiddleware, authorize } = require('../src/middleware/auth');
const { request, tokenFor } = require('./helpers/http');

const invoke = authorization => {
  const req = authorization === undefined ? { headers: {} } : { headers: { authorization } };
  let error;
  authMiddleware(req, {}, err => { error = err; });
  return { req, error };
};

test('valid Django JWT maps claims without any Mongo lookup', () => {
  const token = tokenFor({ role: 'cooperative_admin', cooperative_ids: [7, 9] });
  const { req, error } = invoke(`Bearer ${token}`);
  assert.equal(error, undefined);
  assert.deepEqual(req.user, {
    id: '42', email: 'farmer@example.com', role: 'cooperative_admin', cooperative_ids: [7, 9]
  });
  assert.equal(req.userId, '42');
  assert.equal(req.userRole, 'cooperative_admin');
});

test('auth rejects missing, tampered, expired and non-HS256 tokens', () => {
  assert.equal(invoke(undefined).error.statusCode, 401);
  assert.equal(invoke('Bearer').error.statusCode, 401);

  const foreign = jwt.sign({ user_id: '42', email: 'farmer@example.com' }, 'wrong-secret', { algorithm: 'HS256' });
  assert.equal(invoke(`Bearer ${foreign}`).error.statusCode, 401);

  const expired = jwt.sign({ user_id: '42', email: 'farmer@example.com', exp: Math.floor(Date.now() / 1000) - 10 },
    process.env.JWT_SECRET, { algorithm: 'HS256' });
  assert.equal(invoke(`Bearer ${expired}`).error.statusCode, 401);

  const hs384 = jwt.sign({ user_id: '42', email: 'farmer@example.com' }, process.env.JWT_SECRET, { algorithm: 'HS384' });
  assert.equal(invoke(`Bearer ${hs384}`).error.statusCode, 401);
});

test('auth requires user_id and email claims; authorize checks role', () => {
  const noClaims = jwt.sign({ id: '42' }, process.env.JWT_SECRET, { algorithm: 'HS256' });
  assert.equal(invoke(`Bearer ${noClaims}`).error.statusCode, 401);

  let status;
  authorize('admin')({ user: { role: 'farmer' } }, {}, err => { status = err.statusCode; });
  assert.equal(status, 403);
  let allowed = false;
  authorize('admin')({ user: { role: 'admin' } }, {}, () => { allowed = true; });
  assert.equal(allowed, true);
});

test('GET /api/auth/me returns the JWT identity only', async () => {
  const response = await request('/api/auth/me', { token: tokenFor({ role: 'investor' }) });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body, {
    success: true,
    data: { id: '42', email: 'farmer@example.com', role: 'investor', cooperative_ids: [] }
  });
  const unauthorized = await request('/api/auth/me');
  assert.equal(unauthorized.status, 401);
});
