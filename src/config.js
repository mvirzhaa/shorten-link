import 'dotenv/config';

const env = process.env;
const need = (k) => { if (!env[k]) throw new Error(`Variabel ${k} wajib diisi (lihat .env.example)`); return env[k]; };

const baseUrl = need('BASE_URL').replace(/\/+$/, '');

export const config = {
  port: Number(env.PORT || 3000),
  baseUrl,
  basePath: new URL(baseUrl).pathname.replace(/\/+$/, ''),
  databaseUrl: need('DATABASE_URL'),
  sessionSecret: need('SESSION_SECRET'),
  production: env.NODE_ENV === 'production',
  authMode: env.AUTH_MODE || 'eportal',
  adminSubs: (env.ADMIN_SUBS || '').split(',').map((s) => s.trim()).filter(Boolean),
  trustProxy: Number(env.TRUST_PROXY || 0),
  oidc: { issuer: env.OIDC_ISSUER, clientId: env.OIDC_CLIENT_ID, clientSecret: env.OIDC_CLIENT_SECRET },
  sso: {
    baseUrl: (env.SSO_BASE_URL || env.OIDC_ISSUER || '').replace(/\/+$/, ''),
    loginUrl: (env.SSO_LOGIN_URL || env.SSO_BASE_URL || env.OIDC_ISSUER || '').replace(/\/+$/, ''),
    clientId: env.SSO_CLIENT_ID || env.OIDC_CLIENT_ID || '',
    clientSecret: env.SSO_CLIENT_SECRET || env.OIDC_CLIENT_SECRET || '',
    moduleId: env.SSO_APP_MODULE_ID || '',
  },
};

export const pathUrl = (p = '/') => `${config.basePath}${p}`;

if (!['eportal', 'oidc', 'dev'].includes(config.authMode)) throw new Error('AUTH_MODE harus eportal, oidc, atau dev');
if (config.authMode === 'dev' && config.production) throw new Error('AUTH_MODE=dev dilarang di production');
if (config.authMode === 'oidc') ['OIDC_ISSUER', 'OIDC_CLIENT_ID', 'OIDC_CLIENT_SECRET'].forEach(need);
if (config.authMode === 'eportal') {
  if (!config.sso.baseUrl) throw new Error('Variabel SSO_BASE_URL wajib diisi');
  if (!config.sso.clientId) throw new Error('Variabel SSO_CLIENT_ID wajib diisi');
  if (!config.sso.clientSecret) throw new Error('Variabel SSO_CLIENT_SECRET wajib diisi');
}
if (config.sessionSecret.length < 32) throw new Error('SESSION_SECRET minimal 32 karakter');
