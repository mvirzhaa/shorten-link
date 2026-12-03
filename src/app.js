import { fileURLToPath } from 'node:url';
import express from 'express';
import session from 'express-session';
import pgSession from 'connect-pg-simple';
import multer from 'multer';
import QRCode from 'qrcode';
import rateLimit from 'express-rate-limit';
import { config, pathUrl } from './config.js';
import { pool } from './db.js';
import { auth, isAdmin, requireUser, requireAdmin, checkCsrf } from './auth.js';
import { CODE_RE, MONTHS, validUrl, createLink, reuseCode, searchLinks, shortUrl } from './links.js';
import { layout, resultCard, linkList, searchBox, monthSelect, csrfField, adPage, esc } from './views.js';

export const app = express();
export const sessionStore = new (pgSession(session))({ pool, createTableIfMissing: true });
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});
app.use('/assets', express.static(fileURLToPath(new URL('../public', import.meta.url))));

const settings = async () => (await pool.query(
  'SELECT ad_text, duration, enabled, logo IS NOT NULL AS has_logo FROM settings WHERE id = 1')).rows[0];

// --- Rute publik (tanpa sesi) ---
app.get('/logo', async (req, res) => {
  const { rows: [s] } = await pool.query('SELECT logo, logo_mime FROM settings WHERE id = 1');
  if (!s.logo) return res.sendStatus(404);
  res.set('Cache-Control', 'no-cache').type(s.logo_mime).send(s.logo);
});

app.get('/qr/:file', async (req, res) => {
  const code = req.params.file.replace(/\.png$/, '').toUpperCase();
  if (!CODE_RE.test(code)) return res.sendStatus(404);
  const { rowCount } = await pool.query(
    'SELECT 1 FROM links WHERE code = $1 AND replaced_at IS NULL AND expires_at > now()', [code]);
  if (!rowCount) return res.sendStatus(404);
  res.type('png').send(await QRCode.toBuffer(shortUrl(code), { width: 600, margin: 4, errorCorrectionLevel: 'M' }));
});

app.get('/:code', async (req, res, next) => {
  const code = req.params.code.toUpperCase();
  if (!CODE_RE.test(code)) return next();
  const { rows: [link] } = await pool.query(
    `UPDATE links SET clicks = clicks + 1
      WHERE code = $1 AND replaced_at IS NULL AND expires_at > now() RETURNING url`, [code]);
  res.set('Cache-Control', 'no-store');
  if (!link) return res.status(410).send('<!DOCTYPE html><meta name="viewport" content="width=device-width"><p>Link tidak ditemukan atau sudah expired.</p>');
  const s = await settings();
  if (!s.enabled) return res.redirect(302, link.url);
  res.send(adPage(s, { url: link.url }));
});

// --- Rute dengan sesi ---
const cookiePath = config.basePath || '/';
app.use(session({
  store: sessionStore, secret: config.sessionSecret, resave: false, saveUninitialized: false, name: 'sid',
  cookie: { httpOnly: true, sameSite: 'lax', secure: config.production, path: cookiePath, maxAge: 8 * 3600 * 1000 },
}));
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
app.use(auth);

app.post('/logout', checkCsrf, (req, res) => req.session.destroy(() => res.clearCookie('sid', { path: cookiePath }).redirect(pathUrl('/login'))));

const pageNo = (v) => Math.min(10000, Math.max(1, parseInt(v, 10) || 1));
async function list(req, admin) {
  const page = pageNo(req.query.page);
  const data = await searchLinks({ userId: admin ? null : req.session.user.id, q: req.query.q || '', page });
  return linkList(req, data, { admin, page });
}

async function home(req, res, { error = '', created = null, url = '' } = {}) {
  res.status(error ? 400 : 200).send(layout(req, 'Buat Link', `
<form class="card" method="post" action="${pathUrl('/links')}">${csrfField(req)}
<label for="url">Link tujuan</label><input id="url" name="url" type="url" required maxlength="4096" value="${esc(url)}" placeholder="https://contoh.com/halaman-yang-panjang">
<label>Masa aktif</label>${monthSelect()}<div class="err">${esc(error)}</div><button class="full">Generate</button></form>
${created ? resultCard(created) : ''}
<section class="card"><h2>Link saya</h2>${searchBox(pathUrl('/links/list'), await list(req, false))}</section>`));
}

app.get('/', requireUser, async (req, res) => {
  let created = null;
  const id = req.session.createdId;
  if (id) {
    delete req.session.createdId;
    ({ rows: [created] } = await pool.query('SELECT * FROM links WHERE id = $1 AND user_id = $2', [id, req.session.user.id]));
  }
  await home(req, res, { created });
});
app.get('/links/list', requireUser, async (req, res) => res.send(await list(req, false)));

const limiter = rateLimit({ windowMs: 60_000, limit: 20, keyGenerator: (req) => `u${req.session.user.id}`,
  message: 'Terlalu banyak permintaan. Coba lagi sebentar.' });

app.post('/links', requireUser, checkCsrf, limiter, async (req, res) => {
  const url = validUrl(req.body.url);
  const months = Number(req.body.months || 1);
  if (!url || !MONTHS.includes(months)) return home(req, res, { error: 'Link atau masa aktif tidak valid.', url: req.body.url });
  req.session.createdId = (await createLink(url, req.session.user.id, months)).id;
  res.redirect(303, pathUrl('/'));
});

// --- Admin ---
const admin = express.Router();
admin.use(requireUser, requireAdmin);
admin.get('/', async (req, res) => {
  const s = await settings();
  res.send(layout(req, 'Admin', `
<form class="card" method="post" action="${pathUrl('/admin/settings')}" enctype="multipart/form-data">${csrfField(req)}<h2>Pengaturan iklan</h2>
${s.has_logo ? `<img class="qr" src="${pathUrl('/logo')}" alt="Logo saat ini">` : ''}
<label for="logo">Logo (PNG/JPG, maks. 1 MB)</label><input id="logo" type="file" name="logo" accept="image/png,image/jpeg">
<label for="text">Teks iklan</label><input id="text" name="ad_text" maxlength="80" value="${esc(s.ad_text)}">
<label for="dur">Durasi (detik)</label><input id="dur" name="duration" type="number" min="1" max="30" required value="${s.duration}">
<label class="check"><input type="checkbox" name="enabled" ${s.enabled ? 'checked' : ''}> Tampilkan iklan</label>
<div class="row"><button>Simpan</button><a class="btn alt" href="${pathUrl('/admin/preview')}" target="_blank">Pratinjau</a></div></form>
<section class="card"><h2>Semua link</h2>${searchBox(pathUrl('/admin/list'), await list(req, true))}</section>`));
});
admin.get('/list', async (req, res) => res.send(await list(req, true)));
admin.get('/preview', async (req, res) => res.send(adPage(await settings(), { preview: true })));

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 1024 * 1024, files: 1 } });
const imageType = (b) => (b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ? 'image/png'
  : b.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')) ? 'image/jpeg' : null);

admin.post('/settings', upload.single('logo'), checkCsrf, async (req, res) => {
  const duration = Number(req.body.duration);
  const mime = req.file ? imageType(req.file.buffer) : null;
  if (!Number.isInteger(duration) || duration < 1 || duration > 30 || (req.file && !mime)) {
    return res.status(400).send('Durasi harus 1-30 detik dan logo harus PNG/JPG.');
  }
  await pool.query(
    `UPDATE settings SET ad_text = $1, duration = $2, enabled = $3,
       logo = COALESCE($4, logo), logo_mime = COALESCE($5, logo_mime) WHERE id = 1`,
    [String(req.body.ad_text || '').slice(0, 80), duration, req.body.enabled === 'on', req.file?.buffer ?? null, mime]);
  res.redirect(303, pathUrl('/admin'));
});

admin.post('/reuse', checkCsrf, async (req, res) => {
  const url = validUrl(req.body.url);
  const months = Number(req.body.months);
  const { code } = req.body;
  if (!url || !MONTHS.includes(months) || !CODE_RE.test(code)) return res.status(400).send('Data tidak valid.');
  // Hanya kode yang sudah pernah ada
  const { rowCount } = await pool.query('SELECT 1 FROM links WHERE code = $1', [code]);
  if (!rowCount || !(await reuseCode(code, url, req.session.user.id, months))) return res.status(409).send('Kode masih aktif atau tidak ditemukan.');
  res.redirect(303, pathUrl('/admin'));
});
app.use('/admin', admin);

app.use((err, req, res, next) => {
  if (err instanceof multer.MulterError) return res.status(400).send('Upload gagal: file maksimal 1 MB.');
  console.error(err);
  res.status(500).send('Terjadi kesalahan pada server.');
});
