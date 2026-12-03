import crypto from 'node:crypto';
import express from 'express';
import { config, pathUrl } from './config.js';
import { pool } from './db.js';
import { layout, esc } from './views.js';

// Modul SSO. Bila ePortal tidak memakai OpenID Connect, cukup ganti file ini:
// panggil signIn(req, { sub, name, email }) setelah identitas pengguna terverifikasi.

export const auth = express.Router();

async function signIn(req, { sub, name, email }) {
  const { rows } = await pool.query(
    `INSERT INTO users (sub, name, email) VALUES ($1, $2, $3)
     ON CONFLICT (sub) DO UPDATE SET name = EXCLUDED.name, email = EXCLUDED.email RETURNING id, sub, name, email`,
    [sub, name, email || null]);
  await new Promise((ok, no) => req.session.regenerate((e) => (e ? no(e) : ok())));
  req.session.user = rows[0];
  req.session.csrf = crypto.randomBytes(24).toString('hex');
}

let discovery;
async function discover() {
  if (discovery) return discovery;
  const r = await fetch(`${config.oidc.issuer.replace(/\/+$/, '')}/.well-known/openid-configuration`);
  if (!r.ok) throw new Error(`Discovery SSO gagal: ${r.status}`);
  return (discovery = await r.json());
}
const redirectUri = () => `${config.baseUrl}/auth/callback`;

if (config.authMode === 'dev') {
  const demo = { dosen: 'Dosen Contoh', staf: 'Staf Contoh', admin: 'Admin Contoh' };
  auth.get('/login', (req, res) => res.send(layout(req, 'Masuk', `<section class="card"><h2>Login percobaan (bukan SSO)</h2>
    <div class="row">${Object.entries(demo).map(([k, v]) => `<a class="btn" href="${pathUrl(`/auth/dev/${k}`)}">${v}</a>`).join('')}</div></section>`)));
  auth.get('/auth/dev/:who', async (req, res) => {
    const { who } = req.params;
    if (!Object.hasOwn(demo, who)) return res.sendStatus(404);
    await signIn(req, { sub: who, name: demo[who] });
    res.redirect(pathUrl('/'));
  });
} else if (config.authMode === 'eportal') {
  auth.get('/login', (req, res) => res.send(layout(req, 'Masuk', `<section class="card">
    <h2>Masuk dengan E-Portal UIKA</h2>
    <p class="small">Silakan masuk melalui E-Portal UIKA untuk menggunakan layanan ini.</p>
    <div class="row"><a class="btn" href="${esc(config.sso.loginUrl)}">Buka E-Portal UIKA</a></div>
  </section>`)));

  async function handleEportalCallback(req, res) {
    const token = req.query.token;
    if (!token || typeof token !== 'string') return res.status(400).send('Token SSO tidak ditemukan.');
    const moduleId = typeof req.query.appModule_id === 'string' && req.query.appModule_id ? req.query.appModule_id : config.sso.moduleId;
    const url = new URL(`${config.sso.baseUrl}/api/sso/introspect`);
    if (moduleId) url.searchParams.set('appModule_id', moduleId);
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'X-SSO-Client-ID': config.sso.clientId,
        'X-SSO-Client-Secret': config.sso.clientSecret,
        Accept: 'application/json',
      },
    });
    const data = await r.json().catch(() => null);
    if (!r.ok || !data?.valid || !data?.user?.sso_id) return res.status(401).send('Login SSO gagal atau token tidak valid.');
    if (data.user.is_active === false) return res.status(403).send('Akun SSO tidak aktif.');
    if (moduleId && data.access && data.access.has_access === false) return res.status(403).send('Anda tidak memiliki akses ke modul ini.');
    await signIn(req, {
      sub: String(data.user.sso_id),
      name: data.user.name || data.user.email || String(data.user.sso_id),
      email: data.user.email,
    });
    res.redirect(pathUrl('/'));
  }

  auth.get('/sso/callback', handleEportalCallback);
  auth.get('/auth/callback', handleEportalCallback);
} else {
  auth.get('/login', async (req, res) => {
    const d = await discover();
    const state = crypto.randomBytes(24).toString('base64url');
    const verifier = crypto.randomBytes(48).toString('base64url');
    req.session.oidc = { state, verifier };
    const u = new URL(d.authorization_endpoint);
    u.search = new URLSearchParams({
      response_type: 'code', client_id: config.oidc.clientId, redirect_uri: redirectUri(),
      scope: 'openid profile email', state, code_challenge_method: 'S256',
      code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'),
    }).toString();
    res.redirect(u.href);
  });
  auth.get('/auth/callback', async (req, res) => {
    const saved = req.session.oidc;
    delete req.session.oidc;
    const { code, state } = req.query;
    if (!saved || typeof code !== 'string' || state !== saved.state) return res.status(400).send('Sesi login tidak valid. Silakan ulangi.');
    const d = await discover();
    const tr = await fetch(d.token_endpoint, {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code', code, redirect_uri: redirectUri(), code_verifier: saved.verifier,
        client_id: config.oidc.clientId, client_secret: config.oidc.clientSecret,
      }),
    });
    if (!tr.ok) return res.status(401).send('Login SSO gagal.');
    const token = await tr.json();
    const ur = await fetch(d.userinfo_endpoint, { headers: { Authorization: `Bearer ${token.access_token}` } });
    if (!ur.ok) return res.status(401).send('Data pengguna SSO tidak dapat dibaca.');
    const p = await ur.json();
    if (!p.sub) return res.status(401).send('Data pengguna SSO tidak lengkap.');
    await signIn(req, { sub: String(p.sub), name: p.name || p.preferred_username || String(p.sub), email: p.email });
    res.redirect(pathUrl('/'));
  });
}

export const isAdmin = (user) => !!user && (
  config.adminSubs.includes(user.sub)
  || (!!user.email && config.adminSubs.includes(user.email))
  || (config.authMode === 'dev' && user.sub === 'admin')
);
export const requireUser = (req, res, next) => (req.session.user ? next() : res.redirect(pathUrl('/login')));
export const requireAdmin = (req, res, next) => (isAdmin(req.session.user) ? next() : res.status(403).send('Khusus admin.'));

export function checkCsrf(req, res, next) {
  const sent = Buffer.from(String(req.body?._csrf || ''));
  const real = Buffer.from(req.session.csrf || '');
  if (real.length && sent.length === real.length && crypto.timingSafeEqual(sent, real)) return next();
  res.status(403).send('Sesi formulir kedaluwarsa. Muat ulang halaman.');
}
