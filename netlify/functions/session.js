'use strict';
/* Controleert de sessie van de browser, vernieuwt het toegangstoken zo nodig en geeft terug wie er is ingelogd. */
const { config, sessionFrom, json, fail } = require('./lib/common');

exports.handler = async (event) => {
  try {
    const cfg = config();
    const { sess, fresh } = await sessionFrom(cfg, event);
    return json(200,
      { user: { id: sess.uid, name: sess.name, email: sess.email }, portalId: cfg.portalId, apiRoot: cfg.api + '/api' },
      fresh ? { 'x-session': fresh } : {});
  } catch (e) { return fail(e); }
};
