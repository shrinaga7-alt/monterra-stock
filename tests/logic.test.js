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
