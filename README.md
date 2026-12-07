# Monterra Stock

Kitchen stock app for the Monterra team: count stock, see what is running low,
send the shopping list on WhatsApp, add items. Unlocked with one kitchen PIN.
No prices, clients or money in here.

## Run on this computer (demo mode)
`python -m http.server 8766` in this folder, open http://localhost:8766/ , PIN `1234`.
Demo data stays in that browser only.

## Connect Supabase (once)
1. supabase.com → New project (free). Wait until it is ready.
2. SQL editor → paste `supabase/schema.sql` → Run.
3. SQL editor → paste `supabase/seed.sql` → Run (the starting list, 117 items).
4. SQL editor → paste `supabase/set-pin.sql`, change `1234` to the kitchen PIN → Run → clear the editor.
5. Project Settings → API → copy the **Project URL** and the **anon / publishable** key into `config.js`.
   Never use the service_role / secret key.

Change the PIN any time with step 4. Deleted items are only hidden:
Table editor → items → set `deleted` back to false to restore one.

## Starting list
`python tools/build-seed.py` rebuilds `seed.json` and `supabase/seed.sql` from
`Monterra/main master-ingredients-and-recipes.xlsx` and `Downloads/monterra-master-catalogue.xlsx`.
Both outputs are gitignored (this repo is public).

## Tests
- `node --test tests/logic.test.js`
- `cd tools/sqltest && npm i && node run.mjs` (schema on in-memory Postgres)
- `node tests/e2e.js <screenshot dir>` with the local server running (always runs in demo mode)
