# Monterra Stock — design (approved 2026-12-07)

A separate phone app for the kitchen team: count stock, see what is running low,
share a WhatsApp shopping list, add new items. Own link, nothing shared with the
invoice app (no prices, clients, money or salaries).

## Decisions
- Data online in **Supabase**, so every phone sees the same figures.
- Unlocked with **one kitchen PIN** (no names).
- **Count unit chosen per item** (kg, L, pack, pcs, roll, tin…), halves allowed.
- One list: ingredients + packaging + consumables, grouped.

## Screens
1. **Stock** — grouped list with search, each row: name, brand, count + unit, "Low" tag.
2. **Item** — tap a row: type the count and save; edit name/group/brand/unit/low level/note; delete (asks first).
3. **Count all** — steps through one group item by item (number pad, Next).
4. **Low** — items at or under their low level; "Share on WhatsApp" sends the list.
5. **Add item** — name, group, brand, unit, low level, note.

Items with no low level are never flagged.

## Data (Supabase)
- `items(id, name, grp, brand, unit, pack, qty, low, note, counted_at, sort, deleted)`
- `app_pin(id=1, pin_hash)` — bcrypt hash; set by the owner in the SQL editor.
- `pin_fails(at)` — failed tries; more than 20 in 15 minutes locks everyone out
  for 15 minutes (stops PIN guessing).
- Row-level security on, no policies: the public key cannot touch tables.
  Everything goes through `security definer` functions that check the PIN first:
  `stock_check(pin)`, `stock_list(pin)`, `stock_count(pin, id, qty)`,
  `stock_save(pin, item jsonb)`, `stock_delete(pin, id)` (soft delete).

## App
- Plain HTML/JS PWA, same calm black-and-white look as the invoice app.
- Talks to Supabase with plain `fetch` to `/rest/v1/rpc/*` (no library).
- PIN kept on the phone after first unlock; wrong PIN → back to the lock screen.
- Offline: last list cached on the phone; counts made offline wait in an outbox
  and are sent when back online (newest count wins).
- **Demo mode** when `config.js` has no Supabase URL: data kept on this device
  only, with the seed list — used for testing and preview before keys arrive.

## Starting list
Built once from:
- `Monterra\main master-ingredients-and-recipes.xlsx` → Master Ingredients
- `Downloads\monterra-master-catalogue.xlsx` → Packaging, Consumables & Utilities

Exact duplicates merged; Foodcom "Reorder at" becomes the low level and unit;
"Foodcom · order 2 days ahead" kept as a note. No prices. Possible duplicates
(different brand) are kept and listed for the owner to check.
The seed file stays out of git (the repo is public).

## Testing
- Unit tests (node:test) for list logic: low items, shopping text, outbox merge.
- Playwright on an iPhone viewport in demo mode: unlock, count, count-all,
  add/edit/delete, low list, WhatsApp share text, offline outbox, no overflow.
- SQL checked against a real Supabase project once keys are provided.

## Not in this version
Purchases/bills, prices, who counted, usage reports.
