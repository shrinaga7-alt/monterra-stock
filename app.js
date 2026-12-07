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
    cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.5 12h12l2-8H6.2"/>',
    cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
    truck: '<path d="M2 6h11v10H2zM13 10h5l3 3v3h-8zM6 19a2 2 0 100-4 2 2 0 000 4zM17 19a2 2 0 100-4 2 2 0 000 4z"/>',
    wifi: '<path d="M2 2l20 20M8.5 16.5a5 5 0 017 0M5 12.5a10 10 0 015.2-2.8M19 12.5a10 10 0 00-2.6-1.9M12 20h.01"/>',
  };
  const icon = (n, c) => `<svg class="${c || 'ico'}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n]}</svg>`;

  let pin = LS.get('ms-pin', null);
  let items = LS.get('ms-cache', []);
  let perWeek = SL.usage(LS.get('ms-moves', []));
  let outbox = LS.get('ms-outbox', []);
  let name = LS.get('ms-name', '');
  const ui = { tab: 'stock', search: '', grp: LS.get('ms-grp', 'All'), sec: '', sheet: null, offline: false, lockMsg: '', syncedAt: LS.get('ms-synced', null) };

  const view = () => SL.applyOutbox(items, outbox).map((i) => (perWeek[i.id] != null ? Object.assign({}, i, { perWeek: perWeek[i.id] }) : i));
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
        const r = await API.count(pin, o.id, o.qty, o.at, o.by);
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
      const n = (v) => (v == null ? null : Number(v));
      items = r.items.map((i) => Object.assign({}, i, { qty: n(i.qty), low: n(i.low), par: n(i.par), step: n(i.step), ordered_qty: n(i.ordered_qty) }));
      ui.offline = false; ui.syncedAt = new Date().toISOString();
      perWeek = SL.usage(r.moves || []);
      LS.set('ms-cache', items); LS.set('ms-moves', r.moves || []); LS.set('ms-synced', ui.syncedAt);
    } else if (r.error === 'pin') return lockOut('The kitchen PIN was changed. Enter the new PIN.');
    else if (r.error === 'locked') toast('Too many wrong PINs were tried. Wait 15 minutes.');
    else ui.offline = true;
    renderMain();
    if (ui.sheet && ui.sheet.type === 'item' && !find(ui.sheet.id)) closeSheet();
  }

  function lockOut(msg) {
    pin = null; items = []; LS.set('ms-pin', null); LS.set('ms-cache', null); LS.set('ms-moves', null); perWeek = {};
    ui.lockMsg = msg || ''; ui.sheet = null; $('#sheet').innerHTML = '';
    render();
  }

  // ---------- main screens ----------
  function render() {
    document.body.classList.toggle('locked', !pin);
    if (!pin) { $('#app').innerHTML = lockHtml(); setTimeout(() => $('#pin') && $('#pin').focus(), 50); return; }
    if (!name) { $('#app').innerHTML = nameHtml(); setTimeout(() => $('#name') && $('#name').focus(), 50); return; }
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

  function nameHtml() {
    return `<form class="lock" data-form="name">
      <div class="eyebrow">Monterra</div>
      <div class="title">Your name</div>
      <p class="muted">So everyone can see who counted, ordered or received stock. Asked once on this phone.</p>
      <input id="name" type="text" autocomplete="given-name" maxlength="30" aria-label="Your name" style="letter-spacing:0;font-size:24px">
      <div class="err" id="name-err" role="alert"></div>
      <button class="btn" type="submit">Continue</button>
    </form>`;
  }

  function renderMain() {
    if (!pin || !name) return;
    const q = document.activeElement && document.activeElement.id === 'q' ? document.activeElement.selectionStart : null;
    const todo = SL.orderCount(view()) + SL.useFirst(view()).length;
    $('#app').innerHTML = `<div class="wrap">${ui.tab === 'order' ? orderHtml() : stockHtml()}</div>
      <nav class="tabs">
        <button data-action="tab" data-tab="stock" class="${ui.tab === 'stock' ? 'on' : ''}">${icon('box')}Stock</button>
        <button data-action="tab" data-tab="order" class="${ui.tab === 'order' ? 'on' : ''}">${icon('cart')}Order${todo ? `<span class="badge">${todo}</span>` : ''}</button>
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
        ${i.ordered_at ? '<span class="tag soft">Ordered</span>' : low ? '<span class="tag">Low</span>' : i.pending ? '<span class="tag soft">Waiting</span>' : ''}
        ${i.expires && SL.daysLeft(i.expires) <= 3 ? `<span class="tag">${esc(SL.expiryLabel(i.expires))}</span>` : ''}</div>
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
      ${SL.stocktakeDue(view()) ? `<div class="banner" style="margin-bottom:12px;justify-content:space-between"><span><b>Weekly stocktake is due.</b> Tap Count all on each category.</span></div>` : ''}
      <div class="stickybar">
        <label class="search">${icon('search', 'ico-s')}<input id="q" type="search" placeholder="Search items" value="${esc(ui.search)}" autocomplete="off" aria-label="Search items"></label>
        <div id="cats">${catsHtml()}</div>
      </div>
      <div id="list">${listHtml()}</div>
      <div style="display:grid;justify-items:center;gap:4px;margin-top:28px">
        <a class="btn secondary" href="stocktake.ics" style="text-decoration:none">${icon('cal')} Add Monday stocktake reminder to my calendar</a>
        <p class="muted small" style="margin-top:10px">On this phone: <b>${esc(name)}</b></p>
        <div style="display:flex;flex-wrap:wrap;justify-content:center;gap:4px">
          <button class="btn text small" data-action="change-name">Change name</button>
          <button class="btn text small" data-action="refresh">Refresh</button>
          <button class="btn text small" data-action="lock">Lock this phone</button>
        </div>
      </div>`;
  }

  function orderHtml() {
    const v = view(), o = SL.orderList(v), use = SL.useFirst(v);
    const notCounted = v.filter((i) => i.qty == null).length;
    const row = (i, right, sub) => `<div class="cell">
      <button class="main" data-action="open" data-id="${esc(i.id)}" style="text-align:left"><div class="t1">${esc(i.name)}</div><div class="t2">${esc(sub)}</div></button>
      ${right}</div>`;
    const urgent = SL.urgentCount(v);
    let html = `<div class="eyebrow">Monterra</div>
      <div class="head"><div class="title">Order</div><button class="pill" data-action="pick" style="margin-bottom:16px">${icon('plus', 'ico-s')} Add an item</button></div>
      ${banners()}
      ${urgent ? `<div class="banner" style="margin-bottom:12px;background:#000;color:#fff"><b>${urgent} urgent item${urgent === 1 ? '' : 's'}</b>&nbsp;· shown first below</div>` : ''}
      ${o.suppliers.length ? '<p class="muted small" style="margin:0 4px 4px">Untick anything you do not want on the order. Tap Urgent for what is needed first.</p>' : ''}`;
    if (use.length) {
      html += `<div class="sec-h">Use first</div><div class="group">${use.map((i) => row(i, `<span class="tag">${esc(SL.expiryLabel(i.expires))}</span>`,
        i.qty == null ? 'Not counted' : `${SL.amount(i, i.qty)} on the shelf`)).join('')}</div>`;
    }
    if (o.suppliers.length) {
      for (const sp of o.suppliers) {
        const on = sp.items.filter((x) => x.on).length;
        const leads = [...new Set(sp.items.map((x) => x.item.lead).filter((x) => x != null))];
        html += `<div class="grp-h"><div><h2>${esc(sp.supplier)}</h2>${leads.length === 1 ? `<div class="muted small">Delivery: ${esc(SL.leadLabel(leads[0]).toLowerCase())}</div>` : ''}</div><span class="muted small">${on} of ${sp.items.length} ticked</span></div>
          <div class="group">${sp.items.map(({ item: i, qty, on: ticked, urgent: u }) => `<div class="cell oline${ticked ? '' : ' off'}">
            <button class="tickbox${ticked ? ' on' : ''}" data-action="tick" data-id="${esc(i.id)}" role="checkbox" aria-checked="${ticked}" aria-label="On the order: ${esc(i.name)}">${ticked ? '✓' : ''}</button>
            <button class="main" data-action="open" data-id="${esc(i.id)}" style="text-align:left"><div class="t1">${esc(i.name)}</div>
              <div class="t2">${esc(i.qty == null ? 'Not counted' : `${SL.amount(i, i.qty)} left`)}${i.low != null ? ` · low at ${esc(SL.amount(i, i.low))}` : ''}</div>
              ${SL.runsOut(i) && !SL.isLow(i) ? `<div class="t2"><b>Runs out in about ${esc(dayWord(SL.daysOfStock(i)))}</b> at the usual rate</div>` : ''}
              ${i.lead >= 2 ? `<div class="t2"><b>Takes ${esc(SL.leadLabel(i.lead).toLowerCase())}</b>, order now</div>` : ''}</button>
            <div class="q"><div class="n">${esc(SL.amount(i, qty))}</div>
              ${ticked ? (i.qty === 0 && i.list !== 'urgent' ? '<span class="tag">Urgent · none left</span>'
                : `<button class="urg${u ? ' on' : ''}" data-action="urgent" data-id="${esc(i.id)}" aria-pressed="${u}">Urgent</button>`) : ''}</div>
          </div>`).join('')}</div>
          <div class="row2" style="margin-top:10px">
            <button class="btn" data-action="send-supplier" data-v="${esc(sp.supplier)}"${on ? '' : ' disabled'}>${icon('send')} WhatsApp</button>
            <button class="btn secondary" data-action="mark-ordered" data-v="${esc(sp.supplier)}"${on ? '' : ' disabled'}>Mark ordered</button>
          </div>`;
      }
      html += `<button class="btn text small" data-action="copy" style="margin:14px auto 0;display:flex">${icon('copy', 'ico-s')} Copy every order</button>`;
    } else if (!use.length) html += `<div class="empty">Nothing to order.${notCounted ? ` ${notCounted} items are not counted yet.` : ''}</div>`;
    if (o.ordered.length) {
      html += `<div class="sec-h" style="margin-top:26px">Ordered, waiting for delivery</div><div class="group">${o.ordered.map((i) => row(i,
        `<button class="pill" data-action="receive" data-id="${esc(i.id)}">${icon('truck', 'ico-s')} Received</button>`,
        `${i.ordered_qty != null ? SL.amount(i, i.ordered_qty) : ''} from ${i.supplier || 'Other'} · ${i.ordered_by ? i.ordered_by + ', ' : ''}${when(i.ordered_at)}`)).join('')}</div>`;
    }
    return html;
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

  const dayWord = (d) => { const n = Math.max(0, Math.floor(d)); return n === 1 ? '1 day' : `${n} days`; };

  // Usage per week, worked out from the last few weeks of counts and deliveries.
  function usageHtml(i) {
    if (i.perWeek == null) return `<div class="cell"><div class="main"><div class="t2">Usage</div><div class="t1 muted">Shows after counts at least 3 days apart</div></div></div>`;
    const d = SL.daysOfStock(i), sug = SL.suggestLow(i);
    return `<div class="cell"><div class="main"><div class="t2">Uses about</div><div class="t1">${esc(SL.amount(i, i.perWeek))} a week</div></div>
        ${d != null ? `<div class="q"><div class="t2">Lasts</div><div class="n">${esc(dayWord(d))}</div></div>` : ''}</div>
      ${sug != null && sug !== i.low ? `<div class="cell"><div class="main"><div class="t2">Suggested low level</div>
        <div class="t1">${esc(SL.amount(i, sug))}${i.low != null ? ` <span class="muted small">now ${esc(SL.amount(i, i.low))}</span>` : ''}</div></div>
        <button class="pill" data-action="use-suggest">Use this</button></div>` : ''}`;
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
        <p class="muted small">${i.qty == null ? 'Not counted yet.' : `Last count ${esc(SL.fmtQty(i))}${i.counted_by ? ` by ${esc(i.counted_by)}` : ''}${i.counted_at ? `, ${when(i.counted_at)}` : ''}${i.pending ? ' · waiting to send' : ''}.`}
          ${i.low == null ? 'No low level set.' : `Low at ${esc(SL.amount(i, i.low))}${i.par != null ? `, full at ${esc(SL.amount(i, i.par))}` : ''}.`} ${SL.isLow(i) ? '<span class="tag">Low</span>' : ''}</p>
        <div class="group" style="margin-top:16px">
          <div class="cell"><div class="main"><div class="t2">Bought from</div><div class="t1">${esc(i.supplier || 'Not set')}</div></div>
            ${i.lead != null ? `<div class="q"><div class="t2">Delivery</div><div class="n">${esc(SL.leadLabel(i.lead))}</div></div>` : ''}</div>
          ${usageHtml(i)}
          ${i.expires ? `<div class="cell"><div class="main"><div class="t2">Use by</div><div class="t1">${esc(SL.expiryLabel(i.expires))}</div></div></div>` : ''}
          ${i.ordered_at ? `<div class="cell"><div class="main"><div class="t2">Ordered${i.ordered_by ? ` by ${esc(i.ordered_by)}` : ''}, ${when(i.ordered_at)}</div>
              <div class="t1">${i.ordered_qty != null ? esc(SL.amount(i, i.ordered_qty)) : 'On order'}</div></div>
            <button class="pill" data-action="receive" data-id="${esc(i.id)}">${icon('truck', 'ico-s')} Received</button></div>
            <button class="btn text small" data-action="unorder" style="margin:4px auto 0;display:flex">Cancel order</button>` : ''}
        </div>
        ${i.ordered_at ? '' : `<div class="row2" style="margin-top:14px">
          ${SL.onList(i) ? `<button class="btn secondary" data-action="list-off">Take off shopping list</button>` : `<button class="btn secondary" data-action="list-on">${icon('cart', 'ico-s')} Add to shopping list</button>`}
          <button class="btn secondary${SL.isUrgent(i) ? ' urgent-on' : ''}" data-action="list-urgent">${SL.isUrgent(i) && i.list === 'urgent' ? 'Not urgent' : 'Urgent'}</button>
        </div>`}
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
          <div class="field"><label for="f-brand">Brand</label><input id="f-brand" data-f="brand" value="${esc(i.brand)}" autocomplete="off" maxlength="80"></div>
          <div class="field"><label for="f-supplier">Bought from</label><input id="f-supplier" data-f="supplier" value="${esc(i.supplier || '')}" list="sups" autocomplete="off" placeholder="e.g. Foodcom, Blinkit" maxlength="60">
            <datalist id="sups">${[...new Set(items.map((x) => x.supplier).filter(Boolean))].sort().map((x) => `<option value="${esc(x)}">`).join('')}</datalist></div>
        </div>
        <div class="sec-h">How it is counted</div>
        <div class="group">
          <div class="field"><label for="f-unit">Count in</label><select id="f-unit" data-f="unit">${SL.UNITS.map((u) => `<option${u === i.unit ? ' selected' : ''}>${u}</option>`).join('')}</select></div>
          <div class="field"><label for="f-pack">Size of one (optional)</label><input id="f-pack" data-f="pack" value="${esc(i.pack)}" placeholder="e.g. 500 g" autocomplete="off" maxlength="40"></div>
          <div class="field"><label for="f-low">Running low at (optional)</label><input id="f-low" data-f="low" value="${i.low == null ? '' : esc(i.low)}" inputmode="decimal" placeholder="e.g. 2" autocomplete="off"></div>
          <div class="field"><label for="f-par">Full at: order back up to (optional)</label><input id="f-par" data-f="par" value="${i.par == null ? '' : esc(i.par)}" inputmode="decimal" placeholder="e.g. 6" autocomplete="off"></div>
          <div class="field"><label for="f-step">Order in lots of (optional)</label><input id="f-step" data-f="step" value="${i.step == null ? '' : esc(i.step)}" inputmode="decimal" placeholder="e.g. 100 for a box of 100" autocomplete="off"></div>
          <div class="field"><label for="f-lead">Delivery takes, in days (0 = same day)</label><input id="f-lead" data-f="lead" value="${i.lead == null ? '' : esc(i.lead)}" inputmode="numeric" placeholder="e.g. 2" autocomplete="off"></div>
          <div class="field"><label for="f-expires">Use by (optional)</label><input id="f-expires" data-f="expires" type="date" value="${esc(i.expires || '')}"></div>
          ${s.type === 'add' ? `<div class="field"><label for="f-qty">How many now (optional)</label><input id="f-qty" data-f="qty" value="${esc(i.qty == null ? '' : i.qty)}" inputmode="decimal" autocomplete="off"></div>` : ''}
          <div class="field"><label for="f-note">Note (optional)</label><input id="f-note" data-f="note" value="${esc(i.note)}" placeholder="e.g. Foodcom · order 2 days ahead" autocomplete="off" maxlength="200"></div>
        </div>
        ${s.type === 'edit' ? '<button class="btn danger" data-action="delete" style="margin-top:18px">Delete item</button>' : ''}
      </div>
      <div class="actions"><div class="wrap"><button class="btn" data-action="save-item">${s.type === 'add' ? 'Add item' : 'Save'}</button></div></div>`;
    } else if (s.type === 'pick') {
      const q = (s.q || '').trim().toLowerCase();
      const pickable = SL.ordered(view()).filter((i) => !SL.onList(i) && !i.ordered_at && (!q || [i.name, i.brand, i.supplier].some((x) => (x || '').toLowerCase().includes(q))));
      html = navbar('Add to shopping list') + `<div class="wrap" style="padding-top:12px">
        <label class="search">${icon('search', 'ico-s')}<input id="pick-q" type="search" placeholder="Search items" value="${esc(s.q || '')}" autocomplete="off" aria-label="Search items"></label>
        <div id="pick-list" style="margin-top:12px">${pickHtml(pickable)}</div>
      </div>`;
    } else if (s.type === 'receive') {
      const i = find(s.id);
      if (!i) return closeSheet();
      html = navbar('Delivery received') + `<div class="wrap">
        <div class="big-name">${esc(i.name)}</div>
        <div class="muted">${esc([i.supplier, i.pack && `${i.pack} ${i.unit}`].filter(Boolean).join(' · '))}</div>
        <p class="small" style="margin-top:14px"><b>How many arrived?</b> This is added to what is already on the shelf (${i.qty == null ? 'not counted' : esc(SL.amount(i, i.qty))}).</p>
        ${counter(i, i.ordered_qty != null ? i.ordered_qty : SL.orderQty(i))}
        <div class="group" style="margin-top:10px"><div class="field"><label for="r-expires">Use by (optional)</label><input id="r-expires" type="date" value="${esc(i.expires || '')}"></div></div>
      </div>
      <div class="actions"><div class="wrap"><button class="btn" data-action="save-receive">Add to stock</button></div></div>`;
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

  function pickHtml(list) {
    if (!list.length) return '<div class="empty">Nothing else to add.</div>';
    return `<div class="group">${list.slice(0, 60).map((i) => `<button class="cell" data-action="pick-add" data-id="${esc(i.id)}">
      <div class="main"><div class="t1">${esc(i.name)}</div><div class="t2">${esc([i.supplier, i.qty == null ? 'not counted' : `${SL.amount(i, i.qty)} left`].filter(Boolean).join(' · '))}</div></div>
      <span class="pill light">${icon('plus', 'ico-s')} Add</span></button>`).join('')}</div>
      ${list.length > 60 ? '<p class="muted small" style="margin-top:10px">Search to find more.</p>' : ''}`;
  }

  async function mark(id, value) {
    const r = await API.mark(pin, id, value);
    if (r.error) { toast('No internet. Try again when connected.'); return false; }
    await refresh();
    if (ui.sheet && ui.sheet.type === 'item') renderSheet();
    return true;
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
    outbox.push({ id, qty, at: new Date().toISOString(), by: name });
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
    const LABEL = { low: 'Running low at', qty: 'How many now', par: 'Full at', step: 'Order in lots of', lead: 'Delivery takes' };
    for (const k of Object.keys(LABEL)) {
      if (f[k] === undefined || f[k] === '') { f[k] = null; continue; }
      f[k] = SL.parseQty(f[k]);
      if (f[k] == null || (k === 'step' && f[k] === 0)) { toast(`${LABEL[k]} must be a number`); return; }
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
      case 'send-supplier': {
        const sp = SL.orderList(view()).suppliers.find((x) => x.supplier === el.dataset.v);
        if (sp) window.open('https://wa.me/?text=' + encodeURIComponent(SL.orderText(sp)), '_blank', 'noopener');
        break;
      }
      case 'mark-ordered': {
        const sp = SL.orderList(view()).suppliers.find((x) => x.supplier === el.dataset.v);
        if (!sp) break;
        const on = sp.items.filter((x) => x.on);
        if (!on.length) break;
        const r = await API.order(pin, on.map((x) => ({ id: x.item.id, qty: x.qty })), name);
        if (r.error) { toast('No internet. Not marked, try again when connected.'); break; }
        await refresh(); toast(`${sp.supplier}: ${on.length} item${on.length === 1 ? '' : 's'} marked as ordered`);
        break;
      }
      case 'unorder': {
        const r = await API.unorder(pin, s.id);
        if (r.error) { toast('No internet. Try again when connected.'); break; }
        await refresh(); renderSheet(); toast('Order cancelled');
        break;
      }
      case 'receive': openSheet({ type: 'receive', id: el.dataset.id }); break;
      case 'tick': {
        const i = find(el.dataset.id);
        // unticking a low item keeps it visible (skip); an item added by hand just comes off
        await mark(i.id, SL.onList(i) ? (SL.due(i) ? 'skip' : '') : '');
        break;
      }
      case 'urgent': { const i = find(el.dataset.id); await mark(i.id, i.list === 'urgent' ? '' : 'urgent'); break; }
      case 'list-on': { const i = find(s.id); if (await mark(i.id, SL.due(i) ? '' : 'add')) toast('Added to the shopping list'); break; }
      case 'list-off': { const i = find(s.id); if (await mark(i.id, SL.due(i) ? 'skip' : '')) toast('Taken off the shopping list'); break; }
      case 'list-urgent': { const i = find(s.id); if (await mark(i.id, i.list === 'urgent' ? '' : 'urgent')) toast(i.list === 'urgent' ? 'No longer urgent' : 'Marked urgent'); break; }
      case 'pick': openSheet({ type: 'pick', q: '' }); break;
      case 'use-suggest': {
        const i = find(s.id), low = SL.suggestLow(i);
        const keep = ['name', 'grp', 'sec', 'brand', 'unit', 'pack', 'note', 'supplier', 'par', 'step', 'expires', 'lead'];
        const f = Object.fromEntries(keep.map((k) => [k, i[k] == null ? '' : i[k]]));
        // full level stays above the new low level
        if (i.par != null && i.par <= low) f.par = low * 2;
        const r = await API.save(pin, Object.assign({ id: i.id, low }, f));
        if (r.error) { toast('No internet. Try again when connected.'); break; }
        await refresh(); renderSheet(); toast(`Low level set to ${SL.amount(i, low)}`);
        break;
      }
      case 'pick-add': {
        const i = find(el.dataset.id);
        if (await mark(i.id, SL.due(i) ? '' : 'add')) { toast(`Added ${i.name}`); renderSheet(); }
        break;
      }
      case 'save-receive': {
        const v = readCount(); if (v == null) return;
        if (!(v > 0)) { toast('Type how many arrived'); return; }
        const i = find(s.id), r = await API.receive(pin, s.id, v, name, $('#r-expires').value || null);
        if (r.error) { toast('No internet. Not saved yet, try again when connected.'); return; }
        await refresh(); closeSheet(); toast(`Added ${SL.amount(i, v)} of ${i.name}`);
        break;
      }
      case 'copy': {
        const text = SL.orderList(view()).suppliers.map((sp) => SL.orderText(sp)).join('\n\n');
        try { await navigator.clipboard.writeText(text); toast('Orders copied'); } catch (e) { toast('Could not copy on this phone'); }
        break;
      }
      case 'change-name': name = ''; LS.set('ms-name', null); render(); break;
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
    if (e.target.dataset.form === 'name') {
      const v = $('#name').value.trim().replace(/\s+/g, ' ');
      if (!v) { $('#name-err').textContent = 'Type your name'; return; }
      name = v.slice(0, 30); LS.set('ms-name', name); render(); refresh();
    }
  });
  document.addEventListener('input', (e) => {
    if (e.target.id === 'pick-q' && ui.sheet) {
      ui.sheet.q = e.target.value;
      const q = ui.sheet.q.trim().toLowerCase();
      $('#pick-list').innerHTML = pickHtml(SL.ordered(view()).filter((i) => !SL.onList(i) && !i.ordered_at && (!q || [i.name, i.brand, i.supplier].some((x) => (x || '').toLowerCase().includes(q)))));
    }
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
  window.__stock = { ui, state: () => ({ items, outbox, pin, name }) };
})();
