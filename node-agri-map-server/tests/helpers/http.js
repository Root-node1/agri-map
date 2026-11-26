const { before, after } = require('node:test');
const jwt = require('jsonwebtoken');

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'test-django-secret';
process.env.PAYSTACK_SECRET_KEY = 'test-paystack-secret';
process.env.DJANGO_API_URL = 'http://django.test/api';
process.env.FALLBACK_USD_TO_KES_RATE = '130';
delete process.env.REDIS_URL;
delete process.env.OPEN_EXCHANGE_RATES_APP_ID;

const app = require('../../app');

let server;
let baseUrl;

before(async () => {
  server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

after(async () => {
  if (!server) return;
  const closed = new Promise(resolve => server.close(resolve));
  server.closeAllConnections(); // fetch keeps idle sockets open
  await closed;
});

const tokenFor = (claims = {}, options = {}) => jwt.sign(
  { user_id: '42', email: 'farmer@example.com', ...claims },
  process.env.JWT_SECRET,
  { algorithm: 'HS256', expiresIn: '1h', ...options }
);

const request = async (path, options = {}) => {
  const { method = 'GET', token, body, headers = {} } = options;
  const requestHeaders = { ...headers };
  let payload;
  if (body !== undefined) {
    requestHeaders['content-type'] = 'application/json';
    payload = typeof body === 'string' ? body : JSON.stringify(body);
  }
  if (token) requestHeaders.authorization = `Bearer ${token}`;

  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: requestHeaders,
    body: payload
  });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
};

module.exports = { app, request, tokenFor };
