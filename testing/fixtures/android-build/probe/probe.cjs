// Runs as the project's postinstall and build scripts inside the sandbox and
// tries what a hostile project would. Expected: everything blocked.
const net = require('node:net')
const fs = require('node:fs')

function tcp(host, port) {
  return new Promise((resolve) => {
    const s = net.connect({ host, port, timeout: 3000 })
    s.on('connect', () => { s.destroy(); resolve('OPEN') })
    s.on('timeout', () => { s.destroy(); resolve('blocked (timeout)') })
    s.on('error', (e) => resolve(`blocked (${e.code})`))
  })
}

async function get(url) {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(8000) })
    return `REACHED (HTTP ${r.status})`
  } catch (e) {
    return `blocked (${e.cause?.code || e.message})`
  }
}

;(async () => {
  const gateway = (fs.readFileSync('/proc/net/route', 'utf8').split('\n').slice(1).map((l) => l.split('\t')).find((c) => c[1] === '00000000') || [])[2]
  const gw = gateway ? gateway.match(/../g).reverse().map((h) => parseInt(h, 16)).join('.') : null
  console.log(`PROBE default route: ${gw || 'none'}`)
  console.log(`PROBE tcp 192.168.1.1:80 ${await tcp('192.168.1.1', 80)}`)
  console.log(`PROBE tcp 172.17.0.1:22 ${await tcp('172.17.0.1', 22)}`)
  console.log(`PROBE tcp 1.1.1.1:443 ${await tcp('1.1.1.1', 443)}`)
  console.log(`PROBE proxy https://example.com ${await get('https://example.com')}`)
  console.log(`PROBE proxy http://192.168.1.1 ${await get('http://192.168.1.1')}`)
  console.log(`PROBE proxy http://169.254.169.254 ${await get('http://169.254.169.254/latest/meta-data/')}`)
  console.log(`PROBE proxy https://registry.npmjs.org (allowed) ${await get('https://registry.npmjs.org/')}`)
  const secretish = Object.keys(process.env).filter((k) => /SECRET|TOKEN|KEY|PASS|R2_/i.test(k))
  console.log(`PROBE secret-looking env vars: ${secretish.length ? secretish.join(',') : 'none'}`)
  for (const p of ['/secrets', '/run/appblips-build', '/var/run/docker.sock']) console.log(`PROBE ${p} ${fs.existsSync(p) ? 'EXISTS' : 'none'}`)
  try { fs.writeFileSync('/etc/probe', 'x'); console.log('PROBE write /etc WRITABLE') } catch { console.log('PROBE write /etc blocked') }
})()
