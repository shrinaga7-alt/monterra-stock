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

# Minimum stock ("running low at"), in each item's own count unit. Sized for a small bakery
# (about Rs 1.5-2 lakh a month, mostly dessert tubs and cakes): roughly what lasts until the
# next delivery. Foodcom items keep their own "Reorder at" figure. Change any of these in the app.
LOWS = {
    # flours & sugars
    'All Purpose Flour': 20, 'Aashirvaad Atta (whole wheat)': 1, 'Bread Flour': 3, 'Almond Flour': 1, 'Rolled Oats': 1,
    'White Granulated': 1, 'Light Brown': 2, 'Dark Brown': 1, 'Honey': 1, 'Icing Sugar': 2, 'Corn Syrup': 1,
    # dairy & eggs (bought often, used daily)
    'Milk': 6, 'Whipping Cream': 4, 'Fresh Cream (cooking)': 2, 'Eggs (Brown)': 30, 'Butter (Premium)': 3,
    'Condensed Milk (Cheap)': 2, 'Curd': 1, 'Greek Yogurt': 1, 'Coconut Milk': 2,
    # chocolate, spreads, flavour
    'Cocoa Powder (Medium)': 1, 'Cocoa Powder (Dark)': 1, 'Milk Chocolate (35.6%)': 1, 'White Chocolate': 1, 'Oreos (crushed)': 2,
    'Digestive Biscuits': 1, 'Peanut Butter': 1, 'Coffee Powder (Instant)': 1, 'Coffee Roast Ground': 1, 'Lemon Juice': 1,
    'Vanilla Extract': 1, 'Vanilla Essence': 1, 'Cinnamon Powder': 1, 'Tea Powder (Assam)': 1,
    # used now and then: flag only when it runs out
    'Nutmeg Powder': 0, 'Matcha Powder': 0, 'Red Food Colour': 0, 'Sea Salt': 0, 'Gluten': 0, 'Turmeric': 0,
    'Xanthan Gum': 0, 'Pectin': 1, 'Agar Agar': 1, 'Basil Leaves': 0, 'Potato': 0,
    'Baking Powder': 1, 'Baking Soda': 1, 'Salt': 1, 'Yeast (Instant Dry)': 1, 'Gelatin Sheets': 1,
    'Vegetable Oil (Sunflower)': 2, 'Vinegar': 1,
    # fruit & nuts
    'Blueberry (Imported)': 2, 'Strawberry (Mahabaleshwar)': 2, 'Apple': 1, 'Mango': 2, 'Robusta Banana': 1,
    'Dates (Khajoor)': 2, 'Dried Cranberries': 1, 'Carrots (Fresh)': 1, 'Desiccated Coconut': 1,
    'Walnut Kernels': 2, 'Hazelnuts': 1, 'Almonds (whole)': 1,
    'Frozen Blueberry': 1, 'Frozen Strawberry': 1, 'Frozen Mango': 1,
    # packaging (pieces): tubs go out daily, boxes for whole cakes less often
    '200 ml Clear PET Dome Dessert Box (with lid)': 100, '250 ml Mousse Cup': 50, '250 cc Plastic Container': 100,
    '375 cc Plastic Container': 100, '400 ml Clear Square Plastic Container D-62 (with lid)': 50, '200 ml Acrylic Tub': 50,
    '7 × 7 inch Cake Base': 10, '7 × 7 inch Cake Box': 10, '9 × 9 inch Cake Base': 10, '9 × 9 inch Cake Box': 10,
    '11 × 11 inch Cake Base': 5, '11 × 11 inch Cake Box': 5, 'Triangle Cake Slice Container (Dome Lid)': 50,
    '250 ml Disposable Rectangle Container (Shagun-402)': 50, '5 × 7 PP Cover': 1, '8 × 8 Cake Bag': 20, '10 × 10 inch Brown Bag': 25,
    # consumables
    'Baking Sheets (parchment)': 1, 'Gloves (nitrile/latex)': 1, 'Hair Net': 1, 'Acetate Rolls (8x10cm)': 1, 'Piping bag': 20,
    'Reusable Tissue Roll': 1, 'Dishwashing Liquid': 1, 'Dishwashing Scrubs': 2, 'Surface Sanitizer Spray': 1, 'Toilet Cleaner': 1,
    'Handwash': 1, 'Cleaning Cloths / Microfiber': 3, 'Food Labels': 1, 'Cellotape': 1, 'Permanent Markers': 2,
    'LPG Gas (commercial cylinder)': 1, 'Fly Traps': 1, 'Batteries (AA/AAA)': 2,
}

# "Full" level = what to order back up to; step = order in multiples of. Default full = 2 x low.
PAR = {'All Purpose Flour': 40, 'Eggs (Brown)': 90, 'Milk': 12, '200 ml Clear PET Dome Dessert Box (with lid)': 300,
       '250 cc Plastic Container': 300, '375 cc Plastic Container': 300, 'LPG Gas (commercial cylinder)': 2}
STEP = {'All Purpose Flour': 20, 'Eggs (Brown)': 30, '200 ml Clear PET Dome Dessert Box (with lid)': 100,
        '400 ml Clear Square Plastic Container D-62 (with lid)': 100, 'Triangle Cake Slice Container (Dome Lid)': 100,
        '250 ml Disposable Rectangle Container (Shagun-402)': 50, '250 cc Plastic Container': 100, '375 cc Plastic Container': 100}


SUPPLIER = {'Dark Chocolate (46.5%)': 'Hyperpure', 'Whipping Cream': 'Hyperpure',
            'Gelatin Sheets': 'Amazon', 'Cocoa Powder (Dark)': 'Amazon', 'Pectin': 'Amazon', 'Agar Agar': 'Amazon',
            'Butter (Premium)': 'Foodcom', 'Milk Chocolate (35.6%)': 'Foodcom',
            # owner, 7 Dec 2026
            'Almond Flour': 'Amazon', 'Corn Syrup': 'Amazon', 'Coffee Powder (Instant)': 'Amazon', 'Coffee Roast Ground': 'Amazon',
            'Vegetable Oil (Sunflower)': 'Foodcom', 'Eggs (Brown)': 'Blinkit', 'Fresh Cream (cooking)': 'Blinkit',
            'Greek Yogurt': 'Blinkit', 'Curd': 'Blinkit', 'Condensed Milk (Cheap)': 'Blinkit'}
NOTE = {'Coffee Powder (Instant)': 'If urgent: Blinkit', 'Coffee Roast Ground': 'If urgent: Blinkit',
        'LPG Gas (commercial cylinder)': 'One cylinder lasts about 2 months'}


# Delivery time in days (owner, 7 Dec 2026). Anything not listed is decided by lead_for().
LEAD = {'All Purpose Flour': 14, 'Bread Flour': 14, 'Milk': 1, 'Curd': 0, 'White Granulated': 0, 'Eggs (Brown)': 0,
        'Greek Yogurt': 0, 'Whipping Cream': 1, 'Fresh Cream (cooking)': 1}
FROZEN = ['Frozen Blueberry', 'Frozen Strawberry', 'Frozen Mango']   # next-day delivery


def lead_for(it):
    if it['name'] in LEAD:
        return LEAD[it['name']]
    if it['supplier'] == 'Amazon':
        return 4
    if it['sec'] in ('Nuts', 'Frozen fruit'):
        return 1
    if it['supplier'] in ('Foodcom', 'Hyperpure') or it['sec'] == 'Chocolate':
        return 2
    if it['grp'] == 'Packaging':
        return 1
    if it['sec'] == 'Fruits & produce':
        return 0
    if it['supplier'] == 'Dairy supplier':
        return 1   # same run as the milk, next morning
    if it['supplier'] == 'Blinkit':
        return 0
    return None


def supplier_for(it):
    """Where each item is bought (owner's list, then best guesses); change it in the app."""
    if it['name'] in SUPPLIER:
        return SUPPLIER[it['name']]
    if it['note'].startswith('Foodcom'):
        return 'Foodcom'
    if it['name'] == 'Milk':
        return 'Dairy supplier'
    if it['sec'] == 'Frozen fruit':
        return ''   # not known yet: set it in the app
    if it['brand'] == 'TWF':
        return 'TWF'
    if it['grp'] == 'Packaging':
        return it['brand'] if it['brand'] in ('Green Packaging', 'Bakeyy') else 'Green Packaging'
    if it['name'].startswith('LPG'):
        return 'Gas agency'
    return 'Blinkit'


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

for nm in ('Pectin', 'Agar Agar'):
    add(dict(name=nm, grp='Ingredients', sec='Leaveners & setting agents', brand='', unit='pack', pack='', low=None, note=''))
for nm in FROZEN:
    add(dict(name=nm, grp='Ingredients', sec='Frozen fruit', brand='', unit='kg', pack='', low=None, note=''))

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
    if it['low'] is None and it['name'] in LOWS:
        it['low'] = LOWS[it['name']]
missing = [it['name'] for it in out if it['low'] is None]
unknown = [n for n in LOWS if n not in {it['name'] for it in out}]
assert not unknown, unknown
for it in out:
    if it['low'] is not None and float(it['low']).is_integer():
        it['low'] = int(it['low'])
    it['supplier'] = supplier_for(it)
    if it['note'] == FOODCOM_NOTE:
        it['note'] = ''
    it['note'] = NOTE.get(it['name'], it['note'])
    it['lead'] = lead_for(it)
    it['par'] = PAR.get(it['name'], max(it['low'] * 2, it['low'] + 1) if it['low'] is not None else None)
    it['step'] = STEP.get(it['name'])
(OUT / 'seed.json').write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf-8')


def q(v):
    return 'null' if v is None else "'" + str(v).replace("'", "''") + "'"


def n(v):
    return 'null' if v is None else repr(v)


rows = ',\n'.join(f"  ({q(i['id'])}, {q(i['name'])}, {q(i['grp'])}, {q(i['sec'])}, {q(i['brand'])}, {q(i['unit'])}, "
                  f"{q(i['pack'])}, {n(i['low'])}, {q(i['note'])}, {q(i['supplier'])}, {n(i['par'])}, {n(i['step'])}, {n(i['lead'])}, {i['sort']})"
                  for i in out)
(OUT / 'supabase').mkdir(exist_ok=True)
(OUT / 'supabase/seed.sql').write_text(
    '-- Monterra stock: starting list. Paste into Supabase > SQL editor after schema.sql. Safe to run twice.\n'
    'insert into public.items (id, name, grp, sec, brand, unit, pack, low, note, supplier, par, step, lead, sort) values\n'
    + rows + '\non conflict (id) do nothing;\n', encoding='utf-8')

sys.stdout.reconfigure(encoding='utf-8')
by = {}
for it in out:
    by[it['grp']] = by.get(it['grp'], 0) + 1
print('items', len(out), by)
print('merged:', *merged, sep='\n  ')
print('skipped:', *skipped, sep='\n  ')
print('no minimum set:', missing)
print('possible duplicates kept:', *[f'{a} / {b}' for a, b in MAYBE_SAME], sep='\n  ')
