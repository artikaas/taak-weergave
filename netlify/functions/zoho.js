'use strict';
/* Doorgeefluik naar de Zoho Projects-API. Alleen voor ingelogde gebruikers, alleen voor het ingestelde portal,
   alleen een vaste lijst met paden en methoden. De browser stuurt hier JSON naartoe; wij voegen het token toe. */
const { config, ensureFresh, sessionFrom, fail, httpError } = require('./lib/common');

const PATH_OK = /^\/(tasks|projects|users|all-tasklists)(\/[A-Za-z0-9_-]+)*$/;
const METHODS = ['GET', 'POST', 'PATCH', 'DELETE'];

exports.handler = async (event) => {
  try {
    if (event.httpMethod !== 'POST') throw httpError(405, 'Gebruik POST');
    const cfg = config();
    let { sess, fresh } = await sessionFrom(cfg, event);

    let req;
    try { req = JSON.parse(event.body || '{}'); } catch (e) { throw httpError(400, 'Ongeldige aanvraag'); }
    const method = String(req.method || 'GET').toUpperCase();
    if (!METHODS.includes(method)) throw httpError(400, 'Methode niet toegestaan');
    const version = req.version === 'v3.1' ? 'v3.1' : 'v3';
    const path = String(req.path || '');
    if (!PATH_OK.test(path)) throw httpError(400, 'Pad niet toegestaan');

    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(req.params || {})) if (v != null && typeof v !== 'object') qs.set(k, String(v));
    const url = `${cfg.api}/api/${version}/portal/${cfg.portalId}${path}${qs.toString() ? '?' + qs.toString() : ''}`;
    const send = token => fetch(url, {
      method,
      headers: { authorization: `${cfg.scheme} ${token}`, 'content-type': 'application/json', accept: 'application/json' },
      body: method === 'GET' || method === 'DELETE' ? undefined : JSON.stringify(req.body || {})
    });

    let res = await send(sess.at);
    if (res.status === 401 && !fresh) {          // toegangstoken kan eerder zijn ingetrokken: één keer vernieuwen en opnieuw proberen
      const r = await ensureFresh(cfg, sess, true); sess = r.sess; fresh = r.fresh;
      res = await send(sess.at);
    }
    if (res.status >= 500) console.error('[agenda] zoho', method, path, res.status);
    return {
      statusCode: res.status,
      headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, fresh ? { 'x-session': fresh } : {}),
      body: await res.text()
    };
  } catch (e) { return fail(e); }
};
