// Runs supabase/schema.sql + seed.sql on an in-memory Postgres and checks the rules.
// node tools/sqltest/run.mjs   (pgcrypto is replaced by a stand-in: PGlite does not ship it)
import { PGlite } from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';

const root = new URL('../../supabase/', import.meta.url);
const db = new PGlite();
await db.exec(`create role anon; create role authenticated; create schema extensions;
  create function extensions.gen_salt(t text) returns text language sql as $$ select 'salt' $$;
  create function extensions.crypt(p text, s text) returns text language sql as $$ select 'h:' || md5(p) $$;`);
await db.exec(readFileSync(new URL('schema.sql', root), 'utf8').replace(/create extension[^;]*;/, ''));
await db.exec(readFileSync(new URL('schema.sql', root), 'utf8').replace(/create extension[^;]*;/, '')); // runs twice cleanly
if (existsSync(new URL('seed.sql', root))) {
  await db.exec(readFileSync(new URL('seed.sql', root), 'utf8'));
  await db.exec(readFileSync(new URL('seed.sql', root), 'utf8'));
}
await db.exec(readFileSync(new URL('set-pin.sql', root), 'utf8').replace("'1234'", "'4321'"));

// everything below runs as the public key would
await db.exec('set role anon');
const call = async (sql, ...p) => (await db.query(sql, p)).rows[0].r;
const list = (pin) => call('select public.stock_list($1) r', pin);

for (const t of ['items', 'app_pin', 'pin_fails']) {
  await assert.rejects(db.query(`select * from public.${t}`), /permission denied/, t + ' closed');
}
await assert.rejects(db.query("select public.pin_error('4321')"), /permission denied/, 'pin_error closed');
await assert.rejects(db.query("insert into public.items (id, name) values ('x', 'x')"), /permission denied/);

assert.deepEqual(await list('0000'), { error: 'pin' });
const all = await list('4321');
const seeded = existsSync(new URL('seed.sql', root)) ? 117 : 0;
assert.equal(all.items.length, seeded, 'seed loaded once');
console.log('pin + closed tables ok,', all.items.length, 'items');

// add, count, old count ignored, edit keeps qty, delete hides
assert.deepEqual(await call('select public.stock_save($1, $2) r', '4321', { id: 'test-box', name: 'Test Box', grp: 'Packaging', unit: 'pcs', low: '30', qty: '12' }), { ok: true });
let row = (await list('4321')).items.find((i) => i.id === 'test-box');
assert.deepEqual([Number(row.qty), Number(row.low), row.unit], [12, 30, 'pcs']);
await call('select public.stock_count($1, $2, $3, $4) r', '4321', 'test-box', 8, new Date().toISOString());
await call('select public.stock_count($1, $2, $3, $4) r', '4321', 'test-box', 99, '2020-01-01T00:00:00Z');
row = (await list('4321')).items.find((i) => i.id === 'test-box');
assert.equal(Number(row.qty), 8, 'old offline count does not overwrite');
assert.deepEqual(await call('select public.stock_count($1, $2, $3, $4) r', '4321', 'test-box', -1, null), { error: 'bad' });
await call('select public.stock_save($1, $2) r', '4321', { id: 'test-box', name: 'Test Box 7x7', grp: 'Packaging', unit: 'pcs', low: '' });
row = (await list('4321')).items.find((i) => i.id === 'test-box');
assert.deepEqual([row.name, Number(row.qty), row.low], ['Test Box 7x7', 8, null], 'edit keeps the count');
assert.deepEqual(await call('select public.stock_save($1, $2) r', '4321', { id: 'y', name: ' ' }), { error: 'bad' });
await call('select public.stock_delete($1, $2) r', '4321', 'test-box');
assert.ok(!(await list('4321')).items.some((i) => i.id === 'test-box'), 'deleted is hidden');
assert.ok(!('deleted' in (await list('4321')).items[0]), 'no deleted field');
console.log('save / count / delete ok');

// wrong-PIN lockout
for (let k = 0; k < 19; k++) await list('1111');
assert.deepEqual(await list('4321'), { error: 'locked' }, 'locked after 20 wrong tries');
await db.exec('reset role');
await db.exec("update public.pin_fails set at = now() - interval '16 minutes'");
await db.exec('set role anon');
assert.ok((await list('4321')).items, 'unlocks after 15 minutes');
console.log('lockout ok');
