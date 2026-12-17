/* Store: the whole app state as ONE JSON object, kept in IndexedDB 'ho-pos' (object store 'kv', key 'state').
   Snapshots (backups) live in the 'snapshots' object store. Every write goes through Store.tx (all-or-nothing). */
(function () {
  'use strict';
  const DB_NAME = 'ho-pos', SCHEMA = 1;
  const APP = 'prestige-ho';   // marks HO data, so a branch backup can never be loaded here by mistake
  const TABLES = ['vendors', 'customers', 'purchase_orders', 'inventory', 'sales_orders', 'reservations',
    'payments', 'share_log', 'branch_orders', 'dispatch_notes'];
  // Share texts ({vehicle} is filled in). The HO PC has no settings table; documents use its fixed wording.
  const DEFAULT_SETTINGS = {
    wa_message: 'Thank you for buying your {vehicle} from Prestige Bikes. Your invoice and agreement are attached.',
    wa_reservation_message: 'Thank you for reserving your {vehicle} at Prestige Bikes. Your advance receipt is attached.',
  };
  const PHONE_SETTINGS = { pin_hash: '', gh_owner: '', gh_repo: '', gh_branch: 'main', link_repo: 'prestige-link' };

  const pad = n => String(n).padStart(2, '0');
  /** Local time as 'YYYY-MM-DDTHH:MM:SS' (never UTC). */
  function now(d = new Date()) {
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}` +
      `T${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
  }
  const randomId = () => (globalThis.crypto && crypto.randomUUID) ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

  function freshState() {
    const st = {
      meta: { app: APP, schema: SCHEMA, rev: 0, synced_rev: 0, remote_rev: 0, device_id: randomId(), updated_at: now(),
              last_auto_backup: null, next_id: {} },
      settings: { ...DEFAULT_SETTINGS, ...PHONE_SETTINGS },
    };
    for (const t of TABLES) st[t] = [];
    st.link = {};
    return st;
  }

  /** Fill keys a newer app version expects (settings defaults, next_id); never removes data. */
  function normalize(st) {
    st.settings = { ...DEFAULT_SETTINGS, ...PHONE_SETTINGS, ...(st.settings || {}) };
    st.meta.next_id = st.meta.next_id || {};
    for (const t of TABLES) if (!Array.isArray(st[t])) st[t] = [];
    if (!st.link || typeof st.link !== 'object') st.link = {};   // last copy of the peer's link file (HO <-> branch)
    return st;
  }

  function validate(obj) {
    if (!obj || typeof obj !== 'object' || !obj.meta || typeof obj.meta !== 'object')
      throw new Error('This file is not a Prestige Bikes Head Office backup.');
    if (obj.meta.app !== APP) throw new Error('This file is not a Prestige Bikes Head Office backup.');
    if (obj.meta.schema !== SCHEMA)
      throw new Error(`Unsupported backup version (schema ${obj.meta.schema}); this app reads schema ${SCHEMA}.`);
    const bad = TABLES.filter(t => obj[t] !== undefined && !Array.isArray(obj[t]));   // missing = added later, filled by normalize
    if (bad.length) throw new Error(`The backup is damaged: missing or invalid table(s) ${bad.join(', ')}.`);
    if (!obj.settings || typeof obj.settings !== 'object') throw new Error('The backup is damaged: settings missing.');
  }

  // ---- persistence backends: IndexedDB in the browser, a Map for Node tests
  function memoryBackend() {
    const kv = new Map(), snaps = new Map();
    let seq = 0;
    const copy = v => (v === undefined ? undefined : structuredClone(v));
    return {
      get: async k => copy(kv.get(k)),
      put: async (k, v) => { kv.set(k, copy(v)); },
      snapAdd: async rec => { const id = ++seq; snaps.set(id, copy({ ...rec, id })); return id; },
      snapAll: async () => [...snaps.values()].map(copy),
      snapGet: async id => copy(snaps.get(id)),
      snapDel: async id => { snaps.delete(id); },
    };
  }

  function idbBackend() {
    let dbp = null;
    const open = () => dbp || (dbp = new Promise((resolve, reject) => {
      const r = indexedDB.open(DB_NAME, 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('kv');
        r.result.createObjectStore('snapshots', { keyPath: 'id', autoIncrement: true });
      };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => { dbp = null; reject(r.error); };
    }));
    const run = (store, mode, fn) => open().then(db => new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      const req = fn(t.objectStore(store));
      t.oncomplete = () => resolve(req.result);
      t.onerror = t.onabort = () => reject(t.error || req.error);
    }));
    return {
      get: k => run('kv', 'readonly', s => s.get(k)),
      put: (k, v) => run('kv', 'readwrite', s => s.put(v, k)),
      snapAdd: rec => run('snapshots', 'readwrite', s => s.add(rec)),
      snapAll: () => run('snapshots', 'readonly', s => s.getAll()),
      snapGet: id => run('snapshots', 'readonly', s => s.get(id)),
      snapDel: id => run('snapshots', 'readwrite', s => s.delete(id)),
    };
  }

  let backend = typeof indexedDB !== 'undefined' ? idbBackend() : memoryBackend();
  let state = null;

  const Store = {
    TABLES, DEFAULT_SETTINGS, SCHEMA, APP, now,

    /** The live state. Read-only for everyone except Server and Store (write via tx). */
    get state() { return state; },

    /** Node tests: keep everything in memory (no IndexedDB). Call before load(). */
    useMemory() { backend = memoryBackend(); state = null; },

    async load() {
      try { await globalThis.navigator?.storage?.persist?.(); } catch (e) { /* best effort */ }
      const saved = await backend.get('state');
      if (saved) state = normalize(saved);
      else { state = freshState(); await backend.put('state', state); }
      return state;
    },

    /** Run fn(draft) on a deep copy. Throws -> nothing changes. Returns normally -> draft becomes the state,
        meta.rev++, updated_at set, persisted. fn must be synchronous so no other tx can interleave. */
    async tx(fn) {
      if (!state) throw new Error('Store is not loaded.');
      const draft = structuredClone(state);
      const out = fn(draft);
      if (out && typeof out.then === 'function') throw new Error('Store.tx: the callback must be synchronous.');
      draft.meta.rev = (draft.meta.rev || 0) + 1;
      draft.meta.updated_at = now();
      const prev = state;
      state = draft;
      try {
        await backend.put('state', draft);
      } catch (e) {
        if (state === draft) state = prev;      // not saved -> not applied
        throw e;
      }
      return out;
    },

    /** Next id for a table (never reuses one, also safe after an import with higher ids). */
    nextId(draft, table) {
      const rows = draft[table] || [];
      const n = Math.max(draft.meta.next_id[table] || 1, rows.reduce((m, r) => Math.max(m, r.id || 0), 0) + 1);
      draft.meta.next_id[table] = n + 1;
      return n;
    },

    exportData() { return structuredClone(state); },

    async importData(obj, { keepDevice = true } = {}) {
      validate(obj);
      const st = normalize(structuredClone(obj));
      if (keepDevice && state) st.meta.device_id = state.meta.device_id;
      await backend.put('state', st);
      state = st;
      return state;
    },

    snapshots: {
      async add(stateObj, tag) {
        const snap = structuredClone(stateObj);
        return backend.snapAdd({ tag: tag || '', rev: snap.meta ? snap.meta.rev : 0, created_at: now(),
                                 size: JSON.stringify(snap).length, state: snap });
      },
      async list() {
        const all = await backend.snapAll();
        return all.map(({ id, tag, rev, created_at, size }) => ({ id, tag, rev, created_at, size }))
          .sort((a, b) => b.id - a.id);
      },
      async get(id) {
        const rec = await backend.snapGet(id);
        return rec ? rec.state : null;
      },
      async prune(keep = 14) {
        const old = (await this.list()).slice(keep);
        for (const s of old) await backend.snapDel(s.id);
        return old.length;
      },
    },
  };

  globalThis.Store = Store;
})();
