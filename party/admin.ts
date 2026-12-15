import page from './admin.html'
import type { Stats } from './stats'
import type { Lobby } from './index'

// The owner's private dashboard, at /admin on this Worker (never in the game's public files).
//
// The password is a Worker secret (`npx wrangler secret put ADMIN_TOKEN`; locally, ADMIN_TOKEN=...
// in .dev.vars, which git ignores). A right password sets a cookie for 7 days: an expiry time signed
// with the password (HMAC), so changing the password logs everyone out. HttpOnly, Secure,
// SameSite=Strict. At most 5 wrong passwords a minute. Every /admin/data call checks the cookie.

export type AdminEnv = {
  ADMIN_TOKEN?: string
  Stats: DurableObjectNamespace<Stats>
  Lobby: DurableObjectNamespace<Lobby>
}

const COOKIE = 'enxa_admin'
const WEEK_S = 7 * 86_400
// 0 = everything since the first day
const SPANS = new Set([0, 1, 7, 30, 90])
const enc = new TextEncoder()

const headers = (type: string, extra: Record<string, string> = {}) => ({
  'Content-Type': type,
  'Cache-Control': 'no-store',
  'X-Robots-Tag': 'noindex, nofollow',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  ...extra,
})

async function hmac(secret: string, text: string) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(text))))).replace(/[+/=]/g, (c) => ({ '+': '-', '/': '_', '=': '' })[c]!)
}
/** Same length or not, compares in constant time (hashes first) */
async function same(a: string, b: string) {
  const [ha, hb] = (await Promise.all([a, b].map((s) => crypto.subtle.digest('SHA-256', enc.encode(s))))).map((d) => new Uint8Array(d))
  let diff = 0
  for (let i = 0; i < ha.length; i++) diff |= ha[i] ^ hb[i]
  return diff === 0
}

async function loggedIn(req: Request, secret: string) {
  const m = new RegExp(`(?:^|;\\s*)${COOKIE}=(\\d+)\\.([\\w-]+)`).exec(req.headers.get('Cookie') ?? '')
  if (!m || Number(m[1]) * 1000 < Date.now()) return false
  return same(m[2], await hmac(secret, `admin.${m[1]}`))
}

const escape = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`)
function loginPage(message = '', status = 200) {
  const body = `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>ENXA · Tableau de bord</title><style>
body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0d1117;color:#e6edf3;font:16px system-ui,sans-serif}
form{background:#161b22;border:1px solid #30363d;border-radius:14px;padding:28px;width:min(320px,86vw);display:grid;gap:14px}
h1{margin:0;font-size:20px}input,button{font:inherit;padding:12px;border-radius:9px;border:1px solid #30363d}
input{background:#0d1117;color:inherit}button{background:#e3a72f;color:#111;font-weight:700;border:0;cursor:pointer}
p{margin:0;color:#ff7b72;font-size:14px}</style></head><body>
<form method="post" action="/admin/login"><h1>ENXA GAME · Tableau de bord</h1>
<input type="password" name="password" placeholder="Mot de passe" autocomplete="current-password" required autofocus>
${message ? `<p>${escape(message)}</p>` : ''}<button>Entrer</button></form></body></html>`
  return new Response(body, { status, headers: headers('text/html; charset=utf-8', { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'" }) })
}

function dashboard() {
  const nonce = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))))
  return new Response(page.replaceAll('{{NONCE}}', nonce), {
    headers: headers('text/html; charset=utf-8', {
      'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; connect-src 'self' https://nassimouali.github.io; img-src 'self' data:; form-action 'self'; frame-ancestors 'none'; base-uri 'none'`,
    }),
  })
}

/** Everything under /admin */
export async function admin(req: Request, env: AdminEnv): Promise<Response> {
  const url = new URL(req.url)
  const secret = env.ADMIN_TOKEN
  if (!secret) return new Response('Le mot de passe du tableau de bord n’est pas encore configuré (wrangler secret put ADMIN_TOKEN).', { status: 503, headers: headers('text/plain; charset=utf-8') })
  const stats = env.Stats.get(env.Stats.idFromName('main'))

  if (url.pathname === '/admin/login' && req.method === 'POST') {
    if (await stats.loginBlocked()) return loginPage('Trop d’essais. Réessaie dans une minute.', 429)
    const form = await req.formData().catch(() => null)
    const given = form?.get('password')
    if (typeof given !== 'string' || !(await same(given, secret))) {
      await stats.loginFailed()
      return loginPage('Mauvais mot de passe.', 401)
    }
    const exp = Math.floor(Date.now() / 1000) + WEEK_S
    const cookie = `${COOKIE}=${exp}.${await hmac(secret, `admin.${exp}`)}; Path=/admin; Max-Age=${WEEK_S}; HttpOnly; Secure; SameSite=Strict`
    return new Response(null, { status: 303, headers: { Location: '/admin', 'Set-Cookie': cookie, 'Cache-Control': 'no-store' } })
  }
  if (url.pathname === '/admin/logout' && req.method === 'POST') {
    return new Response(null, { status: 303, headers: { Location: '/admin', 'Set-Cookie': `${COOKIE}=; Path=/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict` } })
  }

  const ok = await loggedIn(req, secret)
  if (url.pathname === '/admin' || url.pathname === '/admin/') return ok ? dashboard() : loginPage()
  if (url.pathname === '/admin/data' && req.method === 'GET') {
    if (!ok) return new Response('{"error":"login"}', { status: 401, headers: headers('application/json') })
    const days = Number(url.searchParams.get('days'))
    const span = url.searchParams.has('days') && SPANS.has(days) ? days : 1
    const [live, report, rooms] = await Promise.all([stats.live(), stats.report(span), env.Lobby.get(env.Lobby.idFromName('main')).all()])
    return new Response(JSON.stringify({ now: Date.now(), live, rooms, report }), { headers: headers('application/json') })
  }
  return new Response('Not found', { status: 404, headers: headers('text/plain') })
}
