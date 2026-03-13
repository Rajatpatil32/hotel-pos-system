/**
 * Simple cache layer — in-memory LRU with optional Redis upgrade.
 *
 * Usage:
 *   const cache = require('./cache');
 *   await cache.set('user:123', userData, 300);   // TTL in seconds
 *   const hit = await cache.get('user:123');
 *   await cache.del('user:123');
 */
const { logger } = require('./logger');

// ── In-memory LRU store (default, works in single-process + cluster) ──
const _store = new Map();
const MAX_KEYS = 5000;

function _evict() {
  if (_store.size <= MAX_KEYS) return;
  // Delete oldest 20% of entries
  const toDelete = Math.floor(MAX_KEYS * 0.2);
  let count = 0;
  for (const key of _store.keys()) {
    if (count >= toDelete) break;
    _store.delete(key);
    count++;
  }
}

const memoryStore = {
  async get(key) {
    const entry = _store.get(key);
    if (!entry) return null;
    if (Date.now() > entry.expiresAt) {
      _store.delete(key);
      return null;
    }
    // Move to end (LRU refresh)
    _store.delete(key);
    _store.set(key, entry);
    return entry.value;
  },
  async set(key, value, ttlSeconds = 300) {
    _store.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
    _evict();
  },
  async del(key) {
    _store.delete(key);
  },
  async delPattern(pattern) {
    // Simple prefix match: 'user:*' → delete all keys starting with 'user:'
    const prefix = pattern.replace(/\*$/, '');
    for (const key of _store.keys()) {
      if (key.startsWith(prefix)) _store.delete(key);
    }
  },
  async flush() {
    _store.clear();
  },
};

// ── Redis store (optional, activated by REDIS_URL env) ────────────────
let redisStore = null;

function initRedis() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) return;

  try {
    const Redis = require('ioredis');
    const client = new Redis(redisUrl, {
      maxRetriesPerRequest: 3,
      retryStrategy: (times) => Math.min(times * 200, 5000),
      lazyConnect: true,
    });
    client.connect().catch(() => {});

    client.on('connect', () => logger.info('[CACHE] Redis connected'));
    client.on('error', (err) => {
      logger.warn('[CACHE] Redis error, falling back to memory:', err.message);
      redisStore = null;
    });

    redisStore = {
      async get(key) {
        const val = await client.get(key);
        return val ? JSON.parse(val) : null;
      },
      async set(key, value, ttlSeconds = 300) {
        await client.setex(key, ttlSeconds, JSON.stringify(value));
      },
      async del(key) {
        await client.del(key);
      },
      async delPattern(pattern) {
        // Use SCAN instead of KEYS to avoid blocking Redis (O(N) KEYS blocks the server)
        let cursor = '0';
        do {
          const [nextCursor, keys] = await client.scan(cursor, 'MATCH', pattern, 'COUNT', 100);
          cursor = nextCursor;
          if (keys.length) await client.del(...keys);
        } while (cursor !== '0');
      },
      async flush() {
        await client.flushdb();
      },
    };
  } catch {
    logger.info('[CACHE] ioredis not installed — using in-memory cache');
  }
}

initRedis();

// ── Exported interface (auto-fallback to memory if Redis unavailable) ──
module.exports = {
  async get(key) {
    try {
      if (redisStore) return await redisStore.get(key);
    } catch (err) {
      logger.warn('[CACHE] Redis get failed, falling back to memory:', err.message);
    }
    return memoryStore.get(key);
  },
  async set(key, value, ttlSeconds = 300) {
    try {
      if (redisStore) return await redisStore.set(key, value, ttlSeconds);
    } catch (err) {
      logger.warn('[CACHE] Redis set failed, falling back to memory:', err.message);
    }
    return memoryStore.set(key, value, ttlSeconds);
  },
  async del(key) {
    try {
      if (redisStore) return await redisStore.del(key);
    } catch (err) {
      logger.warn('[CACHE] Redis del failed, falling back to memory:', err.message);
    }
    return memoryStore.del(key);
  },
  async delPattern(pattern) {
    try {
      if (redisStore) return await redisStore.delPattern(pattern);
    } catch (err) {
      logger.warn('[CACHE] Redis delPattern failed, falling back to memory:', err.message);
    }
    return memoryStore.delPattern(pattern);
  },
  async flush() {
    try {
      if (redisStore) return await redisStore.flush();
    } catch (err) {
      logger.warn('[CACHE] Redis flush failed, falling back to memory:', err.message);
    }
    return memoryStore.flush();
  },
};
