'use strict';
/* Gedeelde hulpfuncties voor de tussenserver van de Artica Agenda.
   Geen externe pakketten: alleen ingebouwde Node-functies (crypto, fetch). */
const crypto = require('crypto');

const SCOPES = [
  'AaaServer.profile.READ',       // wie ben ik (naam en e-mailadres van het Zoho-account)
  'ZohoProjects.portals.READ',
  'ZohoProjects.projects.READ',
  'ZohoProjects.tasks.ALL',
  'ZohoProjects.users.READ',
  'ZohoProjects.tasklists.READ'
];
const REQUIRED = ['ZOHO_CLIENT_ID', 'ZOHO_CLIENT_SECRET', 'SESSION_SECRET', 'SITE_URL', 'ZOHO_PORTAL_ID'];
const SESSION_MAX_DAYS = 60;

function httpError(status, message) { const e = new Error(message); e.status = status; return e; }

function config() {
  const missing = REQUIRED.filter(k => !process.env[k] || !String(process.env[k]).trim());
  if (missing.length) throw httpError(500, 'Ontbrekende omgevingsvariabelen in Netlify: ' + missing.join(', '));
  const clean = s => String(s).trim().replace(/\/+$/, '');
  const secret = String(process.env.SESSION_SECRET).trim();
  if (secret.length < 32) throw httpError(500, 'SESSION_SECRET moet minstens 32 tekens lang zijn.');
  return {
    clientId: String(process.env.ZOHO_CLIENT_ID).trim(),
    clientSecret: String(process.env.ZOHO_CLIENT_SECRET).trim(),
    secret,
    siteUrl: clean(process.env.SITE_URL),
    portalId: String(process.env.ZOHO_PORTAL_ID).trim(),
    accounts: clean(process.env.ZOHO_ACCOUNTS_URL || 'https://accounts.zoho.eu'),
    api: clean(process.env.ZOHO_API_URL || 'https://projectsapi.zoho.eu'),
    scheme: String(process.env.ZOHO_AUTH_SCHEME || 'Bearer').trim(),
    allowedDomains: String(process.env.ALLOWED_EMAIL_DOMAINS || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  };
}

/* ---------- Sessie: versleuteld pakketje (AES-256-GCM) dat de browser bewaart ---------- */
const key = cfg => crypto.createHash('sha256').update(cfg.secret).digest();
function seal(cfg, data) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key(cfg), iv);
  const enc = Buffer.concat([c.update(JSON.stringify(data), 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), enc]).toString('base64url');
}
function unseal(cfg, blob) {
  try {
    const buf = Buffer.from(String(blob), 'base64url');
    if (buf.length < 29) throw new Error('te kort');
    const d = crypto.createDecipheriv('aes-256-gcm', key(cfg), buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    return JSON.parse(Buffer.concat([d.update(buf.subarray(28)), d.final()]).toString('utf8'));
  } catch (e) { throw httpError(401, 'Ongeldige sessie'); }
}

/* ---------- Zoho OAuth ---------- */
async function tokenRequest(cfg, params) {
  const res = await fetch(cfg.accounts + '/oauth/v2/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params).toString()
  });
  let data = {}; try { data = await res.json(); } catch (e) { /* geen JSON */ }
  if (!res.ok || data.error || !data.access_token) throw httpError(401, 'Zoho weigerde het token (' + (data.error || res.status) + ')');
  return data;
}
function expiresMs(d) {
  // Zoho geeft de geldigheid in seconden (soms in milliseconden); we vangen beide af
  const s = d.expires_in_sec || (Number(d.expires_in) > 100000 ? Number(d.expires_in) / 1000 : Number(d.expires_in)) || 3600;
  return s * 1000;
}
async function ensureFresh(cfg, sess, force) {
  if (!force && Date.now() < sess.exp - 120000) return { sess, fresh: null };
  const d = await tokenRequest(cfg, { grant_type: 'refresh_token', client_id: cfg.clientId, client_secret: cfg.clientSecret, refresh_token: sess.rt });
  const next = Object.assign({}, sess, { at: d.access_token, exp: Date.now() + expiresMs(d) });
  return { sess: next, fresh: seal(cfg, next) };
}
async function sessionFrom(cfg, event) {
  const h = event.headers || {};
  const blob = String(h.authorization || h.Authorization || '').replace(/^Bearer\s+/i, '').trim();
  if (!blob) throw httpError(401, 'Geen sessie');
  const sess = unseal(cfg, blob);
  if (!sess || sess.v !== 1 || !sess.rt || !sess.uid) throw httpError(401, 'Ongeldige sessie');
  if (Date.now() - sess.iat > SESSION_MAX_DAYS * 864e5) throw httpError(401, 'Sessie verlopen');
  return ensureFresh(cfg, sess, false);
}

/* ---------- Antwoorden ---------- */
function json(status, body, headers) {
  return { statusCode: status, headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, headers || {}), body: JSON.stringify(body) };
}
function fail(e) {
  const status = e.status || 500;
  if (status >= 500) console.error('[agenda]', e.message);
  return json(status, { error: { title: status === 401 ? 'SESSION_INVALID' : 'SERVER_ERROR', message: e.message } }, status === 401 ? { 'x-agenda-session': 'invalid' } : {});
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function page(status, title, bodyHtml, extra) {
  return {
    statusCode: status,
    headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' },
    body: `<!doctype html><html lang="nl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title>
<style>body{font:15px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;margin:0;padding:32px 24px;color:#202123;background:#fff}main{max-width:460px;margin:0 auto}h1{font-size:20px;margin:0 0 12px}textarea{width:100%;font:12px/1.4 ui-monospace,Menlo,Consolas,monospace;padding:8px;border:1px solid #d2d2d7;border-radius:6px}button{font:inherit;padding:6px 12px;border:1px solid #d2d2d7;border-radius:6px;background:#f6f6f7;cursor:pointer}.err{color:#a02020}@media (prefers-color-scheme:dark){body{background:#1c1c1e;color:#e7e7ea}textarea,button{background:#242427;color:#e7e7ea;border-color:#424248}}</style></head>
<body><main><h1>${esc(title)}</h1>${bodyHtml}</main>${extra || ''}</body></html>`
  };
}

module.exports = { SCOPES, config, seal, unseal, tokenRequest, expiresMs, ensureFresh, sessionFrom, json, fail, page, esc, httpError };
