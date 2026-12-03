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

/* Zoho Projects heeft geen "wie ben ik"-aanroep. We zoeken het Projects-gebruikers-ID van het ingelogde Zoho-account
   daarom in drie stappen op, en stoppen bij de eerste treffer:
   1. in de leden van alle projecten (tot 60), op ZUID of e-mailadres, in welk veld dat ook staat;
   2. in de eigenaren en makers van taken die je kunt zien;
   3. op een unieke naam, als alles hierboven niets oplevert. */
async function resolveIdentity(cfg, accessToken, info) {
  const headers = { authorization: `${cfg.scheme} ${accessToken}`, accept: 'application/json' };
  const url = (v, p) => `${cfg.api}/api/${v}/portal/${cfg.portalId}${p}`;
  const zuid = String(info.ZUID || '').trim().toLowerCase();
  const mail = String(info.Email || '').trim().toLowerCase();
  const full = [info.First_Name, info.Last_Name].filter(Boolean).join(' ').trim().toLowerCase();
  const stats = { projects: 0, users: 0, tasks: 0, statuses: {}, fields: new Set() };
  const note = res => { stats.statuses[res.status] = (stats.statuses[res.status] || 0) + 1; };

  // Zoekt het ZUID of e-mailadres in de waarden van een object (en een niveau dieper), ongeacht de veldnaam
  const hit = (o, depth = 0) => {
    for (const v of Object.values(o || {})) {
      if (v && typeof v === 'object') { if (depth < 1 && hit(v, depth + 1)) return true; continue; }
      const t = String(v).trim().toLowerCase();
      if (t && ((zuid && t === zuid) || (mail && t === mail))) return true;
    }
    return false;
  };
  const idOf = o => String(o.zpuid || o.id || (o.user && (o.user.zpuid || o.user.id)) || '');
  const nameOf = o => String(o.name || [o.first_name, o.last_name].filter(Boolean).join(' ') || '');

  const pr = await fetch(url('v3', '/projects?page=1&per_page=100'), { headers });
  note(pr);
  if (!pr.ok) throw httpError(403, `Geen toegang tot het portal (${pr.status}). Controleer ZOHO_PORTAL_ID en je rechten in Zoho Projects.`);
  const projects = ((await pr.json()).projects || []).map(p => String(p.id || p.id_string || '')).filter(Boolean).slice(0, 60);
  stats.projects = projects.length;

  const usersOf = async id => {
    const out = [];
    for (let page = 1; page <= 3; page++) {
      const r = await fetch(url('v3.1', `/projects/${id}/users${page > 1 ? '?page=' + page : ''}`), { headers });
      note(r);
      if (!r.ok) break;
      const body = await r.json();
      out.push(...(body.users || []));
      if (!(body.page_info && body.page_info.has_next_page)) break;
    }
    return out;
  };

  const seen = [];
  for (let i = 0; i < projects.length; i += 6) {
    const lists = await Promise.all(projects.slice(i, i + 6).map(id => usersOf(id).catch(() => [])));
    for (const list of lists) for (const u of list) {
      stats.users++; seen.push(u); Object.keys(u).forEach(k => stats.fields.add(k));
      if (idOf(u) && hit(u)) return { id: idOf(u), name: nameOf(u) };
    }
  }

  for (let page = 1; page <= 2; page++) {
    let r; try { r = await fetch(url('v3', `/tasks?page=${page}&per_page=100`), { headers }); } catch (e) { break; }
    note(r);
    if (!r.ok) break;
    const body = await r.json(); const tasks = body.tasks || [];
    stats.tasks += tasks.length;
    for (const t of tasks) for (const c of [t.created_by, ...(((t.owners_and_work || {}).owners) || [])]) {
      if (c && typeof c === 'object' && idOf(c) && hit(c)) return { id: idOf(c), name: nameOf(c) };
    }
    if (!(body.page_info && body.page_info.has_next_page)) break;
  }

  if (full) {
    const same = seen.filter(u => nameOf(u).trim().toLowerCase() === full && idOf(u));
    const ids = [...new Set(same.map(idOf))];
    if (ids.length === 1) return { id: ids[0], name: nameOf(same[0]) };
  }

  const statuses = Object.entries(stats.statuses).map(([c, n]) => `${c} (${n}x)`).join(', ') || 'geen';
  const fields = [...stats.fields].slice(0, 16).join(', ') || 'geen';
  throw httpError(403, `Je Zoho-account (${info.Email || 'onbekend e-mailadres'}, ZUID ${info.ZUID || 'onbekend'}) is niet gevonden in dit portal. `
    + `Gecontroleerd: ${stats.projects} projecten, ${stats.users} gebruikers, ${stats.tasks} taken. Velden van een gebruiker: ${fields}. Antwoorden van Zoho: ${statuses}. `
    + `Controleer of je bent ingelogd met hetzelfde Zoho-account als in Zoho Projects.`);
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

    const me = await resolveIdentity(cfg, t.access_token, info);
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

exports._test = { resolveIdentity };
