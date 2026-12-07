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

  // ---------- orders ----------
  // How much to order: back up to the full level (par), in whole steps (e.g. 20 kg sacks, 100 tubs).
  function orderQty(i) {
    const step = i.step > 0 ? i.step : 1, have = i.qty || 0;
    const need = i.par != null && i.par > have ? i.par - have : step;
    return Math.max(step, Math.ceil(need / step - 1e-9) * step);
  }

  // On the shopping list: low items unless someone unticked them ('skip'), plus anything added by hand ('add').
  // Urgent ('urgent'): marked by someone, or none left at all. Urgent items are always on the list.
  const onList = (i) => !i.ordered_at && (i.list === 'add' || i.list === 'urgent' || (isLow(i) && i.list !== 'skip'));
  const candidate = (i) => !i.ordered_at && (i.list === 'add' || i.list === 'urgent' || isLow(i));
  const isUrgent = (i) => onList(i) && (i.list === 'urgent' || i.qty === 0);

  // Shopping list grouped by supplier, unticked items kept with on: false; plus those waiting for delivery.
  // Urgent items first in each supplier, and suppliers with urgent items first; then A–Z with "Other" last.
  function orderList(list) {
    const by = new Map();
    for (const i of ordered(list).filter(candidate)) {
      const s = (i.supplier || '').trim() || 'Other';
      if (!by.has(s)) by.set(s, []);
      by.get(s).push({ item: i, qty: orderQty(i), on: onList(i), urgent: isUrgent(i) });
    }
    const hasUrgent = (s) => s.items.some((x) => x.urgent);
    const suppliers = [...by].map(([supplier, items]) => ({ supplier, items: items.sort((a, b) => b.urgent - a.urgent) }))
      .sort((a, b) => hasUrgent(b) - hasUrgent(a) || (a.supplier === 'Other') - (b.supplier === 'Other') || a.supplier.localeCompare(b.supplier));
    return { suppliers, ordered: ordered(list).filter((i) => i.ordered_at) };
  }

  function orderText(s, date) {
    const d = date || new Date();
    return [`Monterra order – ${d.getDate()} ${MONTHS[d.getMonth()]}`, `*${s.supplier}*`,
      ...s.items.filter((x) => x.on !== false).map(({ item: i, qty, urgent }) =>
        `• ${i.name}${i.brand ? ` (${i.brand})` : ''} — ${amount(i, qty)}${i.pack ? ` (${i.pack})` : ''}${urgent ? ' — *URGENT*' : ''}`)].join('\n');
  }

  const orderCount = (list) => live(list).filter(onList).length;
  const urgentCount = (list) => live(list).filter(isUrgent).length;

  // Delivery time, in days, as people say it.
  const leadLabel = (n) => (n == null ? '' : n === 0 ? 'Same day' : n === 1 ? 'Next day' : n % 7 === 0 ? `${n / 7} week${n === 7 ? '' : 's'}` : `${n} days`);

  // ---------- use-by dates ----------
  const dayStart = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
  const daysLeft = (iso, now) => Math.round((dayStart(iso + 'T00:00:00') - dayStart(now || new Date())) / 86400000);
  const useFirst = (list, now) => live(list).filter((i) => i.expires && i.qty !== 0 && daysLeft(i.expires, now) <= 3)
    .sort((a, b) => a.expires.localeCompare(b.expires));
  function expiryLabel(iso, now) {
    const n = daysLeft(iso, now), d = new Date(iso + 'T00:00:00');
    return n < 0 ? 'Expired' : n === 0 ? 'Use today' : n === 1 ? 'Use by tomorrow' : `Use by ${d.getDate()} ${MONTHS[d.getMonth()]}`;
  }

  // ---------- weekly stocktake ----------
  function stocktakeDue(list, now) {
    const items = live(list);
    if (!items.length) return false;
    const week = (now || new Date()).getTime() - 7 * 86400000;
    return items.filter((i) => i.counted_at && new Date(i.counted_at).getTime() >= week).length * 2 < items.length;
  }

  const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

  const api = { UNITS, GROUPS, fmtQty, isLow, lowItems, shoppingText, groups, sections, applyOutbox, parseQty, slug, amount, ordered, orderQty, orderList, orderText, onList, orderCount, isUrgent, urgentCount, leadLabel, useFirst, expiryLabel, daysLeft, stocktakeDue };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.SL = api;
})(this);
