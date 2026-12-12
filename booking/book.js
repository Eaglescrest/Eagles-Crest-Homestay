/* Eagles Crest: the Book page (book.html).

   Every date, price and hold comes from the Bookings & Bridges booking engine:
     boot    the room types, the plan sold online (Room only) and the policy
     search  how many rooms of each type are free on the dates, and why a type is not
     price   the exact total for the rooms chosen, and the part to pay now
     cart    holds the rooms for 30 minutes and returns a token; the guest then pays on
             pay.html?t=<token> (booking/pay.js)
     quote   "Email me this price": no hold, the price is emailed and kept as a lead
     watch   "Tell me if these dates open up", when nothing is free

   One card per room type, with its photos, its nightly price and a − / + for how many.
   Once the dates are in, the page picks the best-priced way to give everyone a bed
   (an adult in every room, family suites filled to four first, then the deluxe rooms,
   then a fifth guest in a suite on an extra mattress) and the guest can change it.
   The Full Cottage is a set of all four rooms in the engine: choosing it clears the
   single rooms, and any one room taken on the dates makes it unavailable (`search`
   says so). Children under 5 go to the engine as `infants`: free, no bed.

   The flow walks itself forward: dates, then guests, then the bar folds to one line and
   the page moves to the rooms, already chosen and priced; Continue goes to the details. */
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
  const REDUCED = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const form = $('form.bk');
  const f = form.elements;
  const hintEl = $('[data-hint]');
  const roomsEl = $('[data-rooms]');
  const fitEl = $('[data-fit]');
  const nextEl = $('[data-next]');
  const sideEl = $('[data-side]');
  const errBox = $('[data-error]');
  const watchBox = $('[data-watch]');
  const quoteBox = $('[data-quote-box]');
  const submit = $('.bk__submit');
  const bar = document.querySelector('[data-mbar]');

  const q = new URLSearchParams(location.search);
  const state = {
    start: null, end: null, adults: 2, kids: 0,
    cats: {}, order: [], plan: null, policy: {}, consent: null,
    avail: null, why: {}, searching: false, noFit: false,
    counts: {}, manual: false, changedNote: '',
    wanted: q.get('stay'), pref: q.get('pref') || '',
    priced: null, priceKey: '', pricing: false,
    seq: 0, pseq: 0, ready: false, sending: false, bootFailed: false, land: false,
  };

  const nights = () => (state.start && state.end ? nightsBetween(state.start, state.end) : 0);
  const say = (text, bad) => { hintEl.innerHTML = text; hintEl.classList.toggle('is-error', !!bad); hintEl.hidden = !text; };
  const nameOf = (code) => ROOM(code).name || (state.cats[code] || {}).name || code;
  const waLink = (text) => 'https://wa.me/' + (CFG.whatsapp || '') + '?text=' + encodeURIComponent(text);
  const freeOf = (code) => (state.avail && state.avail[code] ? +state.avail[code].free || 0 : 0);
  const isSet = (code) => !!(state.cats[code] || {}).is_composite;
  const roomCount = (counts) => Object.keys(counts).reduce((a, k) => a + (counts[k] || 0), 0);

  /* ---------------------------------------------------------------- steps */
  const steps = $$('[data-steps] li');
  function setStep(k) {
    steps.forEach((li, i) => {
      li.classList.toggle('is-done', i < k - 1);
      li.classList.toggle('is-current', i === k - 1);
      if (i === k - 1) li.setAttribute('aria-current', 'step'); else li.removeAttribute('aria-current');
    });
  }

  /* -------------------------------------------- who sleeps where, for some rooms */
  function arrange(counts) {
    const lay = [];
    state.order.forEach((code) => {
      const c = state.cats[code];
      for (let i = 0; i < (counts[code] || 0); i++) {
        lay.push({ code, set: !!c.is_composite, cap: +c.max_occupancy || ROOM(code).cap || 2, base: +c.base_occupancy || ROOM(code).base || 2, kidsMax: ROOM(code).kids || 2, adults: 0, infants: 0 });
      }
    });
    lay.sort((a, b) => b.base - a.base);
    let left = state.adults;
    lay.forEach((r) => { if (left > 0) { r.adults = 1; left--; } });
    lay.forEach((r) => { const m = Math.min(left, r.base - r.adults); if (r.adults && m > 0) { r.adults += m; left -= m; } });
    lay.forEach((r) => { const m = Math.min(left, r.cap - r.adults); if (r.adults && m > 0) { r.adults += m; left -= m; } });
    let kids = state.kids;
    for (let round = 0; kids > 0 && round < 8; round++) lay.forEach((r) => { if (kids > 0 && r.adults && r.infants < r.kidsMax) { r.infants++; kids--; } });
    const empty = lay.filter((r) => !r.adults).length;
    return { rooms: lay, adultsLeft: left, kidsLeft: kids, empty, fits: lay.length > 0 && !left && !kids && !empty };
  }
  // a rough total, only to choose which rooms to suggest; the price shown is the engine's
  function estimate(counts) {
    const lay = arrange(counts);
    return lay.rooms.reduce((sum, r) => {
      const a = state.avail[r.code] || {};
      const extra = r.set ? 0 : Math.max(0, r.adults - r.base) * (+(state.cats[r.code] || {}).extra_adult_rate || 0) * nights();
      return sum + (+a.total || 0) + extra;
    }, 0);
  }

  /* The best-priced way to give everyone a bed with what is free: a set alone, or single
     rooms with none the group does not need. A link's ?stay= is honoured when it fits. */
  function suggest() {
    const singles = state.order.filter((c) => !isSet(c) && freeOf(c) > 0);
    const sets = state.order.filter((c) => isSet(c) && freeOf(c) > 0);
    const options = [];
    (function walk(i, acc) {
      if (i === singles.length) {
        if (!roomCount(acc)) return;
        if (!arrange(acc).fits) return;
        // no room the group does not need: take any one away and it must stop fitting
        if (singles.some((c) => acc[c] > 0 && arrange(Object.assign({}, acc, { [c]: acc[c] - 1 })).fits)) return;
        options.push(Object.assign({}, acc));
        return;
      }
      const c = singles[i];
      for (let n = 0; n <= Math.min(freeOf(c), 4); n++) { acc[c] = n; walk(i + 1, acc); }
      delete acc[c];
    })(0, {});
    sets.forEach((c) => { const o = { [c]: 1 }; if (arrange(o).fits) options.push(o); });
    options.forEach((o) => { o._cost = estimate(o); o._n = roomCount(o); });
    const setCost = Math.min.apply(null, options.filter((o) => sets.some((c) => o[c])).map((o) => o._cost).concat([Infinity]));
    // single rooms that cost as much as the whole cottage are not worth suggesting
    let pool = options.filter((o) => sets.some((c) => o[c]) || o._cost < setCost);
    const wanted = state.wanted && pool.filter((o) => o[state.wanted] > 0);
    if (wanted && wanted.length) pool = wanted;
    pool.sort((a, b) => a._cost - b._cost || a._n - b._n);
    const best = pool[0] || null;
    state.counts = {};
    if (best) state.order.forEach((c) => { if (best[c]) state.counts[c] = best[c]; });
    state.noFit = !best;
    return best;
  }

  const labelOf = (counts) => {
    const parts = state.order.filter((c) => counts[c] > 0).sort((a, b) => (ROOM(b).base || 0) - (ROOM(a).base || 0))
      .map((c) => (counts[c] > 1 ? counts[c] + ' ' + nameOf(c).replace(/Suite$/, 'Suites').replace(/Room$/, 'Rooms') : nameOf(c)));
    return parts.length > 1 ? parts.slice(0, -1).join(', ') + ' and ' + parts[parts.length - 1] : (parts[0] || '');
  };
  function sleeps(lay, sep) {
    return lay.rooms.map((r) => {
      const who = plural(r.adults, 'adult') + (r.infants ? ', ' + plural(r.infants, 'child', 'children') + ' under 5' : '');
      const extra = r.adults > r.base && !r.set ? ' (one on an extra mattress)' : '';
      return (lay.rooms.length > 1 ? esc(nameOf(r.code)) + ': ' : '') + who + extra;
    }).join(sep || '<br>');
  }
  const roomsBody = (lay) => lay.rooms.map((r) => {
    const x = { category_id: state.cats[r.code].category_id, adults: r.adults, children: 0, infants: r.infants };
    if (state.plan) x.plan = state.plan;
    return x;
  });
  const selection = (o) => ({ check_in: iso(state.start), check_out: iso(state.end), rooms: roomsBody(o.lay) });

  // what the guest has chosen, once it gives everyone a bed and the engine has priced it
  function pickedOpt() {
    if (!nights() || !state.priced || state.priced.failed) return null;
    const lay = arrange(state.counts);
    if (!lay.fits) return null;
    return { key: state.order.filter((c) => state.counts[c]).map((c) => c + 'x' + state.counts[c]).join('+'), label: labelOf(state.counts), lay, rooms: lay.rooms, priced: state.priced };
  }

  /* ---------------------------------------------------------------- search */
  function refresh() {
    const seq = ++state.seq;
    watchBox.hidden = true;
    errBox.hidden = true;
    if (!state.ready) { update(); return; }
    if (!nights()) { state.avail = null; state.priced = null; say(''); update(); return; }
    state.searching = true;
    say('');
    update();
    const body = { check_in: iso(state.start), check_out: iso(state.end), adults: 1, children: 0 };
    if (state.plan) body.plan = state.plan;
    B.call('search', body).then((r) => {
      if (seq !== state.seq) return;
      state.searching = false;
      if (r.failed) { state.avail = null; say(esc(r.error || B.NO_SIGNAL) + ' ' + reachHtml('Please try again, or'), true); update(); return; }
      state.avail = {};
      (r.results || []).forEach((x) => { state.avail[x.code] = x; });
      state.why = {};
      const byId = {};
      state.order.forEach((c) => { byId[state.cats[c].category_id] = c; });
      (r.unavailable || []).forEach((u) => { if (u && u.reason && byId[u.category_id]) state.why[byId[u.category_id]] = u.reason; });
      // keep the guest's own choice if it still works; else choose again and say so
      const had = labelOf(state.counts);
      const stillFree = state.order.every((c) => (state.counts[c] || 0) <= freeOf(c));
      state.changedNote = '';
      if (!(state.manual && stillFree && arrange(state.counts).fits)) {
        const wasManual = state.manual;
        state.manual = false;
        suggest();
        if (wasManual && had && labelOf(state.counts) !== had) state.changedNote = had + ' does not fit these dates or this group, so we changed it.';
      }
      state.noFit = !arrange(state.counts).fits;
      if (state.noFit) explainNone();
      track('view_item_list', { item_list_name: 'rooms', nights: nights(), adults: state.adults, children: state.kids });
      update();
      priceNow();
    });
  }

  function explainNone() {
    const rule = Object.keys(state.why).map((c) => state.why[c])[0];
    const anyFree = state.order.some((c) => freeOf(c) > 0);
    if (rule && !anyFree) say('A stay starting on ' + esc(nice(state.start)) + ' ' + esc(rule.replace(/ from that day$/, '')) + '. Please choose other dates.', true);
    else if (anyFree) say('What is free on these dates does not fit ' + esc(B.guestsLabel(state.adults, state.kids)) + '. Try other dates or fewer guests, or ' + reachHtml(''), true);
    else say('Nothing is free on all of these nights. Try other dates, or ask us to tell you if they open up.', true);
    watchBox.hidden = false;
    track('booking_sold_out', { nights: nights(), adults: state.adults });
  }
  const reachHtml = (lead) => (lead ? lead + ' ' : '') + '<a href="' + waLink('Hello, I would like to book a stay at Eagles Crest.') + '" target="_blank" rel="noopener">WhatsApp us</a>.';

  /* ---------------------------------------------------------------- price */
  let priceTimer = null;
  function priceNow() {
    clearTimeout(priceTimer);
    const lay = arrange(state.counts);
    if (!nights() || !lay.fits) { state.priced = null; state.priceKey = ''; state.pricing = false; update(); return; }
    const body = selection({ lay });
    const key = JSON.stringify(body);
    if (key === state.priceKey && state.priced && !state.priced.failed) { update(); landOnce(); return; }
    const seq = ++state.pseq;
    state.pricing = true;
    state.priced = null;
    update();
    B.call('price', body).then((p) => {
      if (seq !== state.pseq) return;
      state.pricing = false;
      state.priced = p;
      state.priceKey = p.failed ? '' : key;
      update();
      if (p.failed) say(esc(p.error || B.NO_SIGNAL), true);
      landOnce();
    });
  }
  const priceSoon = () => { clearTimeout(priceTimer); state.priced = null; update(); priceTimer = setTimeout(priceNow, 250); };

  /* Once the rooms are chosen and priced after a search the guest asked for, take them
     there: the bar folds to one line and the rooms come up under it. */
  function landOnce() {
    if (!state.land) return;
    state.land = false;
    const target = $('#dates');
    const top = scrollY + target.getBoundingClientRect().top - 12;
    window.scrollTo({ top: Math.max(0, top), behavior: REDUCED ? 'auto' : 'smooth' });
  }

  /* ---------------------------------------------------------------- the cards */
  function photosHtml(code) {
    const list = ROOM(code).photos || [];
    const name = nameOf(code);
    if (!list.length) return '<div class="rm__photos"></div>';
    return '<div class="rm__photos">' +
      '<div class="rm__track" tabindex="0" aria-label="' + esc(name) + ' photos, swipe for more">' +
      list.map((p, i) => '<figure><img src="' + esc(p[0]) + '" alt="' + esc(p[1] || name) + '" width="960" height="640"' + (i ? ' loading="lazy"' : '') + ' decoding="async"><figcaption>' + esc(p[1] || '') + '</figcaption></figure>').join('') +
      '</div>' +
      (list.length > 1 ? '<button type="button" class="rm__nav rm__nav--prev" data-slide="-1" aria-label="Previous photo of the ' + esc(name) + '" disabled>‹</button>' +
        '<button type="button" class="rm__nav rm__nav--next" data-slide="1" aria-label="Next photo of the ' + esc(name) + '">›</button>' +
        '<span class="rm__count" aria-hidden="true"><b>1</b> / ' + list.length + '</span>' : '') +
      '</div>';
  }

  function drawCards() {
    roomsEl.innerHTML = state.order.map((code) => {
      const c = state.cats[code];
      const r = ROOM(code);
      const pick = isSet(code)
        ? '<button type="button" class="rm__pick" data-toggle="' + esc(code) + '"></button>'
        : '<div class="pk__step rm__step" role="group" aria-label="Number of ' + esc(nameOf(code)) + 's">' +
          '<button type="button" data-less="' + esc(code) + '" aria-label="One fewer ' + esc(nameOf(code)) + '">−</button>' +
          '<output data-n aria-live="polite">0</output>' +
          '<button type="button" data-more="' + esc(code) + '" aria-label="One more ' + esc(nameOf(code)) + '">+</button></div>';
      const pref = code === 'FAMILY-SUITE' && (CFG.suitePrefs || []).length
        ? '<div class="rm__pref" data-pref hidden><p>Which suite would you like? <small>Same price. We will do our best to give you the one you choose.</small></p><div class="rm__chips">' +
          (CFG.suitePrefs || []).map((p) => '<label><input type="radio" name="pref" value="' + esc(p.id) + '"' + (state.pref === p.id ? ' checked' : '') + '><span><b>' + esc(p.label) + '</b>' + esc(p.note) + '</span></label>').join('') +
          '<label><input type="radio" name="pref" value=""' + (!state.pref ? ' checked' : '') + '><span><b>Either</b>no preference</span></label></div></div>'
        : '';
      return '<article class="rm" data-code="' + esc(code) + '">' + photosHtml(code) +
        '<div class="rm__body">' +
          '<h3 class="rm__name">' + esc(nameOf(code)) + (c.is_composite ? ' <em class="bk__tag">Only on our website</em>' : '') + '</h3>' +
          '<p class="rm__sleeps">' + esc(c.sleeps ? 'Sleeps ' + c.sleeps.toLowerCase() : '') +
            (+c.extra_adult_rate && +c.max_occupancy > +c.base_occupancy ? ' (' + money(c.extra_adult_rate) + ' a night)' : '') + '</p>' +
          '<ul class="bk__lines">' + (r.lines || []).map((l) => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
          '<div class="rm__foot"><div class="rm__price" data-price></div><div class="rm__act"><p class="rm__avail" data-avail></p>' +
          '<span data-pick>' + pick + '</span><button type="button" class="rm__dates" data-dates hidden>Choose dates</button></div></div>' +
        '</div>' + pref + '</article>';
    }).join('');
    $$('.rm__photos', roomsEl).forEach(wireCarousel);
  }

  // swipe on phones (native scroll-snap), arrows on computers
  function wireCarousel(box) {
    const t = box.querySelector('.rm__track');
    if (!t) return;
    const prev = box.querySelector('[data-slide="-1"]');
    const next = box.querySelector('[data-slide="1"]');
    const count = box.querySelector('.rm__count b');
    const n = t.children.length;
    const at = () => Math.round(t.scrollLeft / Math.max(1, t.clientWidth));
    const paint = () => { const i = at(); if (count) count.textContent = i + 1; if (prev) prev.disabled = i <= 0; if (next) next.disabled = i >= n - 1; };
    let raf = 0;
    t.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(paint); }, { passive: true });
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-slide]');
      if (!b) return;
      t.scrollTo({ left: (at() + Number(b.dataset.slide)) * t.clientWidth, behavior: REDUCED ? 'auto' : 'smooth' });
    });
    t.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      t.scrollTo({ left: (at() + (e.key === 'ArrowRight' ? 1 : -1)) * t.clientWidth, behavior: REDUCED ? 'auto' : 'smooth' });
    });
  }

  function updateCards() {
    const n = nights();
    const total = roomCount(state.counts);
    const singlesChosen = state.order.filter((c) => !isSet(c)).reduce((a, c) => a + (state.counts[c] || 0), 0);
    $$('.rm', roomsEl).forEach((card) => {
      const code = card.dataset.code;
      const c = state.cats[code];
      const a = state.avail && state.avail[code];
      const free = freeOf(code);
      const mine = state.counts[code] || 0;
      const known = n && state.avail && !state.searching;
      const off = known && !free;
      card.classList.toggle('is-picked', !!(known && mine));
      card.classList.toggle('is-off', !!off);
      // price: the engine's for the dates, else the usual nightly rate
      const priceEl = card.querySelector('[data-price]');
      if (n && state.searching) priceEl.innerHTML = '<span class="rm__wait">Checking…</span>';
      else if (known && a) {
        priceEl.innerHTML = '<b>' + money(a.per_night || (+a.total / n)) + '</b> a night<small>' + money(a.total) + ' for ' + plural(n, 'night') + '</small>';
      } else if (known) priceEl.innerHTML = '';
      else priceEl.innerHTML = ROOM(code).rate ? '<b>' + money(ROOM(code).rate) + '</b> a night<small>Room only</small>' : '';
      // how many are free
      const av = card.querySelector('[data-avail]');
      av.className = 'rm__avail';
      if (!known) av.textContent = '';
      else if (!free) {
        av.classList.add('is-none');
        av.textContent = state.why[code] ? state.why[code].replace(/^./, (x) => x.toUpperCase()) : c.is_composite ? 'One or more of its rooms is booked on your dates' : 'Booked on your dates';
      } else if (c.is_composite) av.textContent = 'Free on your dates';
      else if (free - mine <= 0) av.textContent = mine > 1 ? 'Both chosen' : 'Chosen';
      else if (free === 1) { av.classList.add('is-low'); av.textContent = 'Last one free'; }
      else av.textContent = free + ' free';
      // the − / + or the cottage's button; before dates, a button to choose them
      card.querySelector('[data-pick]').hidden = !known || !free;
      card.querySelector('[data-dates]').hidden = !!n || !state.ready;
      if (known && free) {
        if (c.is_composite) {
          const b = card.querySelector('[data-toggle]');
          b.textContent = mine ? 'Chosen · tap to remove' : 'Choose the whole cottage';
          b.classList.toggle('is-on', !!mine);
          b.setAttribute('aria-pressed', mine ? 'true' : 'false');
          b.disabled = state.adults > (+c.max_occupancy || 12);
        } else {
          card.querySelector('[data-n]').textContent = mine;
          card.querySelector('[data-less]').disabled = mine <= 0;
          // a room each needs an adult, and no more than are free
          card.querySelector('[data-more]').disabled = mine >= free || singlesChosen >= state.adults;
        }
      }
      const pref = card.querySelector('[data-pref]');
      if (pref) pref.hidden = !(known && mine === 1);
    });
    return total;
  }

  function drawFit() {
    const n = nights();
    nextEl.hidden = true;
    fitEl.className = 'bk__fit';
    if (!state.ready || !n) { fitEl.hidden = true; return; }
    fitEl.hidden = false;
    if (state.searching) { fitEl.innerHTML = 'Checking ' + plural(n, 'night') + ', ' + esc(short(state.start)) + ' to ' + esc(short(state.end)) + '…'; return; }
    if (!state.avail) { fitEl.hidden = true; return; }
    const lay = arrange(state.counts);
    if (state.noFit && !roomCount(state.counts)) { fitEl.hidden = true; return; }
    if (!roomCount(state.counts)) { fitEl.classList.add('is-warn'); fitEl.innerHTML = '<b>Choose a room below.</b> Use + to add one.'; return; }
    if (lay.adultsLeft) { fitEl.classList.add('is-warn'); fitEl.innerHTML = '<b>' + plural(lay.adultsLeft, 'more adult needs', 'more adults need') + ' a bed.</b> Add a room below.'; return; }
    if (lay.kidsLeft) { fitEl.classList.add('is-warn'); fitEl.innerHTML = '<b>Add a room for the children.</b> Each bedroom can take up to 2 children under 5.'; return; }
    fitEl.classList.add('is-ok');
    fitEl.innerHTML = '<b>Everyone has a bed.</b> ' + (state.changedNote ? esc(state.changedNote) + ' ' : '') +
      '<span class="bk__fitlay">' + sleeps(lay, ' · ') + '</span>' +
      (!state.manual ? '<small>We chose the best price for ' + esc(B.guestsLabel(state.adults, state.kids)) + '. Change the rooms below if you like.</small>' : '');
    const o = pickedOpt();
    nextEl.hidden = false;
    const btn = nextEl.querySelector('button');
    btn.disabled = !o;
    btn.innerHTML = o ? 'Continue <span>' + money(o.priced.total) + ' for ' + plural(n, 'night') + '</span>' : 'Getting the price…';
  }

  function update() {
    const n = nights();
    if (!state.ready && !state.bootFailed) roomsEl.innerHTML = '<p class="bk__wait">Loading the rooms…</p>';
    if (state.ready) updateCards();
    drawFit();
    drawSide();
    const o = pickedOpt();
    setStep(!n ? 1 : !o ? 2 : 3);
    if (!state.sending) submit.querySelector('span').textContent = o ? 'Reserve and pay ' + money(o.priced.deposit) : 'Reserve and pay';
    if (quoteBox) quoteBox.hidden = !o || state.policy.quotes === false;
    drawBar();
  }
  const render = update;

  function setCount(code, next) {
    const free = freeOf(code);
    next = Math.max(0, Math.min(free, next));
    if (next > 0) state.order.forEach((k) => { if (k !== code && isSet(k) !== isSet(code)) state.counts[k] = 0; });
    state.counts[code] = next;
    Object.keys(state.counts).forEach((k) => { if (!state.counts[k]) delete state.counts[k]; });
    state.manual = true;
    state.changedNote = '';
    state.wanted = null;
    say('');
    errBox.hidden = true;
    priceSoon();
    track('select_item', { item_list_name: 'rooms', items: [{ item_id: code, item_name: nameOf(code), quantity: next }] });
  }
  roomsEl.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || b.disabled) return;
    if (b.dataset.more) setCount(b.dataset.more, (state.counts[b.dataset.more] || 0) + 1);
    else if (b.dataset.less) setCount(b.dataset.less, (state.counts[b.dataset.less] || 0) - 1);
    else if (b.dataset.toggle) setCount(b.dataset.toggle, state.counts[b.dataset.toggle] ? 0 : 1);
    else if (b.hasAttribute('data-dates')) { $('#dates').scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' }); picker.open('cal'); }
  });
  roomsEl.addEventListener('change', (e) => { if (e.target.name === 'pref') state.pref = e.target.value; });
  nextEl.querySelector('button').addEventListener('click', toDetails);
  function toDetails() {
    const det = $('#details');
    det.scrollIntoView({ behavior: REDUCED ? 'auto' : 'smooth', block: 'start' });
    setTimeout(() => { if (!f.name.value) f.name.focus({ preventScroll: true }); }, REDUCED ? 0 : 500);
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
    } else if (n && state.pricing) money_ = '<p class="bk__fine">Getting the price…</p>';
    else if (n && state.avail) money_ = '<p class="bk__fine">Choose rooms for everyone to see the total.</p>';
    sideEl.innerHTML = '<p class="bk__sidehead">' + (o ? esc(o.label) : 'Your stay') + '</p>' +
      (o ? '<p class="bk__sidesleeps">' + sleeps(o.lay) + '</p>' : '') +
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
    if (!o) { t.innerHTML = '<b>' + plural(nights(), 'night') + '</b>' + esc(B.guestsLabel(state.adults, state.kids)); b.textContent = 'Rooms'; return; }
    t.innerHTML = '<b>' + money(o.priced.total) + '</b>Pay ' + money(o.priced.deposit) + ' now';
    b.textContent = state.sending ? 'Holding…' : 'Reserve';
  }
  if (bar) bar.querySelector('button').addEventListener('click', () => {
    if (!nights()) { $('#dates').scrollIntoView({ behavior: 'smooth', block: 'start' }); picker.open('cal'); return; }
    if (!pickedOpt()) { $('#stay').scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
    const det = $('#details');
    if (det.getBoundingClientRect().top > innerHeight * 0.5) { toDetails(); return; }
    form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
  });

  /* ---------------------------------------------------------------- the picker */
  let again = null;
  const picker = B.Picker($('[data-picker]'), {
    scrollPanel: true,
    guestsGo: 'See rooms',
    onChange: (v) => {
      const datesChanged = +v.start !== +state.start || +v.end !== +state.end;
      Object.assign(state, { start: v.start, end: v.end, adults: v.adults, kids: v.children });
      clearTimeout(again);
      again = setTimeout(refresh, datesChanged ? 0 : 400);
    },
    // the guest has answered both questions: fold the bar and go to the rooms
    onDone: () => {
      if (!nights()) return;
      picker.setMini(true);
      if (state.searching || state.pricing || !state.priced) state.land = true;
      else { state.land = true; landOnce(); }
    },
  });
  (({ start, end, adults, children }) => Object.assign(state, { start, end, adults, kids: children }))(picker.get());

  /* ---------------------------------------------------------------- start */
  update();
  if (nights()) { picker.setMini(true); state.land = true; }
  B.boot().then((r) => {
    if (r.failed) {
      state.bootFailed = true;
      roomsEl.innerHTML = '';
      say('The booking calendar is not available just now. ' + reachHtml('Please') + ' Or call ' + esc(CFG.phoneShown || '') + ' and we will book it for you.', true);
      update();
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
    drawCards();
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
    const pp = state.pref ? (CFG.suitePrefs || []).find((x) => x.id === state.pref) : null;
    if (pp && (state.counts['FAMILY-SUITE'] || 0) === 1) parts.push('Suite asked for: ' + pp.label + '.');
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
