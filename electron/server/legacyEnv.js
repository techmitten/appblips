// Settings were named AICODEZERO_* under the AI Code Zero name. An old name
// still works when its APPBLIPS_* counterpart isn't set, so existing .env
// files and Docker setups keep running. Mutates and returns `env`.
const LEGACY_PREFIX = 'AICODEZERO_';
const PREFIX = 'APPBLIPS_';

export function withLegacyEnv(env) {
  for (const name of Object.keys(env)) {
    if (!name.startsWith(LEGACY_PREFIX)) continue;
    const current = PREFIX + name.slice(LEGACY_PREFIX.length);
    if (env[current] === undefined) env[current] = env[name];
  }
  return env;
}
