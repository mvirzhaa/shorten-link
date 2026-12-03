import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { pool, migrate } from '../src/db.js';
import { app, sessionStore } from '../src/app.js';
import { createLink, newCode, CODE_RE } from '../src/links.js';

let server, base;
before(async () => {
  await migrate();
  server = app.listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
after(async () => { server.close(); sessionStore.close(); await pool.end(); });

async function login(who) {
  const r = await fetch(`${base}/auth/dev/${who}`, { redirect: 'manual' });
  const cookie = r.headers.get('set-cookie').split(';')[0];
  const get = (p) => fetch(base + p, { headers: { cookie }, redirect: 'manual' });
  const csrf = (await (await get('/')).text()).match(/name="_csrf" value="(\w+)"/)[1];
  const post = (p, body) => fetch(base + p, { method: 'POST', headers: { cookie }, body: new URLSearchParams({ _csrf: csrf, ...body }), redirect: 'manual' });
  return { get, post };
}

test('format kode', () => { for (let i = 0; i < 500; i++) assert.match(newCode(), CODE_RE); });

test('alur buat, QR, redirect, hak akses', async () => {
  const u = await login('dosen');
  const marker = `kata${Date.now()}`;
  assert.equal((await u.post('/links', { url: `https://example.com/${marker}?a=<x>`, months: '12' })).status, 303);
  const html = await (await u.get('/')).text();
  const code = html.match(/\/qr\/([A-Z0-9-]{11})\.png/)[1];
  const qr = await u.get(`/qr/${code}.png`);
  assert.equal(qr.headers.get('content-type'), 'image/png');
  const ad = await (await fetch(`${base}/${code}`)).text();
  assert.ok(ad.includes(marker) && ad.includes('data-seconds'));
  assert.ok((await (await u.get(`/links/list?q=${marker}`)).text()).includes(code));
  const other = await login('staf');
  assert.ok(!(await (await other.get(`/links/list?q=${marker}`)).text()).includes(code));
  assert.equal((await other.get('/admin')).status, 403);
  assert.equal((await u.post('/links', { url: 'javascript:alert(1)', months: '1' })).status, 400);
  assert.equal((await u.post('/links', { url: 'https://example.com', months: '99' })).status, 400);
  assert.equal((await u.post('/links', { _csrf: 'salah', url: 'https://example.com' })).status, 403);
});

test('kode expired ditimpa, record lama tersimpan', async () => {
  await login('dosen');
  const { rows: [user] } = await pool.query("SELECT id FROM users WHERE sub = 'dosen'");
  const code = newCode();
  const first = await createLink('https://example.com/lama', user.id, 1, () => code);
  let calls = 0;
  const skip = await createLink('https://example.com/x', user.id, 1, () => (calls++ ? newCode() : code));
  assert.notEqual(skip.code, code); // kode aktif tidak boleh ditimpa
  await pool.query("UPDATE links SET expires_at = now() - interval '1 day' WHERE id = $1", [first.id]);
  assert.equal((await fetch(`${base}/${code}`)).status, 410);
  await createLink('https://example.com/baru', user.id, 1, () => code);
  const { rows } = await pool.query('SELECT replaced_at FROM links WHERE code = $1 ORDER BY id', [code]);
  assert.equal(rows.length, 2);
  assert.ok(rows[0].replaced_at && !rows[1].replaced_at);
});
