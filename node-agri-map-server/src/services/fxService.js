const axios = require('axios');

const CACHE_KEY = 'fx:usd:kes';
const TTL_SECONDS = 12 * 60 * 60;
const memoryCache = new Map();
let redisClient = null;
let redisConnection = null;

const fallbackRate = () => Number(process.env.FALLBACK_USD_TO_KES_RATE) || 130;

const getRedisClient = async () => {
  if (!process.env.REDIS_URL) return null;
  if (redisClient) return redisClient;
  if (!redisConnection) {
    const { createClient } = require('redis');
    redisClient = createClient({ url: process.env.REDIS_URL });
    redisClient.on('error', () => {}); // Redis is an optional cache.
    redisConnection = redisClient.connect().catch(() => {
      redisClient = null;
      return null;
    });
  }
  await redisConnection;
  return redisClient;
};

const getUsdToKesRate = async () => {
  try {
    const local = memoryCache.get(CACHE_KEY);
    if (local && local.expiresAt > Date.now()) return local.value;

    const redis = await getRedisClient();
    if (redis) {
      const cached = await redis.get(CACHE_KEY);
      const rate = Number(cached);
      if (Number.isFinite(rate) && rate > 0) {
        memoryCache.set(CACHE_KEY, { value: rate, expiresAt: Date.now() + TTL_SECONDS * 1000 });
        return rate;
      }
    }

    const appId = process.env.OPEN_EXCHANGE_RATES_APP_ID;
    if (!appId) return fallbackRate();

    const { data } = await axios.get('https://openexchangerates.org/api/latest.json', {
      params: { app_id: appId, symbols: 'KES' },
      timeout: 5000
    });
    const rate = Number(data && data.rates && data.rates.KES);
    if (!Number.isFinite(rate) || rate <= 0) return fallbackRate();

    memoryCache.set(CACHE_KEY, { value: rate, expiresAt: Date.now() + TTL_SECONDS * 1000 });
    if (redis) await redis.set(CACHE_KEY, String(rate), { EX: TTL_SECONDS }).catch(() => {});
    return rate;
  } catch (error) {
    return fallbackRate();
  }
};

const clearCache = async () => {
  memoryCache.delete(CACHE_KEY);
  const redis = await getRedisClient();
  if (redis) await redis.del(CACHE_KEY).catch(() => {});
};

module.exports = { getUsdToKesRate, clearCache };
