'use strict';
/* Trekt het refresh token bij Zoho in, zodat een gestolen of oude sessie niets meer oplevert. */
const { config, unseal, json } = require('./lib/common');

exports.handler = async (event) => {
  try {
    const cfg = config();
    const blob = String(((event.headers || {}).authorization || '')).replace(/^Bearer\s+/i, '').trim();
    if (blob) {
      const sess = unseal(cfg, blob);
      if (sess && sess.rt) await fetch(cfg.accounts + '/oauth/v2/token/revoke?token=' + encodeURIComponent(sess.rt), { method: 'POST' }).catch(() => {});
    }
  } catch (e) { /* uitloggen mag nooit een fout geven */ }
  return json(200, { ok: true });
};
