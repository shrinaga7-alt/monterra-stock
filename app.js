// Monterra Stock. Screens are HTML strings; taps go through data-action.
(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const LS = {
    get(k, d) { try { const v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, JSON.stringify(v)); },
  };
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const when = (iso) => { const d = new Date(iso); return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
  const ICONS = {
    box: '<path d="M21 8l-9-5-9 5 9 5 9-5zM3 8v8l9 5 9-5V8M12 13v8"/>',
    alert: '<path d="M12 3l10 18H2L12 3zM12 10v5M12 18h.01"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-4.5-4.5"/>',
    plus: '<path d="M12 5v14M5 12h14"/>',
    send: '<path d="M22 2L11 13M22 2l-7 20-4-9-9-4 20-7z"/>',
    copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 012-2h10"/>',
    wifi: '<path d="M2 2l20 20M8.5 16.5a5 5 0 017 0M5 12.5a10 10 0 015.2-2.8M19 12.5a10 10 0 00-2.6-1.9M12 20h.01"/>',
  };
  const icon = (n, c) => `<svg class="${c || 'ico'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

  let pin = LS.get('ms-pin', null);
  let items = LS.get('ms-cache', []);
  let outbox = LS.get('ms-outbox', []);
  const ui = { tab: 'stock', search: '', grp: LS.get('ms-grp', 'All'), sec: '', sheet: null, offline: false, lockMsg: '', syncedAt: LS.get('ms-synced', null) };

  const view = () => SL.applyOutbox(items, outbox);
  const find = (id) => view().find((i) => i.id === id);

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
  }

  // ---------- server ----------
  let flushing = null;
  function flush() {
    if (flushing) return flushing;
    flushing = (async () => {
      while (outbox.length && pin) {
        const o = outbox[0];
        const r = await API.count(pin, o.id, o.qty, o.at);
        if (r.error === 'offline' || r.error === 'server' || r.error === 'pin' || r.error === 'locked') { if (r.error !== 'pin') ui.offline = r.error !== 'locked'; break; }
        outbox.shift(); LS.set('ms-outbox', outbox);
      }
    })().finally(() => { flushing = null; });
    return flushing;
  }

  async function refresh() {
    if (!pin) return;
    await flush();
    const r = await API.list(pin);
    if (r.items) {
      items = r.items.map((i) => Object.assign({}, i, { qty: i.qty == null ? null : Number(i.qty), low: i.low == null ? null : Number(i.low) }));
      ui.offline = false; ui.syncedAt = new Date().toISOString();
      LS.set('ms-cache', items); LS.set('ms-synced', ui.syncedAt);
    } else if (r.error === 'pin') return lockOut('The kitchen PIN was changed. Enter the new PIN.');
    else if (r.error === 'locked') toast('Too many wrong PINs were tried. Wait 15 minutes.');
    else ui.offline = true;
    renderMain();
    if (ui.sheet && ui.sheet.type === 'item' && !find(ui.sheet.id)) closeSheet();
  }

  function lockOut(msg) {
    pin = null; items = []; LS.set('ms-pin', null); LS.set('ms-cache', null);
    ui.lockMsg = msg || ''; ui.sheet = null; $('#sheet').innerHTML = '';
    render();
  }

  // ---------- main screens ----------
  function render() {
    document.body.classList.toggle('locked', !pin);
    if (!pin) { $('#app').innerHTML = lockHtml(); setTimeout(() => $('#pin') && $('#pin').focus(), 50); return; }
    renderMain();
  }

  function lockHtml() {
    return `<form class="lock" data-form="unlock">
      <div class="eyebrow">Monterra</div>
      <div class="title">Stock</div>
      <p class="muted">Enter the kitchen PIN.${API.demo ? ' <b>Demo: 1234</b>' : ''}</p>
      <input id="pin" type="password" inputmode="numeric" autocomplete="off" maxlength="12" aria-label="Kitchen PIN">
      <div class="err" id="lock-err" role="alert">${esc(ui.lockMsg)}</div>
      <button class="btn" type="submit">Unlock</button>
    </form>`;
  }

  function renderMain() {
    if (!pin) return;
    const q = document.activeElement && document.activeElement.id === 'q' ? document.activeElement.selectionStart : null;
    const low = SL.lowItems(view()).length;
    $('#app').innerHTML = `<div class="wrap">${ui.tab === 'low' ? lowHtml() : stockHtml()}</div>
      <nav class="tabs">
        <button data-action="tab" data-tab="stock" class="${ui.tab === 'stock' ? 'on' : ''}">${icon('box')}Stock</button>
        <button data-action="tab" data-tab="low" class="${ui.tab === 'low' ? 'on' : ''}">${icon('alert')}Low${low ? `<span class="badge">${low}</span>` : ''}</button>
      </nav>`;
    if (q != null && $('#q')) { $('#q').focus(); $('#q').setSelectionRange(q, q); }
  }

  function banners() {
    const out = [];
    if (API.demo) out.push(`<div class="banner">Demo mode: figures are kept on this device only.</div>`);
    if (ui.offline) out.push(`<div class="banner">${icon('wifi', 'ico-s')} Offline. Showing the last saved list${ui.syncedAt ? ` (${when(ui.syncedAt)})` : ''}.</div>`);
    if (outbox.length) out.push(`<div class="banner">${outbox.length} count${outbox.length === 1 ? '' : 's'} waiting to send.</div>`);
    return out.length ? `<div style="display:grid;gap:8px;margin-bottom:12px">${out.join('')}</div>` : '';
  }

  function cell(i) {
    const sub = [i.brand, i.pack && `${i.pack} ${i.unit === 'pack' ? 'pack' : i.unit}`].filter(Boolean).join(' · ');
    const low = SL.isLow(i);
    return `<button class="cell${low ? ' low' : ''}" data-action="open" data-id="${esc(i.id)}">
      <div class="main"><div class="t1">${esc(i.name)}</div>${sub ? `<div class="t2">${esc(sub)}</div>` : ''}</div>
      <div class="q">${i.qty == null ? '<div class="n none">Not counted</div>' : `<div class="n">${esc(SL.amount(i, i.qty))}</div>`}
        ${low ? '<span class="tag">Low</span>' : i.pending ? '<span class="tag soft">Waiting</span>' : ''}</div>
    </button>`;
  }

  function listHtml() {
    // a search looks through every category
    const gs = SL.groups(view(), ui.search, ui.search ? {} : { grp: ui.grp, sec: ui.sec });
    if (!gs.length) return `<div class="empty">${ui.search ? `Nothing matches “${esc(ui.search)}”.` : 'No items yet.'}</div>`;
    let grp = null, out = '';
    for (const s of gs) {
      if (s.grp !== grp) {
        grp = s.grp;
        out += `<div class="grp-h"><h2>${esc(grp)}</h2>${ui.search ? '' : `<button class="pill light" data-action="count-all" data-grp="${esc(grp)}">Count all</button>`}</div>`;
      }
      out += `<div class="sec-h">${esc(s.sec)}</div><div class="group">${s.items.map(cell).join('')}</div>`;
    }
    return out;
  }

  // scroll so the list starts right under the pinned bar
  function toTop() {
    const bar = $('.stickybar');
    if (bar && window.scrollY > bar.offsetTop) window.scrollTo(0, bar.offsetTop);
    const strip = document.querySelector('#cats .chips:last-child .chip.on');
    if (strip) strip.scrollIntoView({ inline: 'center', block: 'nearest' });
  }

  function catsHtml() {
    if (ui.search) return '';
    const v = view().filter((i) => !i.deleted);
    const n = (g) => (g === 'All' ? v.length : v.filter((i) => i.grp === g).length);
    const chip = (act, val, label, on) => `<button class="chip${on ? ' on' : ''}" data-action="${act}" data-v="${esc(val)}">${esc(label)}</button>`;
    let html = `<div class="chips" style="margin-top:12px">${['All', ...SL.GROUPS].map((g) => chip('cat', g, `${g} ${n(g)}`, ui.grp === g)).join('')}</div>`;
    if (ui.grp !== 'All') {
      html += `<div class="chips" style="margin-top:8px">${chip('sec', '', 'Every section', !ui.sec)}${SL.sections(v, ui.grp).map((s) => chip('sec', s, s, ui.sec === s)).join('')}</div>`;
    }
    return html;
  }

  function stockHtml() {
    return `<div class="eyebrow">Monterra</div>
      <div class="head"><div class="title">Stock</div><button class="pill" data-action="add" style="margin-bottom:16px">${icon('plus', 'ico-s')} Add item</button></div>
      ${banners()}
      <div class="stickybar">
        <label class="search">${icon('search', 'ico-s')}<input id="q" type="search" placeholder="Search items" value="${esc(ui.search)}" autocomplete="off" aria-label="Search items"></label>
        <div id="cats">${catsHtml()}</div>
      </div>
      <div id="list">${listHtml()}</div>
      <div style="display:flex;justify-content:center;gap:8px;margin-top:28px">
        <button class="btn text small" data-action="refresh">Refresh</button>
        <button class="btn text small" data-action="lock">Lock this phone</button>
      </div>`;
  }

  function lowHtml() {
    const v = view(), low = SL.lowItems(v);
    const noLevel = v.filter((i) => i.low == null).length, notCounted = v.filter((i) => i.qty == null && i.low != null).length;
    const notes = [noLevel && `${noLevel} item${noLevel === 1 ? ' has' : 's have'} no low level, so ${noLevel === 1 ? 'it is' : 'they are'} never flagged. Tap an item to set one.`,
      notCounted && `${notCounted} item${notCounted === 1 ? ' has' : 's have'} a low level but no count yet.`].filter(Boolean);
    return `<div class="eyebrow">Monterra</div><div class="title">Running low</div>${banners()}
      ${low.length ? `${SL.GROUPS.filter((g) => low.some((i) => i.grp === g)).map((g) => `<div class="sec-h">${g}</div><div class="group">${low.filter((i) => i.grp === g).map(cell).join('')}</div>`).join('')}
        <div style="display:grid;gap:10px;margin-top:16px">
          <button class="btn" data-action="whatsapp">${icon('send')} Send on WhatsApp</button>
          <button class="btn secondary" data-action="copy">${icon('copy')} Copy list</button>
        </div>
        <div class="sec-h" style="margin-top:22px">Message preview</div><pre class="share">${esc(SL.shoppingText(v))}</pre>`
        : `<div class="empty">Nothing is running low.</div>`}
      ${notes.map((n) => `<p class="muted small" style="margin-top:14px">${esc(n)}</p>`).join('')}`;
  }

  // ---------- sheets ----------
  function openSheet(s) { ui.sheet = s; renderSheet(true); }
  function closeSheet() { ui.sheet = null; $('#sheet').innerHTML = ''; renderMain(); }

  function navbar(title, right) {
    const left = right && right.includes('>Done<') ? '' : '<button class="btn text" data-action="back">‹ Back</button>';
    return `<div class="navbar"><div class="in"><div class="side">${left}</div>
      <div class="ttl">${esc(title)}</div><div class="side r">${right || ''}</div></div></div>`;
  }

  function counter(i, value) {
    return `<div class="counter">
      <button data-action="step" data-d="-1" aria-label="One less">−</button>
      <label class="box"><input id="count" type="text" inputmode="decimal" autocomplete="off" value="${value == null ? '' : esc(value)}" placeholder="0" aria-label="Count"><span class="u">${esc(SL.amount(i, 2).replace(/^2 /, ''))}</span></label>
      <button data-action="step" data-d="1" aria-label="One more">+</button>
    </div>`;
  }

  function renderSheet(anim) {
    const s = ui.sheet;
    if (!s) { $('#sheet').innerHTML = ''; return; }
    let html = '';
    if (s.type === 'item') {
      const i = find(s.id);
      if (!i) return closeSheet();
      html = navbar(i.grp, '<button class="btn text" data-action="edit">Edit</button>') + `<div class="wrap">
        <div class="big-name">${esc(i.name)}</div>
        <div class="muted">${esc([i.brand, i.pack && `${i.pack} ${i.unit}`, i.sec].filter(Boolean).join(' · '))}</div>
        ${i.note ? `<p class="small" style="margin-top:6px">${esc(i.note)}</p>` : ''}
        ${counter(i, i.qty)}
        <p class="muted small">${i.qty == null ? 'Not counted yet.' : `Last count ${esc(SL.fmtQty(i))}${i.counted_at ? `, ${when(i.counted_at)}` : ''}${i.pending ? ' · waiting to send' : ''}.`}
          ${i.low == null ? 'No low level set.' : `Low at ${esc(SL.amount(i, i.low))}.`} ${SL.isLow(i) ? '<span class="tag">Low</span>' : ''}</p>
      </div>
      <div class="actions"><div class="wrap"><button class="btn" data-action="save-count">Save count</button></div></div>`;
    } else if (s.type === 'edit' || s.type === 'add') {
      const i = s.type === 'edit' ? find(s.id) : s.draft;
      if (!i) return closeSheet();
      const secs = [...new Set(items.filter((x) => x.grp === i.grp).map((x) => x.sec).filter(Boolean))];
      html = navbar(s.type === 'add' ? 'Add item' : 'Edit item') + `<div class="wrap" style="padding-top:16px">
        <div class="group">
          <div class="field"><label for="f-name">Name</label><input id="f-name" data-f="name" value="${esc(i.name)}" autocomplete="off" maxlength="120"></div>
          <div class="field"><label for="f-grp">Group</label><select id="f-grp" data-f="grp">${SL.GROUPS.map((g) => `<option${g === i.grp ? ' selected' : ''}>${g}</option>`).join('')}</select></div>
          <div class="field"><label for="f-sec">Section</label><input id="f-sec" data-f="sec" value="${esc(i.sec)}" list="secs" autocomplete="off" placeholder="e.g. Dairy & eggs" maxlength="60">
            <datalist id="secs">${secs.map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div>
          <div class="field"><label for="f-brand">Brand / shop</label><input id="f-brand" data-f="brand" value="${esc(i.brand)}" autocomplete="off" maxlength="80"></div>
        </div>
        <div class="sec-h">How it is counted</div>
        <div class="group">
          <div class="field"><label for="f-unit">Count in</label><select id="f-unit" data-f="unit">${SL.UNITS.map((u) => `<option${u === i.unit ? ' selected' : ''}>${u}</option>`).join('')}</select></div>
          <div class="field"><label for="f-pack">Size of one (optional)</label><input id="f-pack" data-f="pack" value="${esc(i.pack)}" placeholder="e.g. 500 g" autocomplete="off" maxlength="40"></div>
          <div class="field"><label for="f-low">Running low at (optional)</label><input id="f-low" data-f="low" value="${i.low == null ? '' : esc(i.low)}" inputmode="decimal" placeholder="e.g. 2" autocomplete="off"></div>
          ${s.type === 'add' ? `<div class="field"><label for="f-qty">How many now (optional)</label><input id="f-qty" data-f="qty" value="${esc(i.qty == null ? '' : i.qty)}" inputmode="decimal" autocomplete="off"></div>` : ''}
          <div class="field"><label for="f-note">Note (optional)</label><input id="f-note" data-f="note" value="${esc(i.note)}" placeholder="e.g. Foodcom · order 2 days ahead" autocomplete="off" maxlength="200"></div>
        </div>
        ${s.type === 'edit' ? '<button class="btn danger" data-action="delete" style="margin-top:18px">Delete item</button>' : ''}
      </div>
      <div class="actions"><div class="wrap"><button class="btn" data-action="save-item">${s.type === 'add' ? 'Add item' : 'Save'}</button></div></div>`;
    } else if (s.type === 'countall') {
      const i = find(s.ids[s.idx]);
      if (!i) { s.idx++; return s.idx >= s.ids.length ? finishCountAll() : renderSheet(); }
      html = navbar(`Count ${s.grp}`, '<button class="btn text" data-action="back">Done</button>') + `<div class="wrap">
        <div class="progress" aria-hidden="true"><i style="width:${Math.round((s.idx / s.ids.length) * 100)}%"></i></div>
        <p class="muted small" style="margin-top:10px">${s.idx + 1} of ${s.ids.length} · ${esc(i.sec)}</p>
        <div class="big-name" style="margin-top:6px">${esc(i.name)}</div>
        <div class="muted">${esc([i.brand, i.pack && `${i.pack} ${i.unit}`].filter(Boolean).join(' · '))}</div>
        ${counter(i, i.qty)}
        <p class="muted small">${i.qty == null ? 'Not counted before.' : `Last count ${esc(SL.amount(i, i.qty))}.`} Change the number if it is different, then tap Save &amp; next.</p>
      </div>
      <div class="actions"><div class="wrap"><button class="btn secondary" data-action="skip" style="flex:0 0 34%">Skip</button><button class="btn" data-action="save-next">Save &amp; next</button></div></div>`;
    }
    $('#sheet').innerHTML = `<div class="sheet${anim ? ' anim' : ''}" role="dialog" aria-modal="true">${html}</div>`;
  }

  function finishCountAll() {
    const n = ui.sheet.done;
    closeSheet();
    toast(n ? `Counted ${n} item${n === 1 ? '' : 's'}` : 'Nothing counted');
  }

  // ---------- actions ----------
  function readCount() {
    const v = SL.parseQty($('#count').value);
    if (v == null) { toast('Type a number, like 3 or 2.5'); $('#count').focus(); }
    return v;
  }

  function queueCount(id, qty) {
    outbox.push({ id, qty, at: new Date().toISOString() });
    LS.set('ms-outbox', outbox);
    refresh();
  }

  function readForm() {
    const f = {};
    document.querySelectorAll('#sheet [data-f]').forEach((el) => { f[el.dataset.f] = el.value.trim(); });
    return f;
  }

  async function saveItem() {
    const s = ui.sheet, f = readForm();
    if (!f.name) { toast('Give the item a name'); return; }
    for (const k of ['low', 'qty']) {
      if (f[k] === undefined || f[k] === '') { f[k] = null; continue; }
      f[k] = SL.parseQty(f[k]);
      if (f[k] == null) { toast(k === 'low' ? 'Running low at must be a number' : 'How many now must be a number'); return; }
    }
    let id = s.id;
    if (s.type === 'add') {
      id = SL.slug(f.name) || 'item';
      if (items.some((x) => x.id === id)) id += '-' + Date.now().toString(36).slice(-4);
    }
    const btn = $('[data-action="save-item"]'); btn.disabled = true;
    const r = await API.save(pin, Object.assign({ id }, f));
    btn.disabled = false;
    if (r.error) { toast(r.error === 'offline' || r.error === 'server' ? 'No internet. Not saved yet, try again when connected.' : r.error === 'pin' ? 'PIN changed' : 'Could not save. Check the details.'); if (r.error === 'pin') lockOut('The kitchen PIN was changed. Enter the new PIN.'); return; }
    await refresh();
    if (s.type === 'add') { ui.search = ''; closeSheet(); toast(`Added ${f.name}`); } else openSheet({ type: 'item', id });
  }

  async function act(a, el) {
    const s = ui.sheet;
    switch (a) {
      case 'tab': ui.tab = el.dataset.tab; renderMain(); window.scrollTo(0, 0); break;
      case 'open': openSheet({ type: 'item', id: el.dataset.id }); break;
      case 'cat':
        ui.grp = el.dataset.v; ui.sec = ''; LS.set('ms-grp', ui.grp);
        $('#cats').innerHTML = catsHtml(); $('#list').innerHTML = listHtml(); toTop();
        break;
      case 'sec': ui.sec = el.dataset.v; $('#cats').innerHTML = catsHtml(); $('#list').innerHTML = listHtml(); toTop(); break;
      case 'back':
        if (s && s.type === 'edit') openSheet({ type: 'item', id: s.id });
        else if (s && s.type === 'countall') finishCountAll();
        else closeSheet();
        break;
      case 'step': {
        const inp = $('#count'), v = SL.parseQty(inp.value) || 0;
        inp.value = String(Math.max(0, Math.round((v + Number(el.dataset.d)) * 100) / 100));
        break;
      }
      case 'save-count': {
        const v = readCount(); if (v == null) return;
        queueCount(s.id, v); closeSheet(); toast(ui.offline ? 'Saved on this phone. It will send when online.' : 'Count saved');
        break;
      }
      case 'count-all': {
        const ids = SL.groups(view(), '').filter((g) => g.grp === el.dataset.grp).flatMap((g) => g.items.map((i) => i.id));
        openSheet({ type: 'countall', grp: el.dataset.grp, ids, idx: 0, done: 0 });
        break;
      }
      case 'save-next': case 'skip': {
        if (a === 'save-next') { const v = readCount(); if (v == null) return; queueCount(s.ids[s.idx], v); s.done++; }
        s.idx++;
        if (s.idx >= s.ids.length) finishCountAll(); else { renderSheet(); $('#sheet .sheet').scrollTop = 0; }
        break;
      }
      case 'add': openSheet({ type: 'add', draft: { name: ui.search, grp: ui.grp === 'All' ? 'Ingredients' : ui.grp, sec: ui.sec, brand: '', unit: 'pack', pack: '', low: null, qty: null, note: '' } }); break;
      case 'edit': openSheet({ type: 'edit', id: s.id }); break;
      case 'save-item': await saveItem(); break;
      case 'delete': {
        const i = find(s.id);
        if (!confirm(`Delete ${i.name}? It disappears from every phone.`)) return;
        const r = await API.remove(pin, s.id);
        if (r.error) { toast('No internet. Not deleted, try again when connected.'); return; }
        await refresh(); closeSheet(); toast(`Deleted ${i.name}`);
        break;
      }
      case 'whatsapp': window.open('https://wa.me/?text=' + encodeURIComponent(SL.shoppingText(view())), '_blank', 'noopener'); break;
      case 'copy':
        try { await navigator.clipboard.writeText(SL.shoppingText(view())); toast('List copied'); } catch (e) { toast('Could not copy. Press and hold the preview to copy.'); }
        break;
      case 'refresh': await refresh(); toast(ui.offline ? 'Still offline' : 'Up to date'); break;
      case 'lock': if (confirm('Lock this phone? The kitchen PIN will be needed again.')) lockOut(''); break;
    }
  }

  async function unlock(value) {
    const err = $('#lock-err'), btn = $('.lock .btn');
    if (!value) { err.textContent = 'Enter the PIN'; return; }
    btn.disabled = true; err.textContent = '';
    const r = await API.list(value);
    btn.disabled = false;
    if (r.items) { pin = value; LS.set('ms-pin', pin); ui.lockMsg = ''; ui.tab = 'stock'; render(); refresh(); return; }
    err.textContent = r.error === 'pin' ? 'Wrong PIN' : r.error === 'locked' ? 'Too many wrong tries. Wait 15 minutes.' : 'No internet. Connect and try again.';
    $('#pin').select();
  }

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (el && !el.disabled) act(el.dataset.action, el);
  });
  document.addEventListener('submit', (e) => {
    e.preventDefault();
    if (e.target.dataset.form === 'unlock') unlock($('#pin').value.trim());
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'q') { ui.search = e.target.value; $('#cats').innerHTML = catsHtml(); $('#list').innerHTML = listHtml(); }
    if (e.target.dataset.f === 'grp' && ui.sheet) { /* new group: section suggestions follow */
      const d = ui.sheet.type === 'add' ? ui.sheet.draft : null;
      if (d) { Object.assign(d, readForm()); renderSheet(); }
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && e.target.id === 'count') { e.preventDefault(); const b = $('[data-action="save-next"]') || $('[data-action="save-count"]'); if (b) b.click(); }
  });
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
  setInterval(() => { if (!document.hidden && !ui.sheet) refresh(); }, 60000);

  if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
  render();
  refresh();
  window.__stock = { ui, state: () => ({ items, outbox, pin }) };
})();
