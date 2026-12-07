-- Set or change the kitchen PIN. Replace 1234 with your PIN, run it, then clear the editor.
-- Only a scrambled copy is stored. Everyone has to type the new PIN once after a change.
insert into public.app_pin (id, pin_hash) values (1, extensions.crypt('1234', extensions.gen_salt('bf')))
on conflict (id) do update set pin_hash = excluded.pin_hash;
delete from public.pin_fails;
