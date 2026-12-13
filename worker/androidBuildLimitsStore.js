// Per-user and per-visitor daily build limits for the Android studio,
// stored in one Durable Object (worker/androidBuildLimitsObject.js).
//
// Plain JavaScript over a storage object with the Durable Object storage API's
// list / put / delete, so testing/testAndroidBuildWorker.js can run it in Node.

export const DEFAULT_ANDROID_BUILDS_PER_USER_DAY = 10;
export const DEFAULT_ANDROID_BUILDS_PER_VISITOR_DAY = 20;
export const DEFAULT_ANDROID_BUILD_COOLDOWN_MS = 15_000;

const DAY_MS = 86_400_000;
const DELETE_BATCH = 128;
const USER_PREFIX = 'au:';
const VISITOR_PREFIX = 'av:';

export function createAndroidBuildLimitsStore(storage, {
  now = Date.now,
  perUserDay = DEFAULT_ANDROID_BUILDS_PER_USER_DAY,
  perVisitorDay = DEFAULT_ANDROID_BUILDS_PER_VISITOR_DAY,
  cooldownMs = DEFAULT_ANDROID_BUILD_COOLDOWN_MS,
} = {}) {
  const userCounts = new Map(); // userId -> { start, count, lastAt }
  const visitorCounts = new Map(); // visitor -> { start, count }

  let loading = null;
  const load = () => {
    loading ??= (async () => {
      const saved = await storage.list();
      const stale = [];
      const current = now();
      for (const [key, value] of saved) {
        const expired = current - Number(value?.start) >= DAY_MS;
        if (key.startsWith(USER_PREFIX)) {
          if (expired) stale.push(key);
          else userCounts.set(key.slice(USER_PREFIX.length), value);
        } else if (key.startsWith(VISITOR_PREFIX)) {
          if (expired) stale.push(key);
          else visitorCounts.set(key.slice(VISITOR_PREFIX.length), value);
        } else {
          stale.push(key);
        }
      }
      for (let i = 0; i < stale.length; i += DELETE_BATCH) {
        await storage.delete(stale.slice(i, i + DELETE_BATCH));
      }
    })().catch((err) => {
      loading = null;
      throw err;
    });
    return loading;
  };

  const check = async ({ userId, visitor } = {}) => {
    await load();
    const uid = String(userId || 'unknown');
    const vid = String(visitor || 'unknown');
    const current = now();

    let u = userCounts.get(uid);
    if (!u || current - u.start >= DAY_MS) u = { start: current, count: 0, lastAt: 0 };

    if (cooldownMs && u.lastAt && current - u.lastAt < cooldownMs) {
      const retryAfterSeconds = Math.max(1, Math.ceil((cooldownMs - (current - u.lastAt)) / 1000));
      return { allowed: false, reason: 'cooldown', retryAfterSeconds };
    }
    if (perUserDay && u.count >= perUserDay) {
      const retryAfterSeconds = Math.max(1, Math.ceil((DAY_MS - (current - u.start)) / 1000));
      return { allowed: false, reason: 'user_daily', retryAfterSeconds };
    }

    let v = visitorCounts.get(vid);
    if (!v || current - v.start >= DAY_MS) v = { start: current, count: 0 };
    if (perVisitorDay && v.count >= perVisitorDay) {
      const retryAfterSeconds = Math.max(1, Math.ceil((DAY_MS - (current - v.start)) / 1000));
      return { allowed: false, reason: 'visitor_daily', retryAfterSeconds };
    }

    u.count += 1;
    u.lastAt = current;
    v.count += 1;
    userCounts.set(uid, u);
    visitorCounts.set(vid, v);
    await Promise.all([
      storage.put(`${USER_PREFIX}${uid}`, u),
      storage.put(`${VISITOR_PREFIX}${vid}`, v),
    ]);
    return { allowed: true, remainingUser: perUserDay ? Math.max(0, perUserDay - u.count) : null };
  };

  return { check };
}
