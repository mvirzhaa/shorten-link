# Pemendek Link (Node.js + PostgreSQL)

Kode `XXX-XXX-XXX` (A-Z, 0-9), masa aktif 1/3/6/12 bulan, QR code, iklan sebelum redirect,
riwayat accordion dengan pencarian, halaman admin.

## Menjalankan di komputer sendiri
Perlu Node.js 18+ dan PostgreSQL 14+ (atau Docker).

    npm install
    docker compose up -d        # lewati bila PostgreSQL sudah ada
    cp .env.example .env        # lalu isi SESSION_SECRET
    npm start                   # tabel dibuat otomatis

Buka http://localhost:3000

QR berisi `BASE_URL` + kode. Agar bisa dipindai HP, BASE_URL harus alamat yang dapat diakses HP
(bukan localhost), misalnya http://192.168.1.10:3000.

## Production
- `NODE_ENV=production`, `AUTH_MODE=oidc`, `BASE_URL=https://domain-anda`
- Pasang di belakang reverse proxy HTTPS (Nginx) yang mengirim `X-Forwarded-Proto`, set `TRUST_PROXY=1`
- Ganti password database bawaan

## SSO ePortal
Memakai OpenID Connect (authorization code + PKCE). Daftarkan redirect URI
`BASE_URL/auth/callback`, lalu isi OIDC_ISSUER, OIDC_CLIENT_ID, OIDC_CLIENT_SECRET.
Isi ADMIN_SUBS dengan nilai `sub` admin (lihat kolom `sub` tabel `users` setelah login pertama).
Bila ePortal memakai SAML/CAS/API sendiri, `src/auth.js` perlu disesuaikan.

## Logo
Masuk sebagai admin, buka menu Admin, unggah logo UIKA.

## Tes
    npm test      # memakai database di DATABASE_URL; gunakan database khusus tes
