'use strict';
/* Stap 1 van het inloggen: stuurt de gebruiker (in een pop-up) naar de toestemmingspagina van Zoho. */
const crypto = require('crypto');
const { SCOPES, config, page, esc } = require('./lib/common');

exports.handler = async () => {
  try {
    const cfg = config();
    const state = crypto.randomBytes(16).toString('hex');
    const q = new URLSearchParams({
      response_type: 'code',
      client_id: cfg.clientId,
      scope: SCOPES.join(','),
      redirect_uri: cfg.siteUrl + '/api/auth-callback',
      access_type: 'offline',
      prompt: 'consent',
      state
    });
    return {
      statusCode: 302,
      headers: {
        location: cfg.accounts + '/oauth/v2/auth?' + q.toString(),
        'set-cookie': `agenda_state=${state}; Max-Age=600; Path=/api; HttpOnly; Secure; SameSite=Lax`,
        'cache-control': 'no-store'
      },
      body: ''
    };
  } catch (e) {
    return page(e.status || 500, 'Inloggen is niet mogelijk', `<p class="err">${esc(e.message)}</p>`);
  }
};
