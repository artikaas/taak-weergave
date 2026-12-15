'use strict';
/* Bewaart per ingelogde gebruiker de eigen weergave: de gesleepte volgorde per dag en de filterkeuzes
   (taken van, projectmanagers, projecten, voltooide taken tonen). Zo blijft de weergave staan na verversen,
   op een andere computer en in elke browser. Opslag: Netlify Blobs, één klein JSON-bestand per Zoho-gebruiker.
   Je kunt alleen je eigen weergave lezen en schrijven: de sleutel komt uit de sessie, niet uit de aanvraag. */
const { config, sessionFrom, json, fail, httpError } = require('./lib/common');

const MAX_BYTES = 90000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const ID = /^[A-Za-z0-9_-]{1,40}$/;
const PERSON = /^(\*|-|[A-Za-z0-9_-]{1,40})$/;

const ids = (v, max) => (Array.isArray(v) ? v : []).map(String).filter(x => ID.test(x)).slice(0, max);

/* Alleen bekende velden in bekende vormen; de rest laten we weg. */
function clean(doc) {
  const d = doc && typeof doc === 'object' ? doc : {};
  const order = {};
  const src = d.order && typeof d.order === 'object' ? d.order : {};
  for (const k of Object.keys(src).filter(k => DATE.test(k)).sort().slice(-150)) order[k] = ids(src[k], 200);
  const v = d.view && typeof d.view === 'object' ? d.view : {};
  const view = {
    person: PERSON.test(String(v.person || '')) ? String(v.person || '') : '',
    personName: String(v.personName || '').replace(/[<>]/g, '').slice(0, 80),
    pm: ids(v.pm, 60),
    projects: ids(v.projects, 150),
    showDone: v.showDone !== false
  };
  return { v: 1, order, view };
}

function defaultStore(event) {
  const blobs = require('@netlify/blobs');
  if (typeof blobs.connectLambda === 'function') blobs.connectLambda(event);   // nodig voor dit functietype
  return blobs.getStore({ name: 'agenda-prefs', consistency: 'strong' });
}

function make(storeFor) {
  return async (event) => {
    try {
      const cfg = config();
      const { sess, fresh } = await sessionFrom(cfg, event);
      const uid = String(sess.uid || '');
      if (!ID.test(uid)) throw httpError(401, 'Ongeldige sessie');
      const key = 'u-' + uid;
      const headers = fresh ? { 'x-session': fresh } : {};
      const method = event.httpMethod;

      if (method === 'GET') {
        const store = storeFor(event);
        const prefs = await store.get(key, { type: 'json' });
        return json(200, { prefs: prefs || null }, headers);
      }
      if (method === 'PUT') {
        if (String(event.body || '').length > MAX_BYTES * 2) throw httpError(413, 'Te groot');
        let body; try { body = JSON.parse(event.body || '{}'); } catch (e) { throw httpError(400, 'Ongeldige aanvraag'); }
        const doc = clean(body);
        doc.updated = Date.now();
        if (JSON.stringify(doc).length > MAX_BYTES) throw httpError(413, 'Te groot');
        await storeFor(event).setJSON(key, doc);
        return json(200, { ok: true, updated: doc.updated }, headers);
      }
      throw httpError(405, 'Gebruik GET of PUT');
    } catch (e) { return fail(e); }
  };
}

exports.handler = make(defaultStore);
exports._make = make;      // voor tests
exports._clean = clean;
