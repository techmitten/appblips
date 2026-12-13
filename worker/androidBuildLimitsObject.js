// The one Durable Object that enforces the Android studio's per-user daily
// build cap, per-visitor daily cap and short cooldown across Worker instances.
import { DurableObject } from 'cloudflare:workers';
import {
  createAndroidBuildLimitsStore,
  DEFAULT_ANDROID_BUILDS_PER_USER_DAY,
  DEFAULT_ANDROID_BUILDS_PER_VISITOR_DAY,
  DEFAULT_ANDROID_BUILD_COOLDOWN_MS,
} from './androidBuildLimitsStore.js';

export class AndroidBuildLimits extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.store = createAndroidBuildLimitsStore(ctx.storage, {
      perUserDay: Number(env?.ANDROID_BUILDS_PER_USER_DAY) || DEFAULT_ANDROID_BUILDS_PER_USER_DAY,
      perVisitorDay: Number(env?.ANDROID_BUILDS_PER_VISITOR_DAY) || DEFAULT_ANDROID_BUILDS_PER_VISITOR_DAY,
      cooldownMs: DEFAULT_ANDROID_BUILD_COOLDOWN_MS,
    });
  }

  check(userId, visitor) {
    return this.store.check({ userId: String(userId || ''), visitor: String(visitor || '') });
  }
}
