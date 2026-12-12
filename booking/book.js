/* Eagles Crest: the Book page (book.html).

   Every date, price and hold comes from the Bookings & Bridges booking engine:
     boot    the room types, the plan sold online (Room only) and the policy
     search  how many rooms of each type are free on the dates, and why a type is not
     price   the exact total for a way of staying, and the part to pay now
     cart    holds the rooms for 30 minutes and returns a token; the guest then pays on
             pay.html?t=<token> (booking/pay.js)
     quote   "Email me this price": no hold, the price is emailed and kept as a lead
     watch   "Tell me if these dates open up", when nothing is free

   The Full Cottage is a set of all four rooms in the engine. Holding or booking it takes
   every room, and any one room taken makes it unavailable; `search` already says so.

   A group can take one room or several. The page lays the group out room by room (an
   adult in every room, family suites filled to four first, then the deluxe rooms, then a
   fifth guest in a suite on an extra mattress), and asks the engine to price each way
   that fits. Cheapest first. Children under 5 go to the engine as `infants`: free, no bed. */
(() => {
  'use strict';

  const B = window.ECBook;
  const CFG = window.EC || {};
  const root = document.querySelector('[data-book]');
  if (!root || !B) return;

  const { iso, nice, short, plural, money, esc, nightsBetween } = B;
  const $ = (s, c) => (c || root).querySelector(s);
  const $$ = (s, c) => Array.from((c || root).querySelectorAll(s));
  const track = (ev, params) => { try { if (window.gtag) window.gtag('event', ev, params || {}); } catch (e) { /* no analytics */ } };
  const looksEmail = (v) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
  const ROOM = (code) => (CFG.rooms || {})[code] || {};

  const form = $('form.bk');
  const f = form.elements;
  const hintEl = $('[data-hint]');
  const optsEl = $('[data-options]');
  const offEl = $('[data-off]');
  const sideEl = $('[data-side]');
  const errBox = $('[data-error]');
  const watchBox = $('[data-watch]');
  const quoteBox = $('[data-quote-box]');
  const prefBox = $('[data-pref]');
  const submit = $('.bk__submit');
  const bar = document.querySelector('[data-mbar]');

  const state = {
    start: null, end: null, adults: 2, kids: 0,
    cats: {}, order: [], plan: null, policy: {}, consent: null,
    avail: null, why: {},
    options: [], picked: null, wanted: null,
    seq: 0, ready: false, sending: false, bootFailed: false,
  };
  const q = new URLSearchParams(location.search);
  state.wanted = q.get('stay');
  const wantedPref = q.get('pref');

  const nights = () => (state.start && state.end ? nightsBetween(state.start, state.end) : 0);
  const say = (text, bad) => { hintEl.innerHTML = text; hintEl.classList.toggle('is-error', !!bad); hintEl.hidden = !text; };
  const pickedOpt = () => state.options.find((o) => o.key === state.picked && o.priced && !o.priced.failed) || null;
  const nameOf = (code) => ROOM(code).name || (state.cats[code] || {}).name || code;
  const waLink = (text) => 'https://wa.me/' + (CFG.whatsapp || '') + '?text=' + encodeURIComponent(text);

  /* ---------------------------------------------------------------- steps */
  const steps = $$('[data-steps] li');
  function setStep(k) {
    steps.forEach((li, i) => {
      li.classList.toggle('is-done', i < k - 1);
      li.classList.toggle('is-current', i === k - 1);
      if (i === k - 1) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
  }

  /* ---------------------------------------------- the ways a group can stay */
  // single rooms that are free, and sets (the cottage), from the last search
  function layouts() {
    const singles = [];
    const sets = [];
    state.order.forEach((code) => {
      const c = state.cats[code];
      const free = state.avail && state.avail[code] ? +state.avail[code].free || 0 : 0;
      if (!free) return;
      const cap = +c.max_occupancy || ROOM(code).cap || 2;
      const base = +c.base_occupancy || ROOM(code).base || cap;
      if (c.is_composite) sets.push({ code, cap, base, rooms: (c.consumes || []).reduce((n, x) => n + (+x.count || 0), 0) || 1 });
      else singles.push({ code, cap, base, free: Math.min(free, 3) });
    });
    const kidsIn = (code) => ROOM(code).kids || 2;
    const out = [];

    // every count of each single type, 0..free
    const counts = [];
    (function walk(i, acc) {
      if (i === singles.length) { counts.push(acc.slice()); return; }
      for (let n = 0; n <= singles[i].free; n++) { acc.push(n); walk(i + 1, acc); acc.pop(); }
    })(0, []);
    const fits = (cnt) => {
      const rooms = cnt.reduce((a, b) => a + b, 0);
      if (!rooms || rooms > state.adults) return false;
      const cap = cnt.reduce((a, n, i) => a + n * singles[i].cap, 0);
      return cap >= state.adults && cnt.reduce((a, n, i) => a + n * kidsIn(singles[i].code), 0) >= state.kids;
    };
    // the same rooms as a set: the set is offered instead (it is the better price)
    const isWholeSet = (cnt) => sets.some((st) => {
      const c = state.cats[st.code];
      const need = {};
      (c.consumes || []).forEach((x) => { need[x.code] = +x.count; });
      return singles.every((sg, i) => (need[sg.code] || 0) === cnt[i]) && Object.keys(need).every((k) => singles.some((sg) => sg.code === k));
    });
    counts.forEach((cnt) => {
      if (!fits(cnt) || isWholeSet(cnt)) return;
      // no room the group does not need: take any one away and it must stop fitting
      const rooms = cnt.reduce((a, b) => a + b, 0);
      if (rooms > 1 && cnt.some((n, i) => n > 0 && fits(cnt.map((m, j) => (j === i ? m - 1 : m))))) return;
      const list = [];
      cnt.forEach((n, i) => { for (let k = 0; k < n; k++) list.push(singles[i]); });
      list.sort((a, b) => b.base - a.base);
      const lay = list.map((r) => ({ code: r.code, cap: r.cap, base: r.base, adults: 1, infants: 0 }));
      let left = state.adults - lay.length;
      lay.forEach((r) => { const m = Math.min(left, r.base - r.adults); r.adults += m; left -= m; });
      lay.forEach((r) => { const m = Math.min(left, r.cap - r.adults); r.adults += m; left -= m; });
      if (left > 0) return;
      let kids = state.kids;
      for (let round = 0; kids > 0 && round < 8; round++) lay.forEach((r) => { if (kids > 0 && r.infants < kidsIn(r.code)) { r.infants++; kids--; } });
      out.push({ key: lay.map((r) => r.code).sort().join('+'), rooms: lay });
    });
    sets.forEach((st) => {
      if (state.adults > st.cap || state.kids > kidsIn(st.code)) return;
      out.push({ key: st.code, rooms: [{ code: st.code, cap: st.cap, base: st.base, adults: state.adults, infants: state.kids }], set: true });
    });
    return out;
  }

  function label(o) {
    const n = {};
    o.rooms.forEach((r) => { n[r.code] = (n[r.code] || 0) + 1; });
    const parts = Object.keys(n).sort((a, b) => (ROOM(b).base || 0) - (ROOM(a).base || 0))
      .map((code) => (n[code] > 1 ? n[code] + ' ' + nameOf(code).replace(/Suite$/, 'Suites').replace(/Room$/, 'Rooms') : nameOf(code)));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : parts[0];
  }
  function sleeps(o) {
    return o.rooms.map((r) => {
      const who = plural(r.adults, 'adult') + (r.infants ? ', ' + plural(r.infants, 'child', 'children') + ' under 5' : '');
      const extra = r.adults > r.base && !o.set ? ' (one on an extra mattress)' : '';
      return (o.rooms.length > 1 ? nameOf(r.code) + ': ' : '') + who + extra;
    }).join('<br>');
  }
  const roomsBody = (o) => o.rooms.map((r) => {
    const x = { category_id: state.cats[r.code].category_id, adults: r.adults, children: 0, infants: r.infants };
    if (state.plan) x.plan = state.plan;
    return x;
  });
  const selection = (o) => ({ check_in: iso(state.start), check_out: iso(state.end), rooms: roomsBody(o) });

  /* ---------------------------------------------- search, then price each way */
  function refresh() {
    const seq = ++state.seq;
    state.avail = null; state.why = {}; state.options = [];
    watchBox.hidden = true;
    errBox.hidden = true;
    if (!state.ready) { render(); return; }
    if (!nights()) { say('Choose your dates to see what is free and the price.'); render(); return; }
    say('Checking ' + plural(nights(), 'night') + ', ' + short(state.start) + ' to ' + short(state.end) + '…');
    render(true);
    const body = { check_in: iso(state.start), check_out: iso(state.end), adults: 1, children: 0 };
    if (state.plan) body.plan = state.plan;
    B.call('search', body).then((r) => {
      if (seq !== state.seq) return;
      if (r.failed) { say(esc(r.error || B.NO_SIGNAL) + ' ' + reachHtml('Please try again, or'), true); render(); return; }
      state.avail = {};
      (r.results || []).forEach((x) => { state.avail[x.code] = x; });
      const byId = {};
      state.order.forEach((c) => { byId[state.cats[c].category_id] = c; });
      (r.unavailable || []).forEach((u) => { if (u && u.reason && byId[u.category_id]) state.why[byId[u.category_id]] = u.reason; });
      state.options = layouts().map((o) => Object.assign(o, { label: label(o), priced: null }));
      if (!state.options.length) { render(); explainNone(); return; }
      say('');
      render(true);
      Promise.all(state.options.map((o) => B.call('price', selection(o)).then((p) => { o.priced = p; }))).then(() => {
        if (seq !== state.seq) return;
        state.options = state.options.filter((o) => o.priced && !o.priced.failed).concat(state.options.filter((o) => !o.priced || o.priced.failed));
        state.options.sort((a, b) => (a.priced.failed ? 1e12 : +a.priced.total) - (b.priced.failed ? 1e12 : +b.priced.total));
        // rooms that together cost as much as the whole cottage are not worth offering
        const setPrice = Math.min.apply(null, state.options.filter((o) => o.set && !o.priced.failed).map((o) => +o.priced.total).concat([Infinity]));
        state.options = state.options.filter((o) => o.set || o.priced.failed || +o.priced.total < setPrice);
        choose();
        render();
        const ok = state.options.filter((o) => !o.priced.failed);
        if (!ok.length) say(esc(state.options[0].priced.error || B.NO_SIGNAL), true);
        track('view_item_list', { item_list_name: 'stays', nights: nights(), adults: state.adults, children: state.kids, options: ok.length });
      });
    });
  }

  // pick the guest's choice if it still works; else what a link asked for; else the cheapest
  function choose() {
    const ok = state.options.filter((o) => !o.priced.failed);
    if (ok.some((o) => o.key === state.picked)) return;
    const was = state.picked;
    let next = null;
    if (state.wanted) next = ok.find((o) => o.key === state.wanted) || ok.find((o) => o.rooms.some((r) => r.code === state.wanted));
    next = next || ok[0] || null;
    state.picked = next ? next.key : null;
    if (was && next && was !== next.key) say('Your earlier choice does not fit these dates or this group, so we chose ' + esc(next.label) + '.');
  }

  function explainNone() {
    const rule = Object.keys(state.why).map((c) => state.why[c])[0];
    const anyFree = state.avail && Object.keys(state.avail).some((c) => +state.avail[c].free > 0);
    if (rule && !anyFree) { say('A stay starting on ' + esc(nice(state.start)) + ' ' + esc(rule.replace(/ from that day$/, '')) + '. Please choose other dates.', true); return; }
    if (anyFree) say('What is free on these dates does not fit ' + esc(B.guestsLabel(state.adults, state.kids)) + '. Try other dates, fewer guests, or ' + reachHtml('') , true);
    else say('Nothing is free on all of these nights. Try other dates, or ask us to tell you if they open up.', true);
    watchBox.hidden = false;
    track('booking_sold_out', { nights: nights(), adults: state.adults });
  }
  const reachHtml = (lead) => (lead ? lead + ' ' : '') + '<a href="' + waLink('Hello, I would like to book a stay at Eagles Crest.') + '" target="_blank" rel="noopener">WhatsApp us</a>.';

  /* ---------------------------------------------------------------- drawing */
  function optionHtml(o) {
    const p = o.priced;
    const n = nights();
    const first = o.rooms[0].code;
    const r = ROOM(first);
    const sel = o.key === state.picked;
    const lines = (o.rooms.length === 1 ? (r.lines || []) : []).map((l) => '<li>' + esc(l) + '</li>').join('');
    let price = '<span class="bk__price is-wait">Getting the price…</span>';
    if (p && p.failed) price = '<span class="bk__price is-off">' + esc(p.error || 'Not available') + '</span>';
    else if (p) {
      const extra = (p.lines || []).reduce((a, l) => a + (+l.extra_adults || 0), 0);
      price = '<span class="bk__price"><b>' + money(p.total) + '</b> for ' + plural(n, 'night') +
        '<small>' + money(+p.total / n) + ' a night' + (extra ? ', extra mattress included' : '') + '</small></span>';
    }
    const disabled = !p || p.failed;
    return '<label class="bk__opt' + (sel ? ' is-picked' : '') + (disabled ? ' is-off' : '') + '">' +
      '<input type="radio" name="stay" value="' + esc(o.key) + '"' + (sel ? ' checked' : '') + (disabled ? ' disabled' : '') + '>' +
      '<img src="' + esc(r.img || 'images/booking/cottage.jpg') + '" alt="" width="300" height="200" loading="lazy">' +
      '<span class="bk__optbody"><span class="bk__optname">' + esc(o.label) + (o.set ? ' <em class="bk__tag">Only on our website</em>' : '') + '</span>' +
      '<span class="bk__sleeps">' + sleeps(o) + '</span>' + (lines ? '<ul class="bk__lines">' + lines + '</ul>' : '') + price + '</span>' +
      '<span class="bk__radio" aria-hidden="true"></span></label>';
  }

  function staticOptions() {
    // before dates: what each room type is, from the engine's base price
    return state.order.map((code) => {
      const c = state.cats[code];
      const r = ROOM(code);
      return '<div class="bk__opt is-static"><img src="' + esc(r.img || 'images/booking/cottage.jpg') + '" alt="" width="300" height="200" loading="lazy">' +
        '<span class="bk__optbody"><span class="bk__optname">' + esc(nameOf(code)) + (c.is_composite ? ' <em class="bk__tag">Only on our website</em>' : '') + '</span>' +
        '<span class="bk__sleeps">' + esc(c.sleeps ? 'Sleeps ' + c.sleeps.toLowerCase() : '') + '</span>' +
        '<ul class="bk__lines">' + (r.lines || []).map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
        '</span></div>';
    }).join('');
  }

  function offHtml() {
    // room types not free on the dates, so the guest knows why the cottage is missing
    if (!state.avail) return '';
    const off = state.order.filter((code) => !(state.avail[code] && +state.avail[code].free > 0));
    if (!off.length) return '';
    return '<p class="bk__offhead">Not free on your dates</p><ul>' + off.map((code) => {
      const why = state.why[code] ? B.esc(state.why[code].replace(/^./, (x) => x.toUpperCase())) : state.cats[code].is_composite ? 'One or more of its rooms is booked' : 'Booked';
      return '<li><b>' + esc(nameOf(code)) + '</b> ' + why + '</li>';
    }).join('') + '</ul>';
  }

  function render(loading) {
    const n = nights();
    if (!state.ready) optsEl.innerHTML = state.bootFailed ? '' : '<p class="bk__wait">Loading the rooms…</p>';
    else if (!n) optsEl.innerHTML = staticOptions();
    else if (loading && !state.options.length) optsEl.innerHTML = '<p class="bk__wait">Checking the calendar…</p>';
    else optsEl.innerHTML = state.options.map(optionHtml).join('');
    offEl.innerHTML = n ? offHtml() : '';
    offEl.hidden = !offEl.innerHTML;
    drawPref();
    drawSide();
    const o = pickedOpt();
    setStep(!n ? 1 : !o ? 2 : 3);
    if (!state.sending) submit.querySelector('span').textContent = o ? 'Reserve and pay ' + money(o.priced.deposit) : 'Reserve and pay';
    if (quoteBox) quoteBox.hidden = !o || state.policy.quotes === false;
    drawBar();
  }

  function drawPref() {
    const o = pickedOpt();
    const suites = o ? o.rooms.filter((r) => r.code === 'FAMILY-SUITE').length : 0;
    prefBox.hidden = suites !== 1;
    if (!prefBox.hidden && !prefBox.dataset.drawn) {
      prefBox.dataset.drawn = '1';
      $('[data-pref-list]').innerHTML = (CFG.suitePrefs || []).map((p) =>
        '<label><input type="radio" name="pref" value="' + esc(p.id) + '"' + (wantedPref === p.id ? ' checked' : '') + '><span><b>' + esc(p.label) + '</b> ' + esc(p.note) + '</span></label>').join('') +
        '<label><input type="radio" name="pref" value=""' + (!wantedPref ? ' checked' : '') + '><span><b>No preference</b></span></label>';
    }
  }

  function drawSide() {
    const n = nights();
    const o = pickedOpt();
    const p = o && o.priced;
    const rows = [];
    rows.push('<div><dt>Arrival</dt><dd>' + (state.start ? esc(nice(state.start)) + '<small>from ' + esc(state.policy.check_in_time || '1:00 PM') + '</small>' : 'Choose a date') + '</dd></div>');
    rows.push('<div><dt>Departure</dt><dd>' + (state.end ? esc(nice(state.end)) + '<small>by ' + esc(state.policy.check_out_time || '11:00 AM') + '</small>' : 'Choose a date') + '</dd></div>');
    rows.push('<div><dt>Guests</dt><dd>' + esc(B.guestsLabel(state.adults, state.kids)) + '</dd></div>');
    let money_ = '';
    if (p) {
      const lines = (p.lines || []).map((l) => {
        const extra = +l.extra_adults ? 'includes an extra mattress, ' + money((+l.extra_adults) * (+(state.cats[l.code] || {}).extra_adult_rate || 0)) + ' a night' : '';
        return '<div><dt>' + esc(nameOf(l.code)) + '<small>' + plural(+l.nights, 'night') + ' × ' + money(l.rate_per_night) + (extra ? '<br>' + esc(extra) : '') + '</small></dt><dd>' + money(l.total) + '</dd></div>';
      }).join('');
      const bal = Math.max(0, +p.total - +p.deposit);
      money_ = '<dl class="bk__sum bk__sum--money">' + lines +
        (+p.discount ? '<div><dt>Discount</dt><dd>− ' + money(p.discount) + '</dd></div>' : '') +
        '<div class="bk__total"><dt>Total</dt><dd>' + money(p.total) + '</dd></div>' +
        '<div class="bk__now"><dt>Pay now' + (p.deposit_pct ? ' (' + esc(p.deposit_pct) + '%)' : '') + '</dt><dd>' + money(p.deposit) + '</dd></div>' +
        (bal > 0.5 ? '<div><dt>At check-in</dt><dd>' + money(bal) + '</dd></div>' : '') +
        '</dl><p class="bk__fine">Room only. No taxes or booking fees are added. Meals are ordered at the property.</p>';
    } else if (n && state.options.length) money_ = '<p class="bk__fine">Choose a way to stay to see the total.</p>';
    sideEl.innerHTML = '<p class="bk__sidehead">' + (o ? esc(o.label) : 'Your stay') + '</p>' +
      (o ? '<p class="bk__sidesleeps">' + sleeps(o) + '</p>' : '') +
      '<dl class="bk__sum">' + rows.join('') + '</dl>' + money_ +
      (state.policy.cancellation ? '<p class="bk__fine"><b>Cancellation.</b> ' + esc(state.policy.cancellation) + '</p>' : '');
  }

  // the phone's bar at the foot of the page
  function drawBar() {
    if (!bar) return;
    const o = pickedOpt();
    const t = bar.querySelector('[data-mbar-text]');
    const b = bar.querySelector('button');
    if (!nights()) { t.innerHTML = '<b>Choose your dates</b>'; b.textContent = 'Dates'; return; }
    if (!o) { t.innerHTML = '<b>' + plural(nights(), 'night') + '</b>' + esc(B.guestsLabel(state.adults, state.kids)); b.textContent = 'Choose'; return; }
    t.innerHTML = '<b>' + money(o.priced.total) + '</b>Pay ' + money(o.priced.deposit) + ' now';
    b.textContent = state.sending ? 'Holding…' : 'Reserve';
  }
  if (bar) bar.querySelector('button').addEventListener('click', () => {
    if (!nights()) { $('#dates').scrollIntoView({ behavior: 'smooth', block: 'start' }); picker.open('cal'); return; }
    if (!pickedOpt()) { $('#stay').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const det = $('#details');
    if (det.getBoundingClientRect().top > innerHeight * 0.5) { det.scrollIntoView({ behavior: 'smooth', block: 'start' }); setTimeout(() => f.name.focus({ preventScroll: true }), 500); return; }
    form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
  });

  optsEl.addEventListener('change', (e) => {
    if (e.target.name !== 'stay') return;
    state.picked = e.target.value;
    state.wanted = null;
    render();
    const o = pickedOpt();
    if (o) track('select_item', { item_list_name: 'stays', items: [{ item_id: o.key, item_name: o.label, price: +o.priced.total }] });
  });

  /* ---------------------------------------------------------------- the picker */
  let again = null;
  const picker = B.Picker($('[data-picker]'), {
    scrollPanel: true,
    onChange: (v) => {
      const datesChanged = +v.start !== +state.start || +v.end !== +state.end;
      Object.assign(state, { start: v.start, end: v.end, adults: v.adults, kids: v.children });
      clearTimeout(again);
      again = setTimeout(refresh, datesChanged ? 0 : 450);
    },
    onDone: () => { if (nights()) $('#stay').scrollIntoView({ behavior: 'smooth', block: 'start' }); },
  });
  (({ start, end, adults, children }) => Object.assign(state, { start, end, adults, kids: children }))(picker.get());

  /* ---------------------------------------------------------------- start */
  render();
  B.boot().then((r) => {
    if (r.failed) {
      state.bootFailed = true;
      say('The booking calendar is not available just now. ' + reachHtml('Please') + ' Or call ' + esc(CFG.phoneShown || '') + ' and we will book it for you.', true);
      render();
      return;
    }
    state.ready = true;
    state.plan = (r.plans && r.plans[0] && r.plans[0].code) || null;
    state.policy = r.policy || {};
    state.consent = r.consent || null;
    (r.categories || []).forEach((c) => { state.cats[c.code] = c; });
    // singles by size, then the cottage
    state.order = (r.categories || []).slice().sort((a, b) => (+a.is_composite - +b.is_composite) || (+a.base_occupancy - +b.base_occupancy)).map((c) => c.code);
    if (state.consent && state.consent.notice) $$('[data-consent]').forEach((el) => { el.textContent = state.consent.notice; });
    if (!nights()) picker.open('cal');
    refresh();
  });

  /* ---------------------------------------------------------------- the guest */
  const setError = (name, msg) => {
    const field = f[name].closest('.bk__field');
    field.classList.toggle('has-error', !!msg);
    field.querySelector('.bk__err').textContent = msg || '';
  };
  $$('input, textarea', form).forEach((el) => el.addEventListener('input', () => {
    const field = el.closest('.bk__field.has-error');
    if (el.name && field) setError(el.name, '');
  }));
  function guest() {
    const name = f.name.value.trim();
    const email = f.email.value.trim();
    const typed = f.phone.value.trim();
    const digits = typed.replace(/\D/g, '');
    let phone = '';
    let phoneOk = false;
    if (typed.startsWith('+')) { phone = '+' + digits; phoneOk = digits.length >= 8 && digits.length <= 15; }
    else if (f.cc.value === '+91') { const d = digits.replace(/^(0|91)(?=\d{10}$)/, ''); phone = '+91 ' + d; phoneOk = /^[6-9]\d{9}$/.test(d); }
    else { const d = digits.replace(/^0/, ''); phone = f.cc.value + ' ' + d; phoneOk = d.length >= 7 && d.length <= 13; }
    setError('name', name.length < 2 ? 'Please tell us your name.' : '');
    setError('phone', phoneOk ? '' : 'Enter a mobile number we can reach you on.');
    setError('email', looksEmail(email) ? '' : 'Enter your email address. Your booking is sent there.');
    const bad = form.querySelector('#details .bk__field.has-error input');
    if (bad) { bad.scrollIntoView({ behavior: 'smooth', block: 'center' }); bad.focus({ preventScroll: true }); return null; }
    if (f.company.value) return null;                     // the hidden field only a robot fills in
    const parts = [];
    const pref = form.querySelector('input[name="pref"]:checked');
    const pp = pref && pref.value ? (CFG.suitePrefs || []).find((x) => x.id === pref.value) : null;
    if (!prefBox.hidden && pp) parts.push('Suite asked for: ' + pp.label + '.');
    if (state.kids) parts.push(plural(state.kids, 'child', 'children') + ' under 5, sharing the bed.');
    const note = f.note.value.trim();
    if (note) parts.push(note);
    return { guest_name: name, email, phone, note: parts.join('\n').slice(0, 400) || null };
  }
  function fail(msg, g, o) {
    const text = ['Hello, I would like to book a stay at Eagles Crest.', '',
      'Name: ' + g.guest_name, 'Phone: ' + g.phone, 'Stay: ' + (o ? o.label : ''),
      'Arrival: ' + nice(state.start), 'Departure: ' + nice(state.end) + ' (' + plural(nights(), 'night') + ')',
      'Guests: ' + B.guestsLabel(state.adults, state.kids), o ? 'The website shows ' + money(o.priced.total) + '.' : '', g.note ? 'Note: ' + g.note : ''].filter(Boolean).join('\n');
    errBox.hidden = false;
    errBox.innerHTML = esc(msg) + ' <a href="' + waLink(text) + '" target="_blank" rel="noopener">Send your booking on WhatsApp</a> and we will book it for you.';
    errBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
  function ready() {
    if (!nights()) { say('Please choose your arrival and departure dates first.', true); $('#dates').scrollIntoView({ behavior: 'smooth', block: 'start' }); picker.open('cal'); return false; }
    if (!pickedOpt()) { $('#stay').scrollIntoView({ behavior: 'smooth', block: 'start' }); return false; }
    return true;
  }

  /* ---------------------------------------------------------------- reserve */
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    errBox.hidden = true;
    if (state.sending || !ready()) return;
    const g = guest();
    if (!g) return;
    const o = pickedOpt();
    state.sending = true;
    submit.disabled = true;
    submit.querySelector('span').textContent = 'Holding your rooms…';
    drawBar();
    B.call('cart', Object.assign(selection(o), g), 20000).then((r) => {
      if (r.failed || !r.token) {
        state.sending = false;
        submit.disabled = false;
        render();
        fail(r.error || B.NO_SIGNAL, g, o);
        if (!r.error || r.sold_out || /no longer|booked|available/i.test(r.error)) refresh();
        return;
      }
      track('begin_checkout', { currency: 'INR', value: +o.priced.total, items: [{ item_id: o.key, item_name: o.label, quantity: 1 }] });
      submit.querySelector('span').textContent = 'Held for you. Opening the payment page…';
      location.href = (CFG.pay || 'pay.html?t=') + encodeURIComponent(r.token);
    });
  });

  /* ------------------------------------------------- lead: email me this price */
  const quoteBtn = $('[data-quote]');
  const quoteMsg = $('[data-quote-msg]');
  if (quoteBtn) quoteBtn.addEventListener('click', () => {
    if (state.sending || !ready()) return;
    const g = guest();
    if (!g) return;
    const o = pickedOpt();
    state.sending = true;
    quoteBtn.disabled = true;
    quoteBtn.textContent = 'Sending…';
    B.call('quote', Object.assign(selection(o), g), 20000).then((r) => {
      state.sending = false;
      quoteBtn.disabled = false;
      quoteMsg.hidden = false;
      quoteMsg.classList.toggle('is-error', !!r.failed);
      if (r.failed) { quoteBtn.textContent = 'Email me this price'; quoteMsg.textContent = r.error || B.NO_SIGNAL; return; }
      quoteBtn.hidden = true;
      quoteMsg.textContent = 'Sent to ' + g.email + '. The email has a link to book at this price.';
      track('generate_lead', { source: 'quote', currency: 'INR', value: +o.priced.total });
    });
  });

  /* ------------------------------------- lead: tell me if these dates open up */
  const watchBtn = $('[data-watch-go]');
  const watchMsg = $('[data-watch-msg]');
  if (watchBtn) watchBtn.addEventListener('click', () => {
    const name = f.w_name.value.trim();
    const email = f.w_email.value.trim();
    watchMsg.hidden = false;
    watchMsg.classList.add('is-error');
    if (name.length < 2) { watchMsg.textContent = 'Please tell us your name.'; f.w_name.focus(); return; }
    if (!looksEmail(email)) { watchMsg.textContent = 'Please check your email address.'; f.w_email.focus(); return; }
    watchBtn.disabled = true;
    B.call('watch', {
      check_in: iso(state.start), check_out: iso(state.end), adults: state.adults, children: 0,
      guest_name: name, email, consent: false,
      page_url: location.origin + location.pathname, referrer: document.referrer || null,
    }).then((r) => {
      watchBtn.disabled = false;
      if (r.open) { watchMsg.hidden = true; refresh(); return; }
      if (r.failed) { watchMsg.textContent = r.error || B.NO_SIGNAL; return; }
      watchMsg.classList.remove('is-error');
      watchMsg.textContent = 'Done. We will email ' + email + ' if ' + nice(state.start) + ' to ' + nice(state.end) + ' opens up.';
      watchBtn.hidden = true;
      track('generate_lead', { source: 'watch', nights: nights() });
    });
  });
})();
