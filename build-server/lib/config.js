// Build-server settings, all from the environment (see .env.example).

export function loadConfig(env = process.env) {
  const num = (name, fallback) => {
    const v = env[name]
    if (v == null || v === '') return fallback
    const n = Number(v)
    if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number.`)
    return n
  }
  const secret = env.BUILD_API_SECRET || ''
  if (secret.length < 32) throw new Error('BUILD_API_SECRET must be set to at least 32 characters (setup.sh makes one).')
  const storage = env.STORAGE || 'r2'
  if (!['r2', 'local'].includes(storage)) throw new Error('STORAGE must be r2 or local.')
  const dataDir = env.DATA_DIR || '/srv/appblips-build'
  const config = {
    secret,
    host: env.HOST || '0.0.0.0',
    port: num('PORT', 8787),
    dataDir,
    secretsDir: env.SECRETS_DIR || '/run/appblips-build',
    image: env.BUILDER_IMAGE || 'appblips-android-builder:latest',
    sandboxNetwork: env.SANDBOX_NETWORK || 'appblips-build-sandbox',
    proxyUrl: env.EGRESS_PROXY ?? 'http://egress-proxy:3128',
    maxQueue: num('MAX_QUEUE', 20),
    maxBodyBytes: num('MAX_BODY_MB', 60) * 1024 * 1024,
    cpus: String(num('BUILD_CPUS', 4)),
    memory: env.BUILD_MEMORY || '6g',
    diskLimitBytes: num('JOB_DISK_LIMIT_MB', 8192) * 1024 * 1024,
    webTimeoutMs: num('WEB_TIMEOUT_MIN', 10) * 60000,
    androidTimeoutMs: num('ANDROID_TIMEOUT_MIN', 15) * 60000,
    storage,
    localArtifactsDir: env.LOCAL_ARTIFACTS_DIR || `${dataDir}/artifacts`,
    r2: {
      accountId: env.R2_ACCOUNT_ID || '',
      accessKeyId: env.R2_ACCESS_KEY_ID || '',
      secretAccessKey: env.R2_SECRET_ACCESS_KEY || '',
      bucket: env.R2_BUCKET || 'appblips-android-builds',
      endpoint: env.R2_ENDPOINT || '',
    },
  }
  if (storage === 'r2') {
    for (const k of ['accountId', 'accessKeyId', 'secretAccessKey']) {
      if (!config.r2[k] && !(k === 'accountId' && config.r2.endpoint)) throw new Error(`R2 storage needs R2_${k.replace(/[A-Z]/g, (c) => `_${c}`).toUpperCase()}.`)
    }
  }
  return config
}
