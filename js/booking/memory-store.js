// A Booking Hub store kept in memory (optionally saved somewhere, e.g. this browser's localStorage).
// Same interface as the server's D1 store in cloudflare/worker.js — see the top of engine.js.
const TABLES = ['bk_services', 'bk_sessions', 'bk_bookings', 'bk_customers', 'bk_passes'];
const clone = (x) => (x == null ? x : JSON.parse(JSON.stringify(x)));
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36));

function matches(row, where) {
  return Object.entries(where || {}).every(([k, v]) => {
    const r = row[k];
    if (v && typeof v === 'object') return (v.gte === undefined || (r != null && r >= v.gte)) && (v.lte === undefined || (r != null && r <= v.lte));
    if (typeof v === 'boolean') return !!r === v;
    return r === v;
  });
}

export function createMemoryStore({ load, save, clock = () => Date.now() } = {}) {
  const fresh = () => ({ settings: null, no: 1000, ...Object.fromEntries(TABLES.map((t) => [t, []])) });
  let db = { ...fresh(), ...(load?.() || {}) };
  const persist = () => save?.(db);
  const now = () => new Date(clock()).toISOString();
  const table = (t) => { if (!TABLES.includes(t)) throw new Error('Unknown table: ' + t); return db[t]; };
  return {
    async getSettings() { return clone(db.settings); },
    async createSettings(s) { if (!db.settings) { db.settings = clone(s); persist(); } },
    async saveSettings(s) { db.settings = clone(s); persist(); },
    async rows(t, where = {}) { return table(t).filter((r) => matches(r, where)).map(clone); },
    async get(t, id) { return clone(table(t).find((r) => r.id === id) || null); },
    async insert(t, row) {
      const at = now();
      const r = { ...clone(row), id: uid(), created_at: at, updated_at: at };
      table(t).push(r); persist();
      return clone(r);
    },
    async update(t, id, patch) {
      const r = table(t).find((x) => x.id === id);
      if (!r) throw new Error('That item no longer exists.');
      Object.assign(r, clone(patch), { updated_at: now() }); persist();
      return clone(r);
    },
    async remove(t, ids) { db[t] = table(t).filter((r) => !ids.includes(r.id)); persist(); },
    async nextNo() { db.no = (Number(db.no) || 1000) + 1; persist(); return db.no; },
    reset(data, { keep = true } = {}) { db = { ...fresh(), ...(data || {}) }; if (keep) persist(); },
    dump: () => clone(db),
  };
}
