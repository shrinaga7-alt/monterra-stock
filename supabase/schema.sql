-- Monterra Stock: paste this whole file into Supabase > SQL editor > Run. Safe to run again.
-- Tables are closed to the public key (row level security, no policies).
-- The app can only call the stock_* functions below, and each checks the kitchen PIN first.
-- Wrong PINs are counted: 20 wrong tries in 15 minutes locks the app for 15 minutes.

create extension if not exists pgcrypto with schema extensions;

create table if not exists public.items (
  id text primary key,
  name text not null check (length(name) between 1 and 120),
  grp text not null default 'Ingredients',
  sec text not null default '',
  brand text not null default '',
  unit text not null default 'pack',
  pack text not null default '',
  qty numeric check (qty >= 0),
  low numeric check (low >= 0),
  note text not null default '',
  sort int not null default 0,
  counted_at timestamptz,
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);
-- added later (safe to run on an existing project)
alter table public.items add column if not exists supplier text not null default '';
alter table public.items add column if not exists par numeric check (par >= 0);         -- full level: order back up to this
alter table public.items add column if not exists step numeric check (step > 0);       -- order in multiples of (sack, box of 100)
alter table public.items add column if not exists expires date;                         -- use-by of what is on the shelf
alter table public.items add column if not exists counted_by text not null default '';
alter table public.items add column if not exists ordered_at timestamptz;
alter table public.items add column if not exists ordered_qty numeric;
alter table public.items add column if not exists ordered_by text not null default '';
alter table public.items add column if not exists lead numeric check (lead >= 0);         -- delivery takes this many days
alter table public.items add column if not exists list text check (list in ('add', 'skip', 'urgent'));  -- shopping list: added by hand / unticked / urgent

-- Every count and delivery, kept 90 days: the app works out usage per week from it.
create table if not exists public.moves (
  id bigserial primary key,
  item_id text not null,
  at timestamptz not null default now(),
  kind text not null check (kind in ('count', 'in')),
  qty numeric not null check (qty >= 0),
  by text not null default ''
);
create index if not exists moves_at on public.moves (at);

create table if not exists public.app_pin (id int primary key default 1 check (id = 1), pin_hash text not null);
create table if not exists public.pin_fails (at timestamptz not null default now());

alter table public.items enable row level security;
alter table public.app_pin enable row level security;
alter table public.pin_fails enable row level security;
alter table public.moves enable row level security;
revoke all on public.items, public.app_pin, public.pin_fails, public.moves from anon, authenticated;
revoke all on sequence public.moves_id_seq from anon, authenticated;

-- Returns null when the PIN is right, otherwise 'pin' or 'locked'.
-- (Returns instead of raising, so the failed try is saved.)
create or replace function public.pin_error(p text) returns text
language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  if (select count(*) from pin_fails where at > now() - interval '15 minutes') >= 20 then
    return 'locked';
  end if;
  select pin_hash into h from app_pin where id = 1;
  if h is null or p is null or length(p) > 20 or crypt(p, h) <> h then
    delete from pin_fails where at < now() - interval '1 day';
    insert into pin_fails default values;
    return 'pin';
  end if;
  return null;
end $$;
revoke all on function public.pin_error(text) from public, anon, authenticated;

create or replace function public.stock_list(pin text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  return jsonb_build_object('items', coalesce((select jsonb_agg(to_jsonb(i) - 'deleted' order by i.sort, i.name)
    from items i where not i.deleted), '[]'::jsonb),
    -- last 6 weeks of counts and deliveries, as [item, time, kind, amount]
    'moves', coalesce((select jsonb_agg(jsonb_build_array(m.item_id, m.at, m.kind, m.qty) order by m.at)
    from moves m where m.at > now() - interval '42 days'), '[]'::jsonb));
end $$;

-- An older count (e.g. sent late from a phone that was offline) never replaces a newer one.
drop function if exists public.stock_count(text, text, numeric, timestamptz);
create or replace function public.stock_count(pin text, item_id text, amount numeric, at timestamptz, by text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin); n int;
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  if amount is null or amount < 0 or amount > 1000000 then return jsonb_build_object('error', 'bad'); end if;
  update items set qty = amount, counted_at = least(coalesce(at, now()), now()), counted_by = left(coalesce(by, ''), 40), updated_at = now(),
      ordered_at = case when low is not null and amount > low then null else ordered_at end,
      ordered_qty = case when low is not null and amount > low then null else ordered_qty end
    where id = item_id and not deleted and (counted_at is null or counted_at <= coalesce(at, now()));
  get diagnostics n = row_count;
  if n > 0 then
    insert into moves (item_id, at, kind, qty, by) values (item_id, least(coalesce(at, now()), now()), 'count', amount, left(coalesce(by, ''), 40));
    delete from moves where moves.at < now() - interval '90 days';
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Mark items as ordered: orders = [{"id": "...", "qty": 3}, ...]
create or replace function public.stock_order(pin text, orders jsonb, by text default '') returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  update items i set ordered_at = now(), ordered_qty = (o->>'qty')::numeric, ordered_by = left(coalesce(by, ''), 40), list = null, updated_at = now()
    from jsonb_array_elements(coalesce(orders, '[]'::jsonb)) o where i.id = o->>'id' and not i.deleted;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.stock_unorder(pin text, item_id text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  update items set ordered_at = null, ordered_qty = null, ordered_by = '', updated_at = now() where id = item_id;
  return jsonb_build_object('ok', true);
end $$;

-- Tick / untick on the shopping list: mark = 'add', 'skip', 'urgent' or '' (back to automatic).
create or replace function public.stock_mark(pin text, item_id text, mark text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  if coalesce(mark, '') not in ('', 'add', 'skip', 'urgent') then return jsonb_build_object('error', 'bad'); end if;
  update items set list = nullif(mark, ''), updated_at = now() where id = item_id and not deleted;
  return jsonb_build_object('ok', true);
end $$;

-- A delivery arrived: add it to what is on the shelf (not a recount).
create or replace function public.stock_receive(pin text, item_id text, amount numeric, by text default '', use_by date default null) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin); n int;
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  if amount is null or amount <= 0 or amount > 1000000 then return jsonb_build_object('error', 'bad'); end if;
  update items set qty = coalesce(qty, 0) + amount, counted_at = now(), counted_by = left(coalesce(by, ''), 40),
      ordered_at = null, ordered_qty = null, ordered_by = '', list = null, expires = coalesce(use_by, expires), updated_at = now()
    where id = item_id and not deleted;
  get diagnostics n = row_count;
  if n > 0 then insert into moves (item_id, kind, qty, by) values (item_id, 'in', amount, left(coalesce(by, ''), 40)); end if;
  return jsonb_build_object('ok', true);
end $$;

-- Add or edit an item. The count itself is only changed by stock_count (or set once when adding).
create or replace function public.stock_save(pin text, item jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  if coalesce(trim(item->>'name'), '') = '' or length(item->>'id') not between 1 and 80 then
    return jsonb_build_object('error', 'bad');
  end if;
  insert into items (id, name, grp, sec, brand, unit, pack, low, note, supplier, par, step, expires, lead, sort, qty, counted_at)
  values (item->>'id', left(trim(item->>'name'), 120), left(coalesce(item->>'grp', 'Ingredients'), 40),
          left(coalesce(item->>'sec', ''), 60), left(coalesce(item->>'brand', ''), 80), left(coalesce(item->>'unit', 'pack'), 20),
          left(coalesce(item->>'pack', ''), 40), nullif(item->>'low', '')::numeric, left(coalesce(item->>'note', ''), 200),
          left(coalesce(item->>'supplier', ''), 60), nullif(item->>'par', '')::numeric, nullif(item->>'step', '')::numeric,
          nullif(item->>'expires', '')::date, nullif(item->>'lead', '')::numeric,
          coalesce((select max(sort) + 1 from items), 1),
          nullif(item->>'qty', '')::numeric, case when nullif(item->>'qty', '') is null then null else now() end)
  on conflict (id) do update set
    name = excluded.name, grp = excluded.grp, sec = excluded.sec, brand = excluded.brand, unit = excluded.unit,
    pack = excluded.pack, low = excluded.low, note = excluded.note, supplier = excluded.supplier, par = excluded.par,
    step = excluded.step, expires = excluded.expires, lead = excluded.lead, deleted = false, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

-- Hidden, not erased: it can be brought back from the Supabase table editor.
create or replace function public.stock_delete(pin text, item_id text) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  update items set deleted = true, updated_at = now() where id = item_id;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.stock_list(text), public.stock_count(text, text, numeric, timestamptz, text),
  public.stock_save(text, jsonb), public.stock_delete(text, text), public.stock_order(text, jsonb, text),
  public.stock_unorder(text, text), public.stock_receive(text, text, numeric, text, date), public.stock_mark(text, text, text) from public;
grant execute on function public.stock_list(text), public.stock_count(text, text, numeric, timestamptz, text),
  public.stock_save(text, jsonb), public.stock_delete(text, text), public.stock_order(text, jsonb, text),
  public.stock_unorder(text, text), public.stock_receive(text, text, numeric, text, date), public.stock_mark(text, text, text) to anon;
-- let the API see the new functions straight away
notify pgrst, 'reload schema';
