// Pure list logic. Works in the browser (window.SL) and in node tests.
(function (root) {
  const PLURAL = { pack: 'packs', tin: 'tins', tub: 'tubs', roll: 'rolls', box: 'boxes', bottle: 'bottles', cylinder: 'cylinders', can: 'cans', bag: 'bags', tray: 'trays' };
  const UNITS = ['pack', 'kg', 'g', 'L', 'ml', 'pcs', 'tin', 'tub', 'roll', 'box', 'bottle', 'bag', 'tray', 'can', 'cylinder'];
  const GROUPS = ['Ingredients', 'Packaging', 'Consumables'];
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

  const num = (n) => String(Math.round(n * 100) / 100);
  const unitFor = (u, n) => (n === 1 ? u : PLURAL[u] || u);
  const amount = (i, n) => `${num(n)} ${unitFor(i.unit, n)}`;

  function fmtQty(i) {
    if (i.qty == null) return 'Not counted';
    return amount(i, i.qty) + (i.pack ? ` (${i.pack})` : '');
  }

  const live = (list) => list.filter((i) => !i.deleted);
  const isLow = (i) => i.low != null && i.qty != null && i.qty <= i.low;
  const bySort = (a, b) => (a.sort || 0) - (b.sort || 0) || a.name.localeCompare(b.name);
  const ordered = (list) => live(list).slice().sort((a, b) => GROUPS.indexOf(a.grp) - GROUPS.indexOf(b.grp) || bySort(a, b));

  const lowItems = (list) => ordered(list).filter(isLow);

  function shoppingText(list, date) {
    const low = lowItems(list);
    if (!low.length) return '';
    const d = date || new Date();
    const lines = [`Monterra shopping list – ${d.getDate()} ${MONTHS[d.getMonth()]}`];
    let grp = null;
    for (const i of low) {
      if (i.grp !== grp) { grp = i.grp; lines.push('', `*${grp}*`); }
      lines.push(`• ${i.name}${i.brand ? ` · ${i.brand}` : ''} — ${amount(i, i.qty)} left, low at ${num(i.low)}${i.note ? ` · ${i.note}` : ''}`);
    }
    return lines.join('\n');
  }

  // Sections in the order their first item appears, items in sort order.
  // opts.grp / opts.sec narrow it to one category or section ('All' or empty = everything).
  function groups(list, search, opts) {
    const q = (search || '').trim().toLowerCase(), o = opts || {};
    const inCat = (i) => (!o.grp || o.grp === 'All' || i.grp === o.grp) && (!o.sec || (i.sec || 'Other') === o.sec);
    const match = (i) => inCat(i) && (!q || [i.name, i.brand, i.sec, i.note].some((v) => (v || '').toLowerCase().includes(q)));
    const items = live(list).filter(match).slice().sort(bySort);
    const out = [];
    for (const g of [...GROUPS, ...new Set(items.map((i) => i.grp).filter((g) => !GROUPS.includes(g)))]) {
      const secs = new Map();
      for (const i of items.filter((x) => x.grp === g)) {
        const k = i.sec || 'Other';
        if (!secs.has(k)) secs.set(k, []);
        secs.get(k).push(i);
      }
      for (const [sec, its] of secs) out.push({ grp: g, sec, items: its });
    }
    return out;
  }

  // Section names of one category, in list order.
  const sections = (list, grp) => groups(list, '', { grp }).map((s) => s.sec);

  // Counts made on this phone that the server has not confirmed yet.
  function applyOutbox(list, outbox) {
    const latest = {};
    for (const o of outbox || []) if (!latest[o.id] || o.at > latest[o.id].at) latest[o.id] = o;
    return list.map((i) => {
      const o = latest[i.id];
      if (!o || (i.counted_at && i.counted_at >= o.at)) return i;
      return Object.assign({}, i, { qty: o.qty, counted_at: o.at, pending: true });
    });
  }

  function parseQty(s) {
    const t = String(s == null ? '' : s).trim().replace(',', '.');
    if (!/^\d*\.?\d+$/.test(t)) return null;
    return Number(t);
  }

  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const api = { UNITS, GROUPS, fmtQty, isLow, lowItems, shoppingText, groups, sections, applyOutbox, parseQty, slug, amount, ordered };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SL = api;
})(this);
