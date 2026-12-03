import fs from 'node:fs/promises';
import pg from 'pg';
import { config } from './config.js';

export const pool = new pg.Pool({ connectionString: config.databaseUrl });

export async function migrate() {
  await pool.query(await fs.readFile(new URL('./schema.sql', import.meta.url), 'utf8'));
}
