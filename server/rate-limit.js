/**
 * Простой in-memory rate limiter (fixed window) без внешних зависимостей.
 * Счётчики живут в памяти процесса и сбрасываются при перезапуске сервера.
 * Используется для защиты входа и восстановления пароля от перебора и спама.
 */
export function createRateLimiter({ windowMs, max }) {
  const buckets = new Map();
  let lastSweep = 0;

  function sweep(now) {
    if (now - lastSweep < windowMs) return;
    lastSweep = now;
    for (const [key, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(key);
    }
  }

  return {
    /** Учитывает попытку и сообщает, можно ли её пропустить. */
    consume(key, now = Date.now()) {
      sweep(now);
      let bucket = buckets.get(key);
      if (!bucket || bucket.resetAt <= now) {
        bucket = { count: 0, resetAt: now + windowMs };
        buckets.set(key, bucket);
      }
      bucket.count += 1;
      return {
        allowed: bucket.count <= max,
        remaining: Math.max(0, max - bucket.count),
        retryAfterSec: Math.max(1, Math.ceil((bucket.resetAt - now) / 1000)),
      };
    },
    reset() {
      buckets.clear();
      lastSweep = 0;
    },
    size() {
      return buckets.size;
    },
  };
}
