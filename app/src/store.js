/* Server store: loads collections inside a write transaction, lets the shared domain code work on them
   exactly as it does in the browser, then writes back only the records that changed (with versions + audit). */
'use strict';
const D = require('../shared/hawwa-domain.js');

function strip(r) { if (!r || typeof r !== 'object') return r; const o = Object.assign({}, r); delete o._v; return o; }

class TxStore {
  constructor(client, user, ip) { this.c = client; this.user = user || {}; this.ip = ip || null; this.cache = {}; this.snap = {}; this.ver = {}; this.dirty = new Set(); this.events = []; this.changes = {}; }
  async preload(collections) {
    const need = collections.filter((k) => !(k in this.cache));
    if (!need.length) return;
    const r = await this.c.query('SELECT collection, id, data, version FROM records WHERE collection = ANY($1) ORDER BY seq', [need]);
    need.forEach((k) => { this.cache[k] = []; this.snap[k] = new Map(); this.ver[k] = new Map(); });
    for (const row of r.rows) { this.cache[row.collection].push(row.data); this.snap[row.collection].set(row.id, JSON.stringify(row.data)); this.ver[row.collection].set(row.id, row.version); }
  }
  get(k) { if (!(k in this.cache)) throw new Error('collection not loaded: ' + k); return this.cache[k]; }
  save(k, list, evt) { this.cache[k] = list.map(strip); this.dirty.add(k); if (evt) this.events.push(evt); }
  key(k, r) { return D.keyOf(k, r); }
  version(k, id) { return (this.ver[k] && this.ver[k].get(id)) || 0; }
  async flush(action) {
    const who = this.user.name || this.user.email || 'system';
    for (const k of this.dirty) {
      const cur = new Map(); this.cache[k].forEach((r) => { if (r && r.id != null) cur.set(D.keyOf(k, r), r); });
      const ups = [], dels = [];
      for (const [id, r] of cur) { const s = JSON.stringify(r); if (this.snap[k].get(id) !== s) ups.push({ id, data: r, before: this.snap[k].get(id) }); }
      for (const id of this.snap[k].keys()) if (!cur.has(id)) dels.push(id);
      if (!ups.length && !dels.length) continue;
      const out = { upserts: [], deletes: dels };
      for (let i = 0; i < ups.length; i += 500) {
        const chunk = ups.slice(i, i + 500);
        const res = await this.c.query(
          `INSERT INTO records (collection, id, data, updated_by)
             SELECT $1, x.id, x.data, $2 FROM jsonb_to_recordset($3::jsonb) AS x(id text, data jsonb)
           ON CONFLICT (collection, id) DO UPDATE SET data = EXCLUDED.data, version = records.version + 1, updated_at = now(), updated_by = EXCLUDED.updated_by
           RETURNING id, version`, [k, who, JSON.stringify(chunk.map((u) => ({ id: u.id, data: u.data })))]);
        const vmap = new Map(res.rows.map((r) => [r.id, r.version]));
        chunk.forEach((u) => { const v = vmap.get(u.id); this.ver[k].set(u.id, v); this.snap[k].set(u.id, JSON.stringify(u.data)); out.upserts.push(Object.assign({}, u.data, { _v: v })); });
      }
      if (dels.length) { await this.c.query('DELETE FROM records WHERE collection=$1 AND id = ANY($2)', [k, dels]); dels.forEach((id) => { this.snap[k].delete(id); this.ver[k].delete(id); }); }
      this.changes[k] = out;
      /* audit: one row per changed record (a summary row for very large batches) */
      if (action !== 'seed') {
        if (ups.length + dels.length > 200) await this.c.query('INSERT INTO audit_log (user_id,user_name,action,collection,record_id,after,ip) VALUES ($1,$2,$3,$4,$5,$6,$7)', [this.user.id || null, who, action, k, '*', JSON.stringify({ upserts: ups.length, deletes: dels.length }), this.ip]);
        else {
          const rows = ups.map((u) => [this.user.id || null, who, action, k, u.id, u.before || null, JSON.stringify(u.data), this.ip]).concat(dels.map((id) => [this.user.id || null, who, action, k, id, null, null, this.ip]));
          for (const r of rows) await this.c.query('INSERT INTO audit_log (user_id,user_name,action,collection,record_id,before,after,ip) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)', r);
        }
      }
    }
    this.dirty.clear();
    return this.changes;
  }
}
/* read-only load for page bootstraps */
async function loadAll(db, collections) {
  const r = await db.query('SELECT collection, data, version FROM records WHERE collection = ANY($1) ORDER BY seq', [collections]);
  const out = {}; collections.forEach((k) => { out[k] = []; });
  for (const row of r.rows) out[row.collection].push(Object.assign({}, row.data, { _v: row.version }));
  return out;
}
module.exports = { TxStore, loadAll, strip };
