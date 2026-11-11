'use strict';
/* Stap 2: Zoho stuurt de gebruiker hierheen met een code. We wisselen die in voor tokens, zoeken uit wie het is
   en welk Zoho Projects-gebruikers-ID erbij hoort, en geven de browser een versleutelde sessie. */
const crypto = require('crypto');
const { config, seal, tokenRequest, expiresMs, page, esc, httpError } = require('./lib/common');

const cookieOf = (header, name) => {
  const m = String(header || '').split(/;\s*/).find(c => c.startsWith(name + '='));
  return m ? m.slice(name.length + 1) : '';
};
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

async function userInfo(cfg, accessToken) {
  const res = await fetch(cfg.accounts + '/oauth/user/info', { headers: { authorization: 'Zoho-oauthtoken ' + accessToken } });
  if (!res.ok) throw httpError(400, 'Zoho gaf geen profielgegevens terug (' + res.status + '). Controleer of de scope AaaServer.profile.READ is toegestaan.');
  return res.json();
}

/* Zoho Projects heeft geen "wie ben ik"-aanroep. Daarom zoeken we de gebruiker op in de leden van je projecten,
   op basis van het ZUID of e-mailadres van het Zoho-account. */
async function projectsUser(cfg, accessToken, info) {
  const h = { authorization: `${cfg.scheme} ${accessToken}`, accept: 'application/json' };
  const base = `${cfg.api}/api/%V/portal/${cfg.portalId}`;
  const pr = await fetch(base.replace('%V', 'v3') + '/projects?page=1&per_page=100', { headers: h });
  if (!pr.ok) throw httpError(403, 'Geen toegang tot het portal (' + pr.status + '). Controleer ZOHO_PORTAL_ID en je rechten in Zoho Projects.');
  const projects = ((await pr.json()).projects || []).map(p => p.id || p.id_string).filter(Boolean).slice(0, 10);
  const zuid = String(info.ZUID || ''), mail = String(info.Email || '').toLowerCase();
  for (let i = 0; i < projects.length; i += 5) {
    const found = await Promise.all(projects.slice(i, i + 5).map(async id => {
      try {
        const r = await fetch(base.replace('%V', 'v3.1') + `/projects/${id}/users`, { headers: h });
        if (!r.ok) return null;
        const users = (await r.json()).users || [];
        return users.find(u => (zuid && String(u.zuid || '') === zuid) || (mail && String(u.email || '').toLowerCase() === mail)) || null;
      } catch (e) { return null; }
    }));
    const hit = found.find(Boolean);
    if (hit) return { id: String(hit.zpuid || hit.id), name: hit.name || [hit.first_name, hit.last_name].filter(Boolean).join(' ') };
  }
  throw httpError(403, 'Je Zoho-account is niet gevonden als lid van een project in dit portal.');
}

function success(blob) {
  const script = `<script>(function(){
var session=${JSON.stringify(blob)},done=false;
function fb(){document.getElementById('msg').textContent='Bijna klaar.';document.getElementById('fallback').hidden=false;}
window.addEventListener('message',function(e){if(e.origin===location.origin&&e.data&&e.data.type==='agenda-ack'){done=true;document.getElementById('msg').textContent='Gelukt. Dit venster sluit automatisch.';setTimeout(function(){window.close()},600);}});
try{if(window.opener)window.opener.postMessage({type:'agenda-session',session:session},location.origin);}catch(e){}
setTimeout(function(){if(!done)fb();},1800);
document.getElementById('copy').onclick=function(){var t=document.getElementById('code');t.select();try{document.execCommand('copy');}catch(e){}};
})();</script>`;
  return page(200, 'Ingelogd', `<p id="msg">Je wordt teruggebracht naar de agenda.</p>
<div id="fallback" hidden><p>Dit venster kon de agenda niet bereiken. Kopieer de code hieronder en plak hem in de agenda, onder "Lukt het inloggen niet".</p>
<textarea id="code" readonly rows="6">${blob}</textarea><p><button id="copy">Kopieer code</button></p></div>`, script);
}

exports.handler = async (event) => {
  try {
    const cfg = config();
    const q = event.queryStringParameters || {};
    if (q.error) throw httpError(400, 'Zoho meldde: ' + q.error);
    const expected = cookieOf((event.headers || {}).cookie, 'agenda_state');
    if (!q.code || !q.state || !expected || !same(q.state, expected)) throw httpError(400, 'De inlogpoging is verlopen of ongeldig. Sluit dit venster en probeer opnieuw.');

    const t = await tokenRequest(cfg, {
      grant_type: 'authorization_code', client_id: cfg.clientId, client_secret: cfg.clientSecret,
      redirect_uri: cfg.siteUrl + '/api/auth-callback', code: q.code
    });
    if (!t.refresh_token) throw httpError(400, 'Zoho gaf geen refresh token. Controleer in de API-console of de client het type "Server-based Applications" heeft.');

    const info = await userInfo(cfg, t.access_token);
    const domain = String(info.Email || '').split('@').pop().toLowerCase();
    if (cfg.allowedDomains.length && !cfg.allowedDomains.includes(domain)) throw httpError(403, 'Dit Zoho-account hoort niet bij een toegestaan e-maildomein.');

    const me = await projectsUser(cfg, t.access_token, info);
    const blob = seal(cfg, {
      v: 1, iat: Date.now(), rt: t.refresh_token, at: t.access_token, exp: Date.now() + expiresMs(t),
      uid: me.id, zuid: String(info.ZUID || ''), name: me.name || info.Display_Name || '', email: info.Email || ''
    });
    return success(blob);
  } catch (e) {
    if ((e.status || 500) >= 500) console.error('[agenda] callback', e.message);
    return page(e.status || 500, 'Inloggen mislukt', `<p class="err">${esc(e.message)}</p><p>Sluit dit venster en probeer het opnieuw.</p>`);
  }
};
