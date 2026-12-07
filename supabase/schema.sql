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
create table if not exists public.app_pin (id int primary key default 1 check (id = 1), pin_hash text not null);
create table if not exists public.pin_fails (at timestamptz not null default now());

alter table public.items enable row level security;
alter table public.app_pin enable row level security;
alter table public.pin_fails enable row level security;
revoke all on public.items, public.app_pin, public.pin_fails from anon, authenticated;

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
    from items i where not i.deleted), '[]'::jsonb));
end $$;

-- An older count (e.g. sent late from a phone that was offline) never replaces a newer one.
create or replace function public.stock_count(pin text, item_id text, amount numeric, at timestamptz) returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare e text := pin_error(pin);
begin
  if e is not null then return jsonb_build_object('error', e); end if;
  if amount is null or amount < 0 or amount > 1000000 then return jsonb_build_object('error', 'bad'); end if;
  update items set qty = amount, counted_at = least(coalesce(at, now()), now()), updated_at = now()
    where id = item_id and not deleted and (counted_at is null or counted_at <= coalesce(at, now()));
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
  insert into items (id, name, grp, sec, brand, unit, pack, low, note, sort, qty, counted_at)
  values (item->>'id', left(trim(item->>'name'), 120), left(coalesce(item->>'grp', 'Ingredients'), 40),
          left(coalesce(item->>'sec', ''), 60), left(coalesce(item->>'brand', ''), 80), left(coalesce(item->>'unit', 'pack'), 20),
          left(coalesce(item->>'pack', ''), 40), nullif(item->>'low', '')::numeric, left(coalesce(item->>'note', ''), 200),
          coalesce((select max(sort) + 1 from items), 1),
          nullif(item->>'qty', '')::numeric, case when nullif(item->>'qty', '') is null then null else now() end)
  on conflict (id) do update set
    name = excluded.name, grp = excluded.grp, sec = excluded.sec, brand = excluded.brand, unit = excluded.unit,
    pack = excluded.pack, low = excluded.low, note = excluded.note, deleted = false, updated_at = now();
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

revoke all on function public.stock_list(text), public.stock_count(text, text, numeric, timestamptz),
  public.stock_save(text, jsonb), public.stock_delete(text, text) from public;
grant execute on function public.stock_list(text), public.stock_count(text, text, numeric, timestamptz),
  public.stock_save(text, jsonb), public.stock_delete(text, text) to anon;
