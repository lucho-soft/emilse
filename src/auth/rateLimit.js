"use strict";

function createRateLimiter({ max = 5, lockMs = 15 * 60 * 1000, windowMs = null } = {}) {
  const attempts = new Map();
  const window = windowMs || lockMs;

  return {
    check(key) {
      const row = attempts.get(key);
      if (!row) return { ok: true };
      const now = Date.now();
      if (row.lockedUntil && row.lockedUntil > now) return { ok: false, retryAt: row.lockedUntil };
      if (row.lockedUntil && row.lockedUntil <= now) {
        attempts.delete(key);
        return { ok: true };
      }
      if (now - row.first > window) {
        attempts.delete(key);
      }
      return { ok: true };
    },
    fail(key) {
      const now = Date.now();
      let row = attempts.get(key);
      if (!row || (row.lockedUntil && row.lockedUntil <= now) || now - row.first > window) {
        row = { count: 0, first: now, lockedUntil: 0 };
      }
      row.count += 1;
      if (row.count >= max) {
        row.lockedUntil = now + lockMs;
        row.count = 0;
      }
      attempts.set(key, row);
    },
    clear(key) {
      attempts.delete(key);
    },
  };
}

module.exports = { createRateLimiter };
