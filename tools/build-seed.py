"""Build the starting stock list from the two Monterra workbooks.

python tools/build-seed.py   ->  seed.json (demo mode) + supabase/seed.sql (paste into Supabase)
Both outputs are gitignored: the repo is public. No prices are copied.
"""
import json, re, sys, warnings
from pathlib import Path
import openpyxl

warnings.filterwarnings('ignore')
HOME = Path('C:/Users/Shri')
INGREDIENTS = HOME / 'Desktop/PROJECTS/Monterra/Monterra/main master-ingredients-and-recipes.xlsx'
CATALOGUE = HOME / 'Downloads/monterra-master-catalogue.xlsx'
OUT = Path(__file__).resolve().parent.parent

LIQUIDS = {'Milk', 'Whipping Cream', 'Fresh Cream (cooking)', 'Coconut Milk', 'Lemon Juice', 'Vanilla Extract',
           'Vanilla Essence', 'Vegetable Oil (Sunflower)', 'Vinegar', 'Red Food Colour'}
SKIP = {'Water': 'tap/can water, not stock', 'Grated Carrot': 'made from Carrots', 'Lemon Zest': 'made from lemons',
        'Mascarpone (in-house)': 'made in-house', 'Cream Cheese': 'made in-house',
        'Water (bill)': 'a bill, not stock'}
BY_KG = {'All Purpose Flour', 'Apple', 'Mango', 'Robusta Banana', 'Carrots (Fresh)', 'Potato'}
FOODCOM_NOTE = 'Foodcom · order 2 days ahead'
# Foodcom rows that are the same thing as an existing row (same brand or same use)
SAME_AS = {'Castor Sugar': 'White Castor', 'Condensed Milk (Milkmaid)': 'Condensed Milk',
           'Dark Chocolate': 'Dark Chocolate (46.5%)', 'Milk Powder': 'Milk Powder', 'Corn Flour': 'Corn Flour',
           'Kitchen Paper Roll': 'Kitchen Roll (paper towel)', 'Cling Film (600 m)': 'Cling Wrap',
           'Aluminium Foil (72 m)': 'Aluminium Foil', 'Garbage Bag — Large': 'Garbage Covers'}
FOODCOM_SECTION = {'Brown Sugar': 'Sugars', 'Biscoff Biscuit': 'Spreads & bases', 'Biscoff Spread': 'Spreads & bases',
                   'Cocoa Powder': 'Chocolate', 'Dates Seedless (Khalas)': 'Fruits & produce',
                   'Almond Whole': 'Nuts', 'Walnut Broken': 'Nuts', 'Almond Running NP': 'Nuts',
                   'Garlic Powder': 'Flavour & coffee', 'Onion Powder': 'Flavour & coffee', 'Sunflower Oil': 'Oils & vinegar'}
MAYBE_SAME = [('Brown Sugar', 'Dark Brown'), ('Cocoa Powder', 'Cocoa Powder (Medium)'), ('Dates Seedless (Khalas)', 'Dates (Khajoor)'),
              ('Almond Whole', 'Almonds (whole)'), ('Walnut Broken', 'Walnut Kernels'), ('Sunflower Oil', 'Vegetable Oil (Sunflower)')]
CONSUMABLE_UNITS = {'Kitchen Roll (paper towel)': 'roll', 'Cling Wrap': 'roll', 'Baking Sheets (parchment)': 'roll',
                    'Aluminium Foil': 'roll', 'Gloves (nitrile/latex)': 'box', 'Hair Net': 'pack', 'Acetate Rolls (8x10cm)': 'roll',
                    'Piping bag': 'pcs', 'Reusable Tissue Roll': 'roll', 'Dishwashing Liquid': 'bottle', 'Dishwashing Scrubs': 'pcs',
                    'Surface Sanitizer Spray': 'bottle', 'Toilet Cleaner': 'bottle', 'Handwash': 'bottle',
                    'Cleaning Cloths / Microfiber': 'pcs', 'Garbage Covers': 'pack', 'Food Labels': 'pack', 'Cellotape': 'roll',
                    'Permanent Markers': 'pcs', 'LPG Gas (commercial cylinder)': 'cylinder', 'Fly Traps': 'pcs',
                    'Batteries (AA/AAA)': 'pcs'}
UNIT_WORDS = {'kg': 'kg', 'l': 'L', 'pack': 'pack', 'packs': 'pack', 'tub': 'tub', 'tubs': 'tub', 'tin': 'tin', 'tins': 'tin',
              'roll': 'roll', 'rolls': 'roll'}


def slug(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def title_case(s):
    return s[:1].upper() + s[1:].lower()


def size(n, liquid):
    if not isinstance(n, (int, float)) or not n:
        return ''
    n = float(n)
    if n >= 1000 and n % 100 == 0:
        return f"{n / 1000:g} {'L' if liquid else 'kg'}"
    return f"{n:g} {'ml' if liquid else 'g'}"


def clean(v):
    v = '' if v is None else str(v).strip()
    return '' if v in ('—', '-', 'Generic', 'generic', 'Fresh') else v


items, order, skipped, merged = {}, [], [], []


def add(it):
    it['id'] = slug(it['name'])
    assert it['id'] not in items, it['id']
    it['sort'] = len(order) + 1
    items[it['id']] = it
    order.append(it['id'])


# ---- ingredients ----
ws = openpyxl.load_workbook(INGREDIENTS, data_only=True)['Master Ingredients']
section = None
for row in ws.iter_rows(min_row=4, values_only=True):
    head, name, brand, pack, _price, _cpu, reorder = (list(row) + [None] * 7)[:7]
    if head and not name:
        section = str(head).strip()
        continue
    if not name or name == 'Ingredient':
        continue
    name = str(name).strip()
    if name in SKIP:
        skipped.append(f'{name} ({SKIP[name]})')
        continue
    if section.startswith('FOODCOM'):
        m = re.match(r'([\d.]+)\s*(\w+)', str(reorder or ''))
        low, unit = (float(m.group(1)), UNIT_WORDS.get(m.group(2).lower(), 'pack')) if m else (None, 'pack')
        target = SAME_AS.get(name)
        if target and slug(target) not in items:
            continue  # a consumable: merged after the catalogue is read
        if target:
            t = items[slug(target)]
            t.update(unit=unit, low=low, note=FOODCOM_NOTE, pack='' if unit in ('kg', 'L') else t['pack'])
            merged.append(f'{name} (Foodcom) -> {target}')
            continue
        grp_sec = FOODCOM_SECTION.get(name)
        if not grp_sec:  # anything else on the Foodcom list is a kitchen consumable
            skipped.append(f'{name} (Foodcom, not placed)')
            continue
        add(dict(name=name, grp='Ingredients', sec=grp_sec, brand=clean(brand), unit=unit,
                 pack='' if unit in ('kg', 'L') else size(pack, False), low=low, note=FOODCOM_NOTE))
        continue
    liquid = name in LIQUIDS
    unit, pk = 'pack', size(pack, liquid)
    if name in BY_KG:
        unit, pk = 'kg', ''
    elif name.startswith('Eggs'):
        unit, pk, brand = 'pcs', '', 'NECC'
    elif name.startswith('Condensed Milk'):
        unit = 'tin'
    add(dict(name=name, grp='Ingredients', sec=title_case(section).replace(' and ', ' & '), brand=clean(brand),
             unit=unit, pack=pk, low=None, note=''))

# ---- packaging + consumables (catalogue) ----
cat = openpyxl.load_workbook(CATALOGUE, data_only=True)
for sheet, grp in (('Packaging', 'Packaging'), ('Consumables & Utilities', 'Consumables')):
    section = None
    for row in cat[sheet].iter_rows(min_row=3, values_only=True):
        name, vendor, *_ = list(row) + [None] * 6
        if not name or str(name).startswith(('Item', 'Total')):
            continue
        name = str(name).strip()
        if vendor is None and all(c is None for c in row[1:]):
            section = title_case(name)
            continue
        if name in SKIP:
            skipped.append(f'{name} ({SKIP[name]})')
            continue
        unit = 'pcs' if grp == 'Packaging' else CONSUMABLE_UNITS.get(name, 'pcs')
        if name.startswith('5 × 7 PP Cover'):
            unit = 'roll'
        add(dict(name=name, grp=grp, sec=section, brand=clean(vendor), unit=unit, pack='', low=None, note=''))

# Foodcom consumables merged into the catalogue rows (they are listed after the catalogue is read)
ws_rows = list(ws.iter_rows(min_row=4, values_only=True))
in_foodcom = False
for row in ws_rows:
    head, name, brand, pack, _p, _c, reorder = (list(row) + [None] * 7)[:7]
    if head and not name:
        in_foodcom = str(head).startswith('FOODCOM')
        continue
    if not in_foodcom or not name or str(name).strip() not in SAME_AS:
        continue
    name = str(name).strip()
    t = items.get(slug(SAME_AS[name]))
    if not t or t['grp'] != 'Consumables':
        continue
    m = re.match(r'([\d.]+)\s*(\w+)', str(reorder or ''))
    t.update(low=float(m.group(1)) if m else None, note=FOODCOM_NOTE, brand=clean(brand) or t['brand'])
    merged.append(f'{name} (Foodcom) -> {t["name"]}')
    skipped[:] = [s for s in skipped if not s.startswith(name + ' (Foodcom')]

out = [items[i] for i in order]
for it in out:
    if it['low'] is not None and float(it['low']).is_integer():
        it['low'] = int(it['low'])
(OUT / 'seed.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')


def q(v):
    return 'null' if v is None or v == '' and False else "'" + str(v).replace("'", "''") + "'"


rows = ',\n'.join(f"  ({q(i['id'])}, {q(i['name'])}, {q(i['grp'])}, {q(i['sec'])}, {q(i['brand'])}, {q(i['unit'])}, "
                  f"{q(i['pack'])}, {'null' if i['low'] is None else i['low']}, {q(i['note'])}, {i['sort']})" for i in out)
(OUT / 'supabase').mkdir(exist_ok=True)
(OUT / 'supabase/seed.sql').write_text(
    '-- Monterra stock: starting list. Paste into Supabase > SQL editor after schema.sql. Safe to run twice.\n'
    'insert into public.items (id, name, grp, sec, brand, unit, pack, low, note, sort) values\n'
    + rows + '\non conflict (id) do nothing;\n', encoding='utf-8')

sys.stdout.reconfigure(encoding='utf-8')
by = {}
for it in out:
    by[it['grp']] = by.get(it['grp'], 0) + 1
print('items', len(out), by)
print('merged:', *merged, sep='\n  ')
print('skipped:', *skipped, sep='\n  ')
print('possible duplicates kept:', *[f'{a} / {b}' for a, b in MAYBE_SAME], sep='\n  ')
