import crypto from 'node:crypto';
import { pool } from './db.js';
import { config } from './config.js';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
export const CODE_RE = /^[A-Z0-9]{3}-[A-Z0-9]{3}-[A-Z0-9]{3}$/;
export const MONTHS = [1, 3, 6, 12];

export const newCode = () =>
  Array.from({ length: 9 }, () => ALPHABET[crypto.randomInt(36)]).join('').match(/.{3}/g).join('-');

export const shortUrl = (code) => `${config.baseUrl}/${code}`;

export function validUrl(value) {
  if (typeof value !== 'string' || value.length > 4096) return null;
  try {
    const u = new URL(value.trim());
    if (!['http:', 'https:'].includes(u.protocol) || !u.hostname.includes('.') && u.hostname !== 'localhost') return null;
    if (u.username || u.password) return null;
    const base = new URL(config.baseUrl);
    if (u.host === base.host && (!config.basePath || u.pathname === config.basePath || u.pathname.startsWith(`${config.basePath}/`))) return null; // cegah redirect berputar
    return u.href;
  } catch { return null; }
}

/** Simpan link. Bila kode sudah expired, record lama ditandai "ditimpa" (tidak dihapus). */
async function tryInsert(code, url, userId, months) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      'UPDATE links SET replaced_at = now() WHERE code = $1 AND replaced_at IS NULL AND expires_at <= now()', [code]);
    const { rows } = await client.query(
      `INSERT INTO links (code, url, user_id, expires_at)
       VALUES ($1, $2, $3, now() + make_interval(months => $4))
       ON CONFLICT (code) WHERE replaced_at IS NULL DO NOTHING RETURNING *`,
      [code, url, userId, months]);
    await client.query(rows[0] ? 'COMMIT' : 'ROLLBACK');
    return rows[0] || null;
  } catch (e) {
    await client.query('ROLLBACK');
    throw e;
  } finally { client.release(); }
}

export async function createLink(url, userId, months, generate = newCode) {
  for (let i = 0; i < 10; i++) {
    const link = await tryInsert(generate(), url, userId, months);
    if (link) return link;
  }
  throw new Error('Gagal membuat kode unik');
}

/** Admin: timpa kode tertentu yang sudah expired. */
export const reuseCode = (code, url, userId, months) => tryInsert(code, url, userId, months);

export async function searchLinks({ userId, q = '', page = 1 }) {
  const size = 20;
  const like = `%${String(q).slice(0, 200).replace(/[\\%_]/g, '\\$&')}%`;
  const { rows } = await pool.query(
    `SELECT l.*, u.name AS owner, l.expires_at > now() AS live
       FROM links l JOIN users u ON u.id = l.user_id
      WHERE ($1::int IS NULL OR l.user_id = $1)
        AND (l.url ILIKE $2 OR l.code ILIKE $2 OR ($1::int IS NULL AND u.name ILIKE $2))
      ORDER BY l.created_at DESC, l.id DESC LIMIT $3 OFFSET $4`,
    [userId ?? null, like, size + 1, (page - 1) * size]);
  return { links: rows.slice(0, size), more: rows.length > size };
}
