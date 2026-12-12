/* Eagles Crest: shared booking code (home page bar, Book page).

   ECBook.call(action, body)   one request to the booking engine
   ECBook.Picker(root, opts)   the dates and guests bar: Arrival, Departure, Guests.
                               Tapping a date opens a calendar; once the departure is
                               chosen the guests panel opens by itself, and its button
                               goes straight on (opts.guestsGo: "See rooms"). Tapping
                               Departure changes only the departure. setMini(true) folds
                               the bar to one line that opens it again. The calendar
                               strikes out past days and the nights on which nothing
                               at all is free (the engine's `month`).

   The bar remembers the last choice in this browser (localStorage 'ec.stay'), and
   reads ?checkin=&checkout=&adults=&children= from the address first. */
(() => {
  'use strict';

  const CFG = window.EC || {};
  const KEY = 'ec.stay';
  const NO_SIGNAL = 'We could not reach the booking calendar just now.';

  const pad = (n) => String(n).padStart(2, '0');
  const iso = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  const parse = (s) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    const d = m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
    return d && iso(d) === s ? d : null;
  };
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const nightsBetween = (a, b) => Math.round((b - a) / 864e5);
  const short = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
  const nice = (d) => d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
  const money = (n) => '₹' + Math.round(Number(n)).toLocaleString('en-IN');
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const DOW = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

  /* Today at the property (India), so a visitor abroad cannot pick a day that has
     already ended in Kufri. */
  const india = new Date(Date.now() + (330 + new Date().getTimezoneOffset()) * 60000);
  const today = new Date(india.getFullYear(), india.getMonth(), india.getDate());
  let lastDay = addDays(today, 365);

  function call(action, body, ms) {
    const ctl = window.AbortController ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), ms || 15000) : null;
    return fetch(CFG.engine, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl ? ctl.signal : undefined,
      body: JSON.stringify(Object.assign({ property: CFG.property, action }, body || {})),
    })
      .then((r) => r.json().catch(() => ({ error: NO_SIGNAL })).then((j) => { j.status = r.status; if (!r.ok || j.ok === false) j.failed = true; return j; }))
      .catch(() => ({ failed: true, error: NO_SIGNAL }))
      .finally(() => { if (t) clearTimeout(t); });
  }

  /* Boot: the rooms, plans and policy. Asked once per page. */
  let bootP = null;
  function boot() {
    if (!bootP) {
      bootP = call('boot', {}, 12000).then((r) => {
        if (r.failed) { bootP = null; return r; }
        const p = r.policy || {};
        const latest = parse(p.latest);
        if (latest) lastDay = latest;
        return r;
      });
    }
    return bootP;
  }

  /* The nights on which nothing at all is free, shared by every picker on the page. */
  const full = new Set();
  const asked = {};
  function loadMonths(from, count) {
    const to = new Date(from.getFullYear(), from.getMonth() + count, 0);
    const start = from < today ? today : from;
    const key = iso(start) + ':' + count;
    if (asked[key]) return asked[key];
    asked[key] = call('month', { from: iso(start), to: iso(to) }, 12000).then((r) => {
      if (r.failed) { delete asked[key]; return false; }
      (r.full || []).forEach((d) => full.add(d));
      return true;
    });
    return asked[key];
  }

  function remembered() {
    try {
      const s = JSON.parse(localStorage.getItem(KEY) || 'null');
      if (!s) return {};
      const a = parse(s.in);
      const b = parse(s.out);
      const ok = a && a >= today;
      return { start: ok ? a : null, end: ok && b && b > a ? b : null, adults: s.adults, children: s.children };
    } catch (e) { return {}; }
  }

  const guestsLabel = (a, c) => plural(a, 'adult') + (c ? ', ' + plural(c, 'child', 'children') + ' under 5' : '');

  function Picker(root, opts) {
    opts = opts || {};
    const maxA = CFG.maxAdults || 12;
    const maxC = CFG.maxChildren || 8;
    const maxN = CFG.maxNights || 30;

    /* The dates and group: from the address first, then this browser's last choice. */
    const q = new URLSearchParams(location.search);
    const mem = remembered();
    const qa = parse(q.get('checkin'));
    const qb = parse(q.get('checkout'));
    const s = {
      start: qa && qa >= today ? qa : (mem.start || null),
      end: null,
      adults: Number(q.get('adults')) || Number(mem.adults) || 2,
      children: q.get('children') != null ? Number(q.get('children')) || 0 : Number(mem.children) || 0,
      view: null,
      open: null,
      phase: 'in',
    };
    if (qa && qb && qa >= today && qb > qa && nightsBetween(qa, qb) <= maxN) s.end = qb;
    else if (!qa && mem.end) s.end = mem.end;
    s.adults = Math.max(1, Math.min(maxA, s.adults));
    s.children = Math.max(0, Math.min(maxC, s.children));
    s.view = new Date((s.start || today).getFullYear(), (s.start || today).getMonth(), 1);

    root.classList.add('pk');
    root.innerHTML =
      '<div class="pk__fields">' +
        '<button type="button" class="pk__f" data-open="cal" data-which="in"><span class="pk__l">Arrival</span><b data-v="in"></b></button>' +
        '<button type="button" class="pk__f" data-open="cal" data-which="out"><span class="pk__l">Departure</span><b data-v="out"></b></button>' +
        '<button type="button" class="pk__f pk__f--g" data-open="guests"><span class="pk__l">Guests</span><b data-v="guests"></b></button>' +
        (opts.go ? '<button type="submit" class="pk__go">' + esc(opts.go) + '</button>' : '') +
      '</div>' +
      '<button type="button" class="pk__mini" data-open="cal" data-which="in"><span data-v="mini"></span><u>Change</u></button>' +
      '<div class="pk__panel" data-panel="cal" hidden>' +
        '<div class="pk__calhead"><button type="button" class="pk__nav" data-step="-1" aria-label="Previous month">‹</button>' +
        '<p class="pk__hint" data-hint aria-live="polite"></p>' +
        '<button type="button" class="pk__nav" data-step="1" aria-label="Next month">›</button></div>' +
        '<div class="pk__months" data-months></div>' +
        '<div class="pk__foot"><span class="pk__key"><i class="pk__keyfull"></i>Fully booked</span>' +
        '<button type="button" class="pk__link" data-clear>Clear dates</button><button type="button" class="pk__done" data-done>Done</button></div>' +
      '</div>' +
      '<div class="pk__panel pk__panel--g" data-panel="guests" hidden>' +
        '<p class="pk__gsum" data-v="gsum"></p>' +
        stepper('adults', 'Adults', '5 years and over') +
        stepper('children', 'Children under 5', 'Stay free and share the bed') +
        '<p class="pk__note" data-gnote></p>' +
        '<div class="pk__foot"><span></span><button type="button" class="pk__done pk__done--go" data-done>' + esc(opts.guestsGo || 'Done') + '</button></div>' +
      '</div>' +
      '<input type="hidden" name="checkin"><input type="hidden" name="checkout"><input type="hidden" name="adults"><input type="hidden" name="children">';

    function stepper(name, label, sub) {
      return '<div class="pk__row"><div><b>' + label + '</b><small>' + sub + '</small></div>' +
        '<div class="pk__step"><button type="button" data-dec="' + name + '" aria-label="One fewer ' + label.toLowerCase() + '">−</button>' +
        '<output data-count="' + name + '" aria-live="polite"></output>' +
        '<button type="button" data-inc="' + name + '" aria-label="One more ' + label.toLowerCase() + '">+</button></div></div>';
    }

    const $ = (sel) => root.querySelector(sel);
    const $$ = (sel) => Array.from(root.querySelectorAll(sel));
    const two = () => root.getBoundingClientRect().width >= 640;
    const isFull = (d) => full.has(iso(d));
    const latestEnd = (a) => {
      // the departure can be on a fully booked day (the guest leaves that morning), not after it
      let d = addDays(a, 1);
      while (d < lastDay && !isFull(d) && nightsBetween(a, d) < maxN) d = addDays(d, 1);
      return d;
    };
    const hint = (text, bad) => { const h = $('[data-hint]'); h.textContent = text; h.classList.toggle('is-error', !!bad); };
    const choosingEnd = () => !!s.start && (!s.end || s.phase === 'out');
    const defaultHint = () => (choosingEnd() ? 'Now tap the day you leave.' : 'Tap the day you arrive.');

    function monthHtml(first) {
      const days = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
      const lead = (first.getDay() + 6) % 7;
      const picking = choosingEnd();
      const limit = picking ? latestEnd(s.start) : null;
      let cells = '';
      for (let i = 0; i < lead; i++) cells += '<span></span>';
      for (let n = 1; n <= days; n++) {
        const d = new Date(first.getFullYear(), first.getMonth(), n);
        const past = d < today || d > lastDay;
        const fullNight = isFull(d);
        let off = past;
        let cls = '';
        if (picking) {
          if (d <= s.start || d > limit) off = true;
        } else if (fullNight) off = true;
        if (fullNight && !past) cls += ' is-full';
        if (s.start && +d === +s.start) cls += ' is-start';
        if (s.end && +d === +s.end) cls += ' is-end';
        if (s.start && s.end && d > s.start && d < s.end) cls += ' is-in';
        if (+d === +today) cls += ' is-today';
        const label = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) + (fullNight && !past ? ', fully booked' : '');
        cells += '<button type="button" class="pk__d' + cls + '" data-d="' + iso(d) + '"' + (off ? ' disabled' : '') + ' aria-label="' + label + '">' + n + '</button>';
      }
      return '<div class="pk__month"><p class="pk__mname">' + MONTHS[first.getMonth()] + ' ' + first.getFullYear() + '</p>' +
        '<div class="pk__dow">' + DOW.map((x) => '<span>' + x + '</span>').join('') + '</div><div class="pk__grid">' + cells + '</div></div>';
    }
    function paintCal() {
      const count = two() ? 2 : 1;
      let html = '';
      for (let i = 0; i < count; i++) html += monthHtml(new Date(s.view.getFullYear(), s.view.getMonth() + i, 1));
      $('[data-months]').innerHTML = html;
      const firstOfToday = new Date(today.getFullYear(), today.getMonth(), 1);
      $('[data-step="-1"]').disabled = s.view <= firstOfToday;
      $('[data-step="1"]').disabled = new Date(s.view.getFullYear(), s.view.getMonth() + count, 1) > lastDay;
      loadMonths(s.view, count + 1).then((fresh) => { if (fresh && s.open === 'cal') { const y = scrollY; $('[data-months]').innerHTML = (() => { let h = ''; for (let i = 0; i < count; i++) h += monthHtml(new Date(s.view.getFullYear(), s.view.getMonth() + i, 1)); return h; })(); scrollTo(0, y); } });
    }

    function paintFields() {
      $('[data-v="in"]').textContent = s.start ? short(s.start) : 'Add date';
      $('[data-v="out"]').textContent = s.end ? short(s.end) : 'Add date';
      $('[data-v="guests"]').textContent = guestsLabel(s.adults, s.children);
      $('[data-count="adults"]').textContent = s.adults;
      $('[data-count="children"]').textContent = s.children;
      $('[data-dec="adults"]').disabled = s.adults <= 1;
      $('[data-inc="adults"]').disabled = s.adults >= maxA;
      $('[data-dec="children"]').disabled = s.children <= 0;
      $('[data-inc="children"]').disabled = s.children >= maxC;
      $('[data-gnote]').textContent = s.adults >= maxA
        ? 'Up to ' + maxA + ' adults can stay. For a bigger group, WhatsApp us.'
        : 'Guests 5 years and over count as adults. A fifth guest in a family suite sleeps on an extra mattress.';
      root.querySelector('input[name="checkin"]').value = s.start ? iso(s.start) : '';
      root.querySelector('input[name="checkout"]').value = s.end ? iso(s.end) : '';
      root.querySelector('input[name="adults"]').value = s.adults;
      root.querySelector('input[name="children"]').value = s.children;
      const n = s.start && s.end ? nightsBetween(s.start, s.end) : 0;
      $('[data-v="mini"]').innerHTML = n
        ? '<b>' + esc(short(s.start)) + ' → ' + esc(short(s.end)) + '</b><span>' + plural(n, 'night') + '</span><span>' + esc(guestsLabel(s.adults, s.children)) + '</span>'
        : '<b>Choose your dates</b>';
      $('[data-v="gsum"]').textContent = n ? plural(n, 'night') + ': ' + short(s.start) + ' to ' + short(s.end) : 'Who is coming?';
      root.querySelectorAll('.pk__f').forEach((b) => b.classList.remove('is-active'));
      if (s.open === 'cal') root.querySelector('.pk__f[data-which="' + (choosingEnd() ? 'out' : 'in') + '"]').classList.add('is-active');
      if (s.open === 'guests') root.querySelector('[data-open="guests"]').classList.add('is-active');
    }

    function save() {
      try { localStorage.setItem(KEY, JSON.stringify({ in: s.start ? iso(s.start) : null, out: s.end ? iso(s.end) : null, adults: s.adults, children: s.children })); } catch (e) { /* private mode */ }
    }
    function changed() {
      paintFields();
      save();
      if (opts.onChange) opts.onChange(get());
    }
    function get() { return { start: s.start, end: s.end, adults: s.adults, children: s.children }; }

    function setMini(on) {
      root.classList.toggle('pk--mini', !!on && !!s.start && !!s.end);
      if (on) close();
    }
    function open(which, phase) {
      root.classList.remove('pk--mini');
      s.open = which;
      if (which === 'cal') s.phase = phase === 'out' && s.start ? 'out' : (s.start && !s.end ? 'out' : 'in');
      $('[data-panel="cal"]').hidden = which !== 'cal';
      $('[data-panel="guests"]').hidden = which !== 'guests';
      if (which === 'cal') {
        if (s.start) s.view = new Date(s.start.getFullYear(), s.start.getMonth(), 1);
        hint(s.start && s.end && s.phase === 'in' ? plural(nightsBetween(s.start, s.end), 'night') + ': ' + short(s.start) + ' to ' + short(s.end) + '. Tap a new arrival to change.' : defaultHint());
        paintCal();
      }
      paintFields();
      const panel = $('[data-panel="' + which + '"]');
      if (panel && opts.scrollPanel !== false) {
        const r = panel.getBoundingClientRect();
        if (r.bottom > innerHeight) panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
    function close() {
      s.open = null;
      $$('.pk__panel').forEach((p) => { p.hidden = true; });
      paintFields();
    }

    function tap(d) {
      if (!choosingEnd() || d <= s.start) {
        s.start = d; s.end = null; s.phase = 'out';
        hint(defaultHint());
        paintCal(); paintFields();
        return;
      }
      if (nightsBetween(s.start, d) > maxN) { hint('Stays online are up to ' + maxN + ' nights. For longer, WhatsApp us.', true); return; }
      s.end = d;
      s.phase = 'in';
      changed();
      open('guests');
    }

    root.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t || !root.contains(t)) return;
      if (t.dataset.open) { if (s.open === t.dataset.open && t.dataset.open !== 'cal') close(); else open(t.dataset.open, t.dataset.which); return; }
      if (t.dataset.d) { tap(parse(t.dataset.d)); return; }
      if (t.dataset.step) { s.view = new Date(s.view.getFullYear(), s.view.getMonth() + Number(t.dataset.step), 1); paintCal(); return; }
      if (t.hasAttribute('data-clear')) { s.start = null; s.end = null; hint(defaultHint()); paintCal(); changed(); return; }
      if (t.hasAttribute('data-done')) {
        if (s.open === 'cal' && s.start && !s.end) { hint('Tap the day you leave to finish.', true); return; }
        const was = s.open;
        close();
        // the guests panel's button goes on: the home bar searches, the Book page shows the rooms
        if (was === 'guests' && s.start && s.end && opts.form) { if (opts.form.requestSubmit) opts.form.requestSubmit(); else opts.form.submit(); return; }
        if (opts.onDone) opts.onDone(get(), was);
        return;
      }
      if (t.dataset.inc || t.dataset.dec) {
        const k = t.dataset.inc || t.dataset.dec;
        const step = t.dataset.inc ? 1 : -1;
        if (k === 'adults') s.adults = Math.max(1, Math.min(maxA, s.adults + step));
        else s.children = Math.max(0, Math.min(maxC, s.children + step));
        changed();
      }
    });
    // a tap outside the bar folds an open panel away
    // (the path, not contains(): a tapped day is redrawn before this runs, so it is no longer in the bar)
    document.addEventListener('click', (e) => {
      const path = e.composedPath ? e.composedPath() : [e.target];
      if (s.open && path.indexOf(root) < 0 && opts.closeOutside !== false) close();
    });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && s.open) close(); });

    if (opts.form) {
      opts.form.addEventListener('submit', (e) => {
        if (!s.start || !s.end) { e.preventDefault(); open('cal'); hint(s.start ? 'Tap the day you leave.' : 'Choose your arrival date first.', true); }
      });
    }

    paintFields();
    return { get, open, close, setMini, set(v) { Object.assign(s, v); changed(); } };
  }

  window.ECBook = { CFG, call, boot, loadMonths, full, Picker, iso, parse, addDays, nightsBetween, short, nice, plural, money, esc, today, guestsLabel, NO_SIGNAL };
})();
