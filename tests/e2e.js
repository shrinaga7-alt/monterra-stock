// Demo mode, iPhone size. node tests/e2e.js <screenshot dir>   (needs: python -m http.server 8766)
const { chromium, devices } = require('C:/Users/Shri/provincial-foods/node_modules/playwright');
const assert = require('assert'), path = require('path');
const OUT = process.argv[2];
const URL = 'http://localhost:8766/';

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ ...devices['iPhone 13'], serviceWorkers: 'block' });
  await ctx.addInitScript(() => { window.confirm = () => true; window.open = (u) => { window.__opened = u; }; });
  // always demo mode: never touch the real stock
  await ctx.route('**/config.js', (r) => r.fulfill({ contentType: 'text/javascript', body: 'window.STOCK_CONFIG = { url: "", key: "" };' }));
  const page = await ctx.newPage();
  page.setDefaultTimeout(8000);
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = async (n) => { await page.waitForTimeout(350); if (OUT) await page.screenshot({ path: path.join(OUT, n + '.png') }); };
  const fits = async (what) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth
    && [...document.querySelectorAll('.sheet')].every((s) => s.scrollWidth <= s.clientWidth)), what + ' fits the phone');
  const st = () => page.evaluate(() => JSON.parse(JSON.stringify(window.__stock.state())));
  const cellFor = (name) => page.locator('#list .cell', { has: page.locator('.t1', { hasText: new RegExp('^' + name.replace(/[()]/g, '\\$&') + '$') }) });

  await page.goto(URL);
  // ----- lock -----
  await page.fill('#pin', '0000'); await page.click('.lock .btn');
  await page.waitForFunction(() => document.querySelector('#lock-err').textContent === 'Wrong PIN');
  await shot('s1-lock');
  await page.fill('#pin', '1234'); await page.press('#pin', 'Enter');
  // ----- name, once per phone -----
  await page.waitForSelector('#name');
  await page.click('.lock .btn');
  assert.equal(await page.textContent('#name-err'), 'Type your name');
  await shot('s1b-name');
  await page.fill('#name', ' Vijay '); await page.press('#name', 'Enter');
  await page.waitForSelector('#list .cell');
  assert.ok((await page.textContent('.wrap')).includes('Weekly stocktake is due'), 'stocktake banner before the first count');
  assert.equal(await page.getAttribute('a[href="stocktake.ics"]', 'href'), 'stocktake.ics');
  assert.equal(await page.locator('#list .cell').count(), 122, 'whole starting list');
  for (const g of ['Ingredients', 'Packaging', 'Consumables']) assert.ok(await page.locator('.grp-h h2', { hasText: g }).count(), g);
  await fits('stock list'); await shot('s2-stock');
  console.log('unlock + list ok');

  // ----- categories -----
  await page.click('[data-action="cat"][data-v="Packaging"]');
  assert.equal(await page.locator('#list .cell').count(), 17, 'packaging only');
  await page.click('[data-action="sec"][data-v="Cake boxes & bases"]');
  assert.equal(await page.locator('#list .cell').count(), 7, 'one section');
  await fits('categories'); await shot('s2b-categories');
  await page.fill('#q', 'butter');
  assert.ok((await page.textContent('#list')).includes('Butter (Premium)'), 'search looks in every category');
  await page.fill('#q', '');
  await page.reload(); await page.waitForSelector('#list .cell');
  assert.equal(await page.locator('#list .cell').count(), 17, 'category remembered');
  await page.click('[data-action="cat"][data-v="All"]');
  assert.equal(await page.locator('#list .cell').count(), 122);
  // the bar stays on screen after scrolling down
  await page.click('[data-action="cat"][data-v="Ingredients"]');
  await page.mouse.wheel(0, 4000); await page.waitForTimeout(300);
  const bar = await page.locator('.stickybar').boundingBox();
  assert.ok(bar && bar.y <= 1, 'category bar pinned to the top: ' + JSON.stringify(bar));
  await page.click('[data-action="sec"][data-v="Nuts"]');
  assert.ok((await page.textContent('#list')).includes('Hazelnuts'));
  await shot('s2c-pinned');
  await page.click('[data-action="cat"][data-v="All"]');
  console.log('categories ok');

  // ----- count one item -----
  await cellFor('Butter (Premium)').click();
  await page.fill('#count', '2');
  await page.click('[data-action="step"][data-d="1"]');
  assert.equal(await page.inputValue('#count'), '3');
  await fits('item'); await shot('s3-item');
  await page.click('[data-action="save-count"]');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  assert.ok((await cellFor('Butter (Premium)').textContent()).includes('3 packs'));
  // bad input is refused
  await cellFor('Butter (Premium)').click();
  await page.fill('#count', 'abc'); await page.click('[data-action="save-count"]');
  assert.ok(await page.locator('.sheet').count(), 'stays open on a bad number');
  await page.click('.sheet [data-action="back"]');
  console.log('count ok');

  // ----- set a low level, then it shows in Low -----
  await cellFor('Butter (Premium)').click();
  await page.click('[data-action="edit"]');
  await page.fill('#f-low', '4');
  await fits('edit'); await shot('s4-edit');
  await page.click('[data-action="save-item"]');
  await page.waitForSelector('[data-action="save-count"]');
  assert.ok((await page.textContent('.sheet')).includes('Low at 4 packs'));
  await page.click('.sheet [data-action="back"]');
  assert.ok(await cellFor('Butter (Premium)').locator('.tag', { hasText: 'Low' }).count(), 'low tag');
  assert.equal(await page.textContent('nav .badge'), '1');
  console.log('low level ok');

  // ----- count all packaging -----
  await page.click('[data-action="count-all"][data-grp="Packaging"]');
  assert.ok((await page.textContent('.sheet')).includes('1 of 17'));
  await page.fill('#count', '40'); await page.click('[data-action="save-next"]');
  assert.ok((await page.textContent('.sheet')).includes('2 of 17'));
  await page.click('[data-action="skip"]');
  await page.fill('#count', '5'); await page.press('#count', 'Enter');
  await fits('count all'); await shot('s5-countall');
  await page.click('.sheet [data-action="back"]'); // Done
  let s = await st();
  const qty = (id) => s.items.find((i) => i.id === id).qty;
  assert.deepEqual([qty('200-ml-clear-pet-dome-dessert-box-with-lid'), qty('250-ml-mousse-cup'), qty('250-cc-plastic-container')], [40, null, 5]);
  console.log('count all ok');

  // ----- add, search, delete -----
  await page.fill('#q', 'gold leaf');
  assert.ok((await page.textContent('#list')).includes('Nothing matches'));
  await page.click('[data-action="add"]');
  assert.equal(await page.inputValue('#f-name'), 'gold leaf', 'search text carried into the name');
  await page.fill('#f-name', 'Edible Gold Leaf');
  await page.selectOption('#f-grp', 'Ingredients');
  await page.fill('#f-sec', 'Flavour & coffee');
  await page.selectOption('#f-unit', 'pack'); await page.fill('#f-pack', '25 sheets');
  await page.fill('#f-low', '1'); await page.fill('#f-qty', '1');
  await fits('add'); await shot('s6-add');
  await page.click('[data-action="save-item"]');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await page.fill('#q', 'gold');
  assert.ok((await page.textContent('#list')).includes('Edible Gold Leaf'));
  assert.ok((await page.textContent('#list')).includes('1 pack'));
  await cellFor('Edible Gold Leaf').click();
  await page.click('[data-action="edit"]'); await page.click('[data-action="delete"]');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  assert.ok(!(await page.textContent('#list')).includes('Edible Gold Leaf'), 'deleted');
  assert.ok((await page.textContent('#list')).includes('Goldwinner'), 'search also matches brand');
  await page.fill('#q', '');
  console.log('add + delete ok');

  // ----- order tab: per supplier, mark ordered, received -----
  await page.click('nav [data-tab="order"]');
  let txt = await page.textContent('.wrap');
  assert.ok(/Foodcom[\s\S]*Butter \(Premium\)/.test(txt) && /Bakeyy[\s\S]*200 ml Clear PET Dome/.test(txt), 'grouped by supplier: ' + txt.slice(0, 400));
  // untick, urgent, add by hand
  const tick = (id) => page.locator(`[data-action="tick"][data-id="${id}"]`);
  await tick('250-cc-plastic-container').click();
  await page.waitForSelector('[data-action="tick"][data-id="250-cc-plastic-container"]:not(.on)');
  assert.ok(await page.locator('[data-action="send-supplier"][data-v="Green Packaging"]').isDisabled(), 'nothing ticked: nothing to send');
  await tick('250-cc-plastic-container').click();
  await page.waitForSelector('[data-action="tick"][data-id="250-cc-plastic-container"].on');
  await page.click('[data-action="urgent"][data-id="butter-premium"]');
  await page.waitForSelector('[data-action="urgent"][data-id="butter-premium"].on');
  assert.ok((await page.textContent('.wrap')).includes('1 urgent item'));
  await page.click('[data-action="send-supplier"][data-v="Foodcom"]');
  { const m = decodeURIComponent(await page.evaluate(() => window.__opened)); assert.ok(m.includes('Butter (Premium) (President Unsalted) — 3 packs (500 g) — *URGENT*'), m); }
  assert.equal(await page.locator('.grp-h h2').first().textContent(), 'Foodcom', 'supplier with urgent items first');
  await page.click('[data-action="pick"]');
  await page.fill('#pick-q', 'sea salt');
  await page.click('[data-action="pick-add"][data-id="sea-salt"]');
  await page.click('.sheet [data-action="back"]');
  assert.ok(await tick('sea-salt').count(), 'added by hand: ' + (await page.textContent('.wrap')).slice(0, 300));
  assert.ok(/Delivery: 1 day|Delivery: next day/.test(await page.textContent('.wrap')), 'supplier delivery time shown');
  await fits('order ticks'); await shot('s7b-ticks');
  await tick('sea-salt').click();
  await page.waitForFunction(() => !document.querySelector('[data-action="tick"][data-id="sea-salt"]'));
  await fits('order'); await shot('s7-order');
  await page.click('[data-action="send-supplier"][data-v="Bakeyy"]');
  const opened = decodeURIComponent(await page.evaluate(() => window.__opened));
  assert.ok(opened.includes('Monterra order') && opened.includes('*Bakeyy*') && opened.includes('• 200 ml Clear PET Dome Dessert Box (with lid) (Bakeyy) — 300 pcs'), opened);
  await page.click('[data-action="mark-ordered"][data-v="Bakeyy"]');
  await page.waitForSelector('[data-action="receive"]');
  txt = await page.textContent('.wrap');
  assert.ok(/Ordered, waiting for delivery[\s\S]*300 pcs from Bakeyy · Vijay/.test(txt), txt.slice(-300));
  assert.ok(!(await page.locator('[data-action="send-supplier"][data-v="Bakeyy"]').count()), 'ordered items leave the order list');
  await page.click('[data-action="receive"]');
  assert.equal(await page.inputValue('#count'), '300', 'arrived amount starts at what was ordered');
  await page.fill('#count', '200');
  await page.fill('#r-expires', '2027-06-01');
  await fits('receive'); await shot('s8-receive');
  await page.click('[data-action="save-receive"]');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  let s1 = await st(); let box = s1.items.find((i) => i.id === '200-ml-clear-pet-dome-dessert-box-with-lid');
  assert.deepEqual([box.qty, box.ordered_at, box.counted_by], [240, null, 'Vijay'], 'delivery added on top of the 40 counted');
  console.log('order + receive ok');

  // ----- use-by -----
  await page.click('nav [data-tab="stock"]');
  await cellFor('Whipping Cream').click();
  await page.click('[data-action="list-urgent"]');
  await page.waitForFunction(() => /Not urgent/.test(document.querySelector('[data-action="list-urgent"]').textContent));
  await page.click('[data-action="list-urgent"]');
  await page.waitForFunction(() => /^Urgent$/.test(document.querySelector('[data-action="list-urgent"]').textContent.trim()));
  await page.click('[data-action="edit"]');
  const soon = new Date(Date.now() + 86400000); const iso = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}-${String(soon.getDate()).padStart(2, '0')}`;
  await page.fill('#f-expires', iso);
  await page.click('[data-action="save-item"]');
  await page.waitForSelector('[data-action="save-count"]');
  assert.ok((await page.textContent('.sheet')).includes('Use by tomorrow'));
  await page.fill('#count', '3'); await page.click('[data-action="save-count"]');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  assert.ok((await cellFor('Whipping Cream').textContent()).includes('Use by tomorrow'), 'tag on the list');
  await page.click('nav [data-tab="order"]');
  assert.ok(/Use first[\s\S]*Whipping Cream/.test(await page.textContent('.wrap')), 'use-first list');
  await shot('s9-usefirst');
  console.log('use-by ok');

  // ----- offline: count waits, then sends -----
  await page.click('nav [data-tab="stock"]');
  await page.evaluate(() => { window.__offline = true; });
  await cellFor('Milk').click(); await page.fill('#count', '6'); await page.click('[data-action="save-count"]');
  await page.waitForSelector('.banner:has-text("waiting to send")');
  assert.ok((await cellFor('Milk').textContent()).includes('6 packs'), 'shows at once');
  assert.ok(await page.locator('.banner:has-text("Offline")').count());
  await shot('s8-offline');
  await page.evaluate(() => { window.__offline = false; window.dispatchEvent(new Event('online')); });
  await page.waitForFunction(() => !document.querySelector('.banner') || ![...document.querySelectorAll('.banner')].some((b) => /waiting|Offline/.test(b.textContent)));
  s = await st();
  assert.equal(s.outbox.length, 0); assert.equal(s.items.find((i) => i.id === 'milk').qty, 6);
  console.log('offline ok');

  // ----- usage per week: last week's flour count is in the log, count again now -----
  await page.evaluate(() => {
    const m = JSON.parse(localStorage.getItem('ms-demo-moves')) || [];
    m.push(['all-purpose-flour', new Date(Date.now() - 7 * 86400000).toISOString(), 'count', 44]);
    localStorage.setItem('ms-demo-moves', JSON.stringify(m));
  });
  await page.reload(); await page.waitForSelector('#list .cell');
  await cellFor('All Purpose Flour').click();
  assert.ok((await page.textContent('.sheet')).includes('Shows after counts'), 'no usage yet');
  await page.fill('#count', '30'); await page.click('[data-action="save-count"]');
  await page.waitForFunction(() => !document.querySelector('.sheet'));
  await cellFor('All Purpose Flour').click();
  let sheet = await page.textContent('.sheet');
  assert.ok(/14 kg\s*a week/.test(sheet), 'used 14 kg in 7 days');
  assert.ok(sheet.includes('15 days'), 'lasts about 15 days');
  assert.ok(sheet.includes('32 kg'), 'suggested low covers 2 weeks delivery + 2 days');
  await fits('usage'); await shot('s10-usage');
  await page.click('[data-action="back"]');
  await page.click('nav [data-tab="order"]');
  assert.ok((await page.textContent('#app')).includes('Runs out in about 15 days'), 'on the order before it is low');
  await shot('s10b-runs-out');
  await page.click('nav [data-tab="stock"]');
  await cellFor('All Purpose Flour').click();
  await page.click('[data-action="use-suggest"]');
  await page.waitForFunction(() => /Low at 32 kg, full at 40 kg/.test(document.querySelector('.sheet').textContent));
  await page.click('[data-action="back"]');
  console.log('usage ok');

  // ----- reload keeps PIN and figures; lock clears -----
  await page.reload(); await page.waitForSelector('#list .cell');
  assert.ok((await cellFor('Butter (Premium)').textContent()).includes('3 packs'));
  s = await st(); assert.equal(s.name, 'Vijay', 'name remembered');
  assert.equal(s.items.find((i) => i.id === 'milk').counted_by, 'Vijay', 'offline count keeps the name');
  await page.click('[data-action="lock"]');
  await page.waitForSelector('#pin');
  s = await st(); assert.equal(s.pin, null); assert.equal(s.items.length, 0);
  console.log('reload + lock ok');

  console.log('errors:', errors.length ? errors : 'none');
  await browser.close();
  if (errors.length) process.exit(1);
})().catch((e) => { console.error(e); process.exit(1); });
