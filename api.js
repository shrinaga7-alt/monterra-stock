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
      count: (pin, id, qty, at, by) => rpc('stock_count', { pin, item_id: id, amount: qty, at, by: by || '' }),
      order: (pin, orders, by) => rpc('stock_order', { pin, orders, by: by || '' }),
      unorder: (pin, id) => rpc('stock_unorder', { pin, item_id: id }),
      mark: (pin, id, mark) => rpc('stock_mark', { pin, item_id: id, mark: mark || '' }),
      receive: (pin, id, qty, by, useBy) => rpc('stock_receive', { pin, item_id: id, amount: qty, by: by || '', use_by: useBy || null }),
      save: (pin, item) => rpc('stock_save', { pin, item }),
      remove: (pin, id) => rpc('stock_delete', { pin, item_id: id }),
    };
  }

  // Demo: same rules as the Supabase functions, kept in this browser.
  function demo() {
    const KEY = 'ms-demo-db', MOVES = 'ms-demo-moves', PIN = '1234';
    let db = null, moves = [];
    async function load() {
      if (db) return db;
      try { db = JSON.parse(localStorage.getItem(KEY)); moves = JSON.parse(localStorage.getItem(MOVES)) || []; } catch (e) { db = null; }
      if (!db) {
        let seed = [];
        try { seed = await (await fetch('seed.json', { cache: 'no-store' })).json(); } catch (e) { /* no starting list */ }
        db = seed.map((i) => Object.assign({ qty: null, counted_at: null, deleted: false }, i));
      }
      return db;
    }
    const keep = () => { localStorage.setItem(KEY, JSON.stringify(db)); localStorage.setItem(MOVES, JSON.stringify(moves)); };
    const log = (id, at, kind, qty) => moves.push([id, at, kind, qty]);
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
      list: wrap(() => {
        const since = new Date(Date.now() - 42 * 86400000).toISOString();
        return { items: db.filter((i) => !i.deleted).map(({ deleted, ...i }) => i), moves: moves.filter((m) => m[1] > since) };
      }),
      count: wrap((id, qty, at, by) => {
        if (qty == null || qty < 0) return { error: 'bad' };
        const i = db.find((x) => x.id === id && !x.deleted);
        if (i && (!i.counted_at || i.counted_at <= at)) {
          Object.assign(i, { qty, counted_at: at, counted_by: by || '' });
          log(id, at, 'count', qty);
          if (i.low != null && qty > i.low) Object.assign(i, { ordered_at: null, ordered_qty: null });
        }
        return { ok: true };
      }),
      order: wrap((orders, by) => {
        for (const o of orders) { const i = db.find((x) => x.id === o.id && !x.deleted); if (i) Object.assign(i, { ordered_at: new Date().toISOString(), ordered_qty: o.qty, ordered_by: by || '', list: null }); }
        return { ok: true };
      }),
      mark: wrap((id, mark) => { const i = db.find((x) => x.id === id && !x.deleted); if (i) i.list = mark || null; return { ok: true }; }),
      unorder: wrap((id) => { const i = db.find((x) => x.id === id); if (i) Object.assign(i, { ordered_at: null, ordered_qty: null, ordered_by: '' }); return { ok: true }; }),
      receive: wrap((id, qty, by, useBy) => {
        if (!(qty > 0)) return { error: 'bad' };
        const i = db.find((x) => x.id === id && !x.deleted);
        if (i) {
          Object.assign(i, { qty: (i.qty || 0) + qty, counted_at: new Date().toISOString(), counted_by: by || '',
            ordered_at: null, ordered_qty: null, ordered_by: '', list: null, expires: useBy || i.expires || null });
          log(id, i.counted_at, 'in', qty);
        }
        return { ok: true };
      }),
      save: wrap((item) => {
        if (!item.name || !item.name.trim()) return { error: 'bad' };
        const i = db.find((x) => x.id === item.id);
        const fields = { name: item.name.trim(), grp: item.grp, sec: item.sec || '', brand: item.brand || '', unit: item.unit,
          pack: item.pack || '', low: item.low === '' || item.low == null ? null : Number(item.low), note: item.note || '',
          supplier: item.supplier || '', par: item.par === '' || item.par == null ? null : Number(item.par),
          step: item.step === '' || item.step == null ? null : Number(item.step), expires: item.expires || null,
          lead: item.lead === '' || item.lead == null ? null : Number(item.lead), deleted: false };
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
