const test = require('node:test');
const assert = require('node:assert/strict');
const L = require('../logic.js');

const it = (o) => Object.assign({ id: 'butter', name: 'Butter', grp: 'Ingredients', sec: 'Dairy', brand: 'President', unit: 'pack', pack: '500 g', qty: null, low: null, note: '', sort: 1 }, o);

test('fmtQty: halves, units, plural packs, not counted', () => {
  assert.equal(L.fmtQty(it({ qty: 3 })), '3 packs (500 g)');
  assert.equal(L.fmtQty(it({ qty: 1 })), '1 pack (500 g)');
  assert.equal(L.fmtQty(it({ qty: 2.5, unit: 'kg', pack: '' })), '2.5 kg');
  assert.equal(L.fmtQty(it({ qty: 0, unit: 'pcs', pack: '' })), '0 pcs');
  assert.equal(L.fmtQty(it({ qty: null })), 'Not counted');
});

test('isLow: at or under the low level; no level or not counted is never low', () => {
  assert.equal(L.isLow(it({ qty: 3, low: 3 })), true);
  assert.equal(L.isLow(it({ qty: 4, low: 3 })), false);
  assert.equal(L.isLow(it({ qty: 0, low: null })), false);
  assert.equal(L.isLow(it({ qty: null, low: 3 })), false);
  assert.equal(L.isLow(it({ qty: 0, low: 0 })), true);
});

test('lowItems keeps list order and skips deleted', () => {
  const list = [it({ id: 'a', name: 'A', qty: 1, low: 2, sort: 2 }), it({ id: 'b', name: 'B', qty: 5, low: 2 }),
    it({ id: 'c', name: 'C', qty: 0, low: 1, sort: 1 }), it({ id: 'd', name: 'D', qty: 0, low: 1, deleted: true })];
  assert.deepEqual(L.lowItems(list).map((x) => x.name), ['C', 'A']);
});

test('shoppingText: date, groups, amount left and low level, notes', () => {
  const list = [
    it({ qty: 1, low: 3 }),
    it({ id: 'box', name: 'Cake Box 7x7', grp: 'Packaging', sec: 'Boxes', brand: '', unit: 'pcs', pack: '', qty: 10, low: 30, sort: 5 }),
    it({ id: 'cs', name: 'White Castor', unit: 'kg', pack: '', brand: 'Mawana', qty: 0.5, low: 2, note: 'Foodcom · order 2 days ahead', sort: 2 }),
  ];
  const t = L.shoppingText(list, new Date(2026, 11, 7));
  assert.equal(t, [
    'Monterra shopping list – 7 Dec',
    '',
    '*Ingredients*',
    '• Butter · President — 1 pack left, low at 3',
    '• White Castor · Mawana — 0.5 kg left, low at 2 · Foodcom · order 2 days ahead',
    '',
    '*Packaging*',
    '• Cake Box 7x7 — 10 pcs left, low at 30',
  ].join('\n'));
  assert.equal(L.shoppingText([it({ qty: 9, low: 1 })], new Date(2026, 11, 7)), '');
});

test('groups: by group then section, in sort order; search matches name, brand, section', () => {
  const list = [it({ id: 'p', name: 'Cake Box', grp: 'Packaging', sec: 'Boxes', sort: 9 }),
    it({ id: 'b', name: 'Butter', sort: 2 }), it({ id: 'm', name: 'Milk', brand: 'Arokya', sort: 1 }),
    it({ id: 'x', name: 'Gone', deleted: true })];
  const g = L.groups(list, '');
  assert.deepEqual(g.map((s) => [s.grp, s.sec, s.items.map((i) => i.id)]), [['Ingredients', 'Dairy', ['m', 'b']], ['Packaging', 'Boxes', ['p']]]);
  assert.deepEqual(L.groups(list, 'arok').flatMap((s) => s.items.map((i) => i.id)), ['m']);
  assert.deepEqual(L.groups(list, 'box').flatMap((s) => s.items.map((i) => i.id)), ['p']);
});

test('applyOutbox: counts made offline show at once; newest wins', () => {
  const list = [it({ id: 'a', qty: 1, counted_at: '2026-12-07T08:00:00Z' }), it({ id: 'b', qty: 2 })];
  const out = [{ id: 'a', qty: 4, at: '2026-12-07T09:00:00Z' }, { id: 'a', qty: 5, at: '2026-12-07T10:00:00Z' }];
  const r = L.applyOutbox(list, out);
  assert.deepEqual(r.map((x) => x.qty), [5, 2]);
  assert.equal(r[0].pending, true);
  assert.equal(list[0].qty, 1, 'original list untouched');
  // a newer count from another phone beats an older queued one
  const r2 = L.applyOutbox([it({ id: 'a', qty: 7, counted_at: '2026-12-07T11:00:00Z' })], out);
  assert.equal(r2[0].qty, 7);
});

test('parseQty: halves, commas, blanks', () => {
  assert.equal(L.parseQty('2.5'), 2.5);
  assert.equal(L.parseQty('2,5'), 2.5);
  assert.equal(L.parseQty(' 3 '), 3);
  assert.equal(L.parseQty(''), null);
  assert.equal(L.parseQty('-1'), null);
  assert.equal(L.parseQty('abc'), null);
});

test('groups: filter by category and section', () => {
  const list = [it({ id: 'p', name: 'Cake Box', grp: 'Packaging', sec: 'Boxes' }), it({ id: 'b', name: 'Butter', sec: 'Dairy' }),
    it({ id: 'f', name: 'Flour', sec: 'Flours' })];
  const ids = (g) => g.flatMap((s) => s.items.map((i) => i.id));
  assert.deepEqual(ids(L.groups(list, '', { grp: 'Ingredients' })), ['b', 'f']);
  assert.deepEqual(ids(L.groups(list, '', { grp: 'Ingredients', sec: 'Flours' })), ['f']);
  assert.deepEqual(ids(L.groups(list, '', { grp: 'All' })), ['b', 'f', 'p']);
  assert.deepEqual(L.sections(list, 'Ingredients'), ['Dairy', 'Flours']);
});

// ---------- orders, use-by, stocktake ----------
const D = (s) => new Date(s + 'T09:00:00+05:30');

test('orderQty: up to the full level, in whole steps', () => {
  assert.equal(L.orderQty(it({ qty: 12, low: 20, par: 40, step: 20, unit: 'kg' })), 40);
  assert.equal(L.orderQty(it({ qty: 2, low: 3, par: 6, step: 1 })), 4);
  assert.equal(L.orderQty(it({ qty: 2.5, low: 3, par: 6 })), 4, 'rounds up, step defaults to 1');
  assert.equal(L.orderQty(it({ qty: 1, low: 1, par: null })), 1, 'no full level: order at least one step');
  assert.equal(L.orderQty(it({ qty: 60, low: 100, par: 300, step: 100 })), 300);
});

test('orderList: low items not yet ordered, by supplier; ordered ones listed apart', () => {
  const list = [
    it({ id: 'f', name: 'Flour', supplier: 'TWF', qty: 12, low: 20, par: 40, step: 20, unit: 'kg', pack: '' }),
    it({ id: 'b', name: 'Butter', supplier: 'Blinkit', qty: 2, low: 3, par: 6 }),
    it({ id: 'c', name: 'Castor', supplier: 'Foodcom', qty: 1, low: 2, par: 4, unit: 'kg', pack: '', note: 'Foodcom · order 2 days ahead' }),
    it({ id: 'm', name: 'Milk', supplier: 'Blinkit', qty: 1, low: 6, par: 12, ordered_at: '2026-12-07T04:00:00Z', ordered_qty: 11 }),
    it({ id: 'x', name: 'Fine', supplier: 'Blinkit', qty: 9, low: 3 }),
    it({ id: 'n', name: 'Nobody', supplier: '', qty: 0, low: 1, par: 2 }),
  ];
  const o = L.orderList(list);
  assert.deepEqual(o.suppliers.map((s) => [s.supplier, s.items.map((x) => [x.item.id, x.qty])]),
    [['Other', [['n', 2]]], ['Blinkit', [['b', 4]]], ['Foodcom', [['c', 3]]], ['TWF', [['f', 40]]]], 'none left = urgent, so Other comes first');
  assert.deepEqual(o.ordered.map((i) => i.id), ['m']);
});

test('orderText: one message per supplier, with the note once', () => {
  const s = { supplier: 'Foodcom', items: [
    { item: it({ name: 'White Castor', brand: 'Mawana', unit: 'kg', pack: '', note: 'Foodcom · order 2 days ahead' }), qty: 3 },
    { item: it({ name: 'Butter', brand: 'President' }), qty: 2 },
  ] };
  assert.equal(L.orderText(s, new Date(2026, 11, 7)), [
    'Monterra order – 7 Dec',
    '*Foodcom*',
    '• White Castor (Mawana) — 3 kg',
    '• Butter (President) — 2 packs (500 g)',
  ].join('\n'));
});

test('useFirst: expired and due within 3 days, soonest first', () => {
  const list = [it({ id: 'a', expires: '2026-12-09' }), it({ id: 'b', expires: '2026-12-06' }), it({ id: 'c', expires: '2026-12-20' }),
    it({ id: 'd', expires: null }), it({ id: 'e', expires: '2026-12-08', qty: 0 })];
  assert.deepEqual(L.useFirst(list, D('2026-12-07')).map((i) => i.id), ['b', 'a']);
  assert.equal(L.expiryLabel('2026-12-06', D('2026-12-07')), 'Expired');
  assert.equal(L.expiryLabel('2026-12-07', D('2026-12-07')), 'Use today');
  assert.equal(L.expiryLabel('2026-12-08', D('2026-12-07')), 'Use by tomorrow');
  assert.equal(L.expiryLabel('2026-12-09', D('2026-12-07')), 'Use by 9 Dec');
});

test('stocktakeDue: when fewer than half the items were counted in the last 7 days', () => {
  const now = D('2026-12-14');
  const recent = '2026-12-10T05:00:00Z', old = '2026-12-01T05:00:00Z';
  assert.equal(L.stocktakeDue([it({ counted_at: recent }), it({ counted_at: old })], now), false);
  assert.equal(L.stocktakeDue([it({ counted_at: recent }), it({ counted_at: old }), it({ counted_at: null })], now), true);
  assert.equal(L.stocktakeDue([], now), false);
});

test('shopping list: untick low items, add items that are not low', () => {
  const list = [
    it({ id: 'b', name: 'Butter', supplier: 'Foodcom', qty: 2, low: 3, par: 6 }),
    it({ id: 's', name: 'Salt', supplier: 'Blinkit', qty: 5, low: 1, par: 2, list: 'add' }),
    it({ id: 'k', name: 'Cocoa', supplier: 'Foodcom', qty: 0, low: 1, par: 2, list: 'skip' }),
    it({ id: 'n', name: 'Never counted', supplier: 'Blinkit', qty: null, low: 1, par: 2, list: 'add' }),
  ];
  const o = L.orderList(list);
  assert.deepEqual(o.suppliers.map((s) => [s.supplier, s.items.map((x) => [x.item.id, x.qty, x.on])]),
    [['Blinkit', [['n', 2, true], ['s', 1, true]]], ['Foodcom', [['b', 4, true], ['k', 2, false]]]]);
  assert.equal(L.orderCount(list), 3, 'only ticked items count');
  const foodcom = o.suppliers[1];
  assert.ok(!L.orderText(foodcom).includes('Cocoa'), 'unticked items are left out of the message');
  assert.deepEqual(L.onList(list.find((i) => i.id === 'b')), true);
  assert.deepEqual(L.onList(list.find((i) => i.id === 'k')), false);
  assert.deepEqual(L.onList(list.find((i) => i.id === 's')), true);
});

test('urgent: out of stock or marked urgent goes first, in the list and the message', () => {
  const list = [
    it({ id: 'a', name: 'Almonds', supplier: 'Foodcom', qty: 1, low: 2, par: 4 }),
    it({ id: 'b', name: 'Butter', supplier: 'Foodcom', qty: 2, low: 3, par: 6, list: 'urgent' }),
    it({ id: 'c', name: 'Cocoa', supplier: 'Foodcom', qty: 0, low: 1, par: 2 }),
    it({ id: 'd', name: 'Dates', supplier: 'Blinkit', qty: 1, low: 2, par: 4 }),
    it({ id: 'e', name: 'Eggs', supplier: 'Blinkit', qty: 50, low: 30, par: 90, list: 'urgent' }),
  ];
  const o = L.orderList(list);
  assert.deepEqual(o.suppliers.map((s) => [s.supplier, s.items.map((x) => [x.item.id, x.urgent])]),
    [['Blinkit', [['e', true], ['d', false]]], ['Foodcom', [['b', true], ['c', true], ['a', false]]]]);
  assert.equal(L.orderText(o.suppliers[1], new Date(2026, 11, 7)), [
    'Monterra order – 7 Dec',
    '*Foodcom*',
    '• Butter (President) — 4 packs (500 g) — *URGENT*',
    '• Cocoa (President) — 2 packs (500 g) — *URGENT*',
    '• Almonds (President) — 3 packs (500 g)',
  ].join('\n'));
  assert.equal(L.urgentCount(list), 3);
});

test('leadLabel: delivery time in plain words', () => {
  assert.deepEqual([0, 1, 2, 4, 7, 14, 10, null].map(L.leadLabel),
    ['Same day', 'Next day', '2 days', '4 days', '1 week', '2 weeks', '10 days', '']);
});

test('usage: what was used between counts, deliveries added in, per week', () => {
  const day = (n) => new Date(Date.UTC(2026, 11, 1 + n)).toISOString();
  const moves = [
    ['flour', day(0), 'count', 40],
    ['flour', day(3), 'count', 31],   // used 9
    ['flour', day(4), 'in', 20],
    ['flour', day(7), 'count', 42],   // 51 - 42 = used 9
    ['milk', day(0), 'count', 10],
    ['milk', day(1), 'count', 4],     // only 1 day apart: not enough to judge
    ['eggs', day(0), 'count', 30],
    ['eggs', day(7), 'count', 60],    // more than before with no delivery logged: counted as nothing used
  ];
  const u = L.usage(moves);
  assert.equal(u.flour, 18);
  assert.equal(u.milk, undefined);
  assert.equal(u.eggs, 0);
});

test('runs out before the next delivery: goes on the list even above the low level', () => {
  const flour = it({ id: 'flour', name: 'Flour', unit: 'kg', pack: '', qty: 30, low: 20, par: 40, step: 20, lead: 14, perWeek: 14 });
  assert.equal(L.isLow(flour), false);
  assert.equal(L.daysOfStock(flour), 15);
  assert.equal(L.runsOut(flour), true);          // 15 days left, delivery takes 14 (+2 spare)
  assert.equal(L.onList(flour), true);
  assert.equal(L.runsOut({ ...flour, perWeek: 7 }), false);  // 30 days left
  assert.equal(L.runsOut({ ...flour, perWeek: undefined }), false);
  assert.equal(L.onList({ ...flour, list: 'skip' }), false);
  // enough for the delivery time plus 2 spare days, in whole units (half kg / L)
  assert.equal(L.suggestLow(flour), 32);
  assert.equal(L.suggestLow(it({ unit: 'pack', lead: 1, perWeek: 5 })), 3);
  assert.equal(L.suggestLow(it({ unit: 'L', lead: 1, perWeek: 3 })), 1.5);
  assert.equal(L.suggestLow(it({ lead: null, perWeek: 5 })), null);
});
