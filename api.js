// One interface, two backends. Every call resolves to {items} / {ok} or {error: 'pin' | 'locked' | 'bad' | 'offline'}.
(function () {
  function remote(url, key) {
    const base = url.replace(/\/+$/, '') + '/rest/v1/rpc/';
    async function rpc(fn, body) {
      let res;
      try {
        res = await fetch(base + fn, {
          method: 'POST',
          headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
      } catch (e) { return { error: 'offline' }; }
      if (!res.ok) return { error: res.status >= 500 || res.status === 0 ? 'offline' : 'server' };
      try { return await res.json(); } catch (e) { return { error: 'server' }; }
    }
    return {
      demo: false,
      list: (pin) => rpc('stock_list', { pin }),
      count: (pin, id, qty, at) => rpc('stock_count', { pin, item_id: id, amount: qty, at }),
      save: (pin, item) => rpc('stock_save', { pin, item }),
      remove: (pin, id) => rpc('stock_delete', { pin, item_id: id }),
    };
  }

  // Demo: same rules as the Supabase functions, kept in this browser.
  function demo() {
    const KEY = 'ms-demo-db', PIN = '1234';
    let db = null;
    async function load() {
      if (db) return db;
      try { db = JSON.parse(localStorage.getItem(KEY)); } catch (e) { db = null; }
      if (!db) {
        let seed = [];
        try { seed = await (await fetch('seed.json', { cache: 'no-store' })).json(); } catch (e) { /* no starting list */ }
        db = seed.map((i) => Object.assign({ qty: null, counted_at: null, deleted: false }, i));
      }
      return db;
    }
    const keep = () => localStorage.setItem(KEY, JSON.stringify(db));
    const wrap = (fn) => async (pin, ...a) => {
      if (window.__offline) return { error: 'offline' };
      await load();
      if (pin !== PIN) return { error: 'pin' };
      const r = fn(...a);
      keep();
      return r;
    };
    return {
      demo: true,
      list: wrap(() => ({ items: db.filter((i) => !i.deleted).map(({ deleted, ...i }) => i) })),
      count: wrap((id, qty, at) => {
        if (qty == null || qty < 0) return { error: 'bad' };
        const i = db.find((x) => x.id === id && !x.deleted);
        if (i && (!i.counted_at || i.counted_at <= at)) Object.assign(i, { qty, counted_at: at });
        return { ok: true };
      }),
      save: wrap((item) => {
        if (!item.name || !item.name.trim()) return { error: 'bad' };
        const i = db.find((x) => x.id === item.id);
        const fields = { name: item.name.trim(), grp: item.grp, sec: item.sec || '', brand: item.brand || '', unit: item.unit,
          pack: item.pack || '', low: item.low === '' || item.low == null ? null : Number(item.low), note: item.note || '', deleted: false };
        if (i) Object.assign(i, fields);
        else db.push(Object.assign({ id: item.id, sort: db.reduce((m, x) => Math.max(m, x.sort || 0), 0) + 1,
          qty: item.qty === '' || item.qty == null ? null : Number(item.qty), counted_at: item.qty === '' || item.qty == null ? null : new Date().toISOString() }, fields));
        return { ok: true };
      }),
      remove: wrap((id) => { const i = db.find((x) => x.id === id); if (i) i.deleted = true; return { ok: true }; }),
    };
  }

  const c = window.STOCK_CONFIG || {};
  window.API = c.url && c.key ? remote(c.url, c.key) : demo();
})();
