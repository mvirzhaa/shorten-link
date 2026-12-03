import { config, pathUrl } from './config.js';
import { shortUrl, MONTHS } from './links.js';
import { isAdmin } from './auth.js';

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const date = (d) => new Date(d).toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Jakarta' });
export const csrfField = (req) => `<input type="hidden" name="_csrf" value="${esc(req.session.csrf)}">`;
export const monthSelect = () => `<select name="months" aria-label="Masa aktif">${MONTHS.map((m) =>
  `<option value="${m}">${m === 12 ? '1 tahun' : `${m} bulan`}${m === 1 ? ' (default)' : ''}</option>`).join('')}</select>`;

export function layout(req, title, body) {
  const user = req.session?.user;
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · Pemendek Link</title><link rel="stylesheet" href="${pathUrl('/assets/style.css')}"></head><body>
<header><div class="wrap"><b>Pemendek Link</b>${user ? `<nav><a href="${pathUrl('/')}">Buat Link</a>${isAdmin(user) ? `<a href="${pathUrl('/admin')}">Admin</a>` : ''}
<form method="post" action="${pathUrl('/logout')}">${csrfField(req)}<button>Keluar (${esc(user.name)})</button></form></nav>` : ''}</div></header>
<main class="wrap">${body}</main><script src="${pathUrl('/assets/app.js')}" defer></script></body></html>`;
}

const actions = (l) => `<div class="row"><button type="button" data-copy="${esc(shortUrl(l.code))}">Salin</button>
<a class="btn alt" href="${pathUrl(`/${l.code}`)}" target="_blank" rel="noopener">Buka</a>
<a class="btn alt" href="${pathUrl(`/qr/${l.code}.png`)}" download="qr-${l.code}.png">Unduh QR</a></div>`;
const qr = (code) => `<img class="qr" loading="lazy" src="${pathUrl(`/qr/${code}.png`)}" alt="QR code ${code}" width="200" height="200">`;

export function resultCard(l) {
  return `<section class="card center"><h2>Link pendek Anda</h2><div class="code">${esc(shortUrl(l.code))}</div>
${qr(l.code)}<div class="small">Berlaku sampai ${date(l.expires_at)}</div>${actions(l)}</section>`;
}

export function linkList(req, { links, more }, { admin, page }) {
  if (!links.length) return '<p class="small">Tidak ada link.</p>';
  return links.map((l) => {
    const current = !l.replaced_at;
    const live = current && l.live;
    return `<details class="item"><summary><span class="code">${l.code}</span> <span class="tag ${live ? '' : 'x'}">${live ? 'Aktif' : current ? 'Expired' : 'Kode ditimpa'}</span></summary>
<div class="small">${esc(l.url)}</div>
<div class="small">${admin ? `${esc(l.owner)} · ` : ''}Dibuat ${date(l.created_at)} · Berakhir ${date(l.expires_at)} · ${l.clicks} klik</div>
${live ? qr(l.code) + actions(l) : ''}
${admin && current && !live ? `<form method="post" action="${pathUrl('/admin/reuse')}" class="reuse">${csrfField(req)}<input type="hidden" name="code" value="${l.code}">
<input type="url" name="url" required placeholder="Link baru untuk kode ini">${monthSelect()}<button>Timpa kode</button></form>` : ''}</details>`;
  }).join('') + `<div class="row">${page > 1 ? `<button type="button" class="alt" data-page="${page - 1}">‹ Sebelumnya</button>` : ''}
${more ? `<button type="button" class="alt" data-page="${page + 1}">Berikutnya ›</button>` : ''}</div>`;
}

export const searchBox = (src, html) => `<input type="search" data-search="${src}" aria-label="Cari link" placeholder="Cari kata kunci di link panjang"><div id="list">${html}</div>`;

export function adPage(s, { url, preview }) {
  return `<!DOCTYPE html><html lang="id"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><title>Mengalihkan…</title><link rel="stylesheet" href="${pathUrl('/assets/style.css')}">
${preview ? '' : `<noscript><meta http-equiv="refresh" content="${s.duration};url=${esc(url)}"></noscript>`}</head>
<body><main class="ad" data-seconds="${s.duration}" data-url="${preview ? '' : esc(url)}">
${s.has_logo ? `<img class="logo" src="${pathUrl('/logo')}" alt="Logo">` : '<div class="logo empty">LOGO UIKA BOGOR</div>'}
<b>${esc(s.ad_text)}</b><div id="count">${s.duration}</div><div class="small" id="msg">Mohon tunggu…</div></main>
<script src="/assets/ad.js" defer></script></body></html>`;
}
