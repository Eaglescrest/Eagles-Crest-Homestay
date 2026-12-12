/* Eagles Crest: the Pay and Reserve page (pay.html?t=<token>).

   A guest who reserves on book.html pays here. book.js holds the rooms with the booking
   engine's `cart` and opens this page with the token it returns. The same page opens from
   the guest's emails once B&B's pay link points here.

   It talks to the Bookings & Bridges `offer` function with that token:
     open     what is held, until when, and how Eagles Crest is paid (UPI, bank transfer)
     claim    "I have paid", with the amount and the payment screenshot
     abandon  "Change dates": the held rooms are let go first, so the guest is not
              refused their own rooms on the Book page

   Eagles Crest takes UPI and bank transfer, not cards. The engine decides everything that
   matters (whether the rooms are still free, what is due, whether a payment counts); this
   page shows what it says and adds nothing up. Adapted from Namah Stay's live pay page. */
(() => {
  'use strict';

  const CFG = window.EC || {};
  const root = document.querySelector('[data-pay]');
  if (!root) return;

  const $ = (s) => document.querySelector(s);
  const track = (ev, params) => { try { if (window.gtag) window.gtag('event', ev, params || {}); } catch (e) { /* no analytics */ } };
  const NO_SIGNAL = 'We could not reach the booking system. Please check your connection and try again.';
  const TOKEN = new URLSearchParams(location.search).get('t') || '';
  const box = $('#pay');
  const side = $('#pay-side');

  let O = null;            // the booking, as the engine gives it
  let skew = 0;            // the engine's clock less this device's
  let sentBy = '';
  let proof = null;
  let proofName = '';
  let ticking = null;
  let opening = false;

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = (n) => '₹' + (Math.round(Number(n) * 100) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 });
  const day = (s) => new Date(String(s).slice(0, 10) + 'T12:00:00');
  const nice = (s, long) => day(s).toLocaleDateString('en-GB', long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
  const plural = (n, one, many) => n + ' ' + (n === 1 ? one : (many || one + 's'));
  const cap1 = (s) => String(s).replace(/^./, (c) => c.toUpperCase());
  const amountOK = (n) => n != null && n !== '' && isFinite(+n) && +n >= 0;
  const waLink = (text) => 'https://wa.me/' + (CFG.whatsapp || '') + '?text=' + encodeURIComponent(text);
  const ROOM = (code) => (CFG.rooms || {})[code] || {};

  function call(action, extra) {
    const ctl = window.AbortController ? new AbortController() : null;
    const t = ctl ? setTimeout(() => ctl.abort(), 20000) : null;
    return fetch(CFG.offer, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: ctl ? ctl.signal : undefined,
      body: JSON.stringify(Object.assign({ token: TOKEN, action }, extra || {})),
    })
      .then((r) => r.json().then((b) => {
        if (!b || typeof b !== 'object') throw new Error('bad');
        return { ok: r.ok && b.ok !== false, status: r.status, body: b };
      }))
      .catch(() => ({ ok: false, status: 0, body: { error: NO_SIGNAL } }))
      .finally(() => { if (t) clearTimeout(t); });
  }

  /* ---------------- reading the booking ---------------- */
  const P = () => O.property || {};
  const lines = () => O.lines || [];
  const total = (k) => lines().reduce((n, l) => n + (+l[k] || 0), 0);
  const ref = () => (O && (O.booking_ref || O.ref)) || '';
  const code = (l) => String(l.category || l.code || '').toUpperCase();
  const isCottage = () => lines().some((l) => code(l) === 'FULL-COTTAGE');
  const what = () => (isCottage() ? 'the Full Cottage' : lines().length > 1 ? 'your rooms' : 'your room');
  const lineTotal = (l) => (amountOK(l.total) ? +l.total : Math.round(((+l.room_total || 0) - (+l.discount || 0) + (+l.tax || 0)) * 100) / 100);
  const due = () => Math.max(0, +O.total - (+O.paid || 0));
  const payNow = () => ((+O.paid > 0 || !(+O.deposit > 0)) ? due() : Math.min(due(), +O.deposit));
  const kids = () => total('infants') + total('children');
  const guests = () => plural(total('adults'), 'adult') + (kids() ? ', ' + plural(kids(), 'child', 'children') + ' under 5' : '');
  const nameOf = (l) => ROOM(code(l)).name || l.name || l.category;
  const name = () => {
    const n = {};
    lines().forEach((l) => { n[nameOf(l)] = (n[nameOf(l)] || 0) + 1; });
    return Object.keys(n).map((k) => (n[k] > 1 ? n[k] + ' × ' + k : k)).join(' and ') || 'Your stay';
  };
  const canRebook = () => O && (O.kind === 'cart' || O.from_page);
  function bookLink() {
    const base = CFG.book || 'book.html';
    if (!O || !O.stay_from || !O.stay_to) return base;
    const q = new URLSearchParams({ checkin: String(O.stay_from).slice(0, 10), checkout: String(O.stay_to).slice(0, 10), adults: String(Math.max(1, total('adults'))) });
    if (kids()) q.set('children', String(kids()));
    if (lines().length === 1) q.set('stay', code(lines()[0]));
    return base + '?' + q.toString();
  }
  // how Eagles Crest is paid, as set in the booking system: a way switched off there is not shown
  function payWays() {
    const pay = O.pay || {};
    const m = Array.isArray(pay.methods) ? pay.methods : null;
    const upi = (!m || m.indexOf('upi') > -1) && pay.upi_vpa ? pay.upi_vpa : '';
    const bank = (!m || m.indexOf('bank_transfer') > -1) ? bankRows(pay.bank_details) : [];
    return { upi, upiName: upi ? pay.upi_name || '' : '', bank, note: pay.note || '' };
  }
  function bankRows(d) {
    const order = ['account name', 'account number', 'ifsc', 'bank', 'branch', 'swift'];
    return Object.keys(d || {}).filter((k) => d[k]).map((k) => [k, d[k]])
      .sort((a, b) => ((order.indexOf(a[0].toLowerCase()) + 1) || 9) - ((order.indexOf(b[0].toLowerCase()) + 1) || 9));
  }
  const keyLabel = (k) => (/^(ifsc|swift|upi)$/i.test(k) ? k.toUpperCase() : cap1(k.replace(/_/g, ' ')));

  /* ---------------- the summary card ---------------- */
  function drawSide() {
    const first = lines()[0];
    const pic = (first && ((ROOM(code(first)).photos || [])[0] || [])[0]) || 'images/booking/cottage-1.jpg';
    const paid = +O.paid || 0;
    const claimed = +O.claimed || 0;
    const rest = Math.max(0, due() - (claimed > 0 ? claimed : paid > 0 ? 0 : payNow()));
    const rows = lines().map((l) => {
      const who = plural(+l.adults || 0, 'adult') + ((+l.infants || 0) + (+l.children || 0) ? ', ' + plural((+l.infants || 0) + (+l.children || 0), 'child', 'children') : '') + (+l.extra_adults ? ', extra mattress' : '');
      return '<div><dt>' + esc(nameOf(l)) + '<small>' + plural(+l.nights || 1, 'night') + ', ' + esc(who) + '</small></dt><dd>' + money(lineTotal(l)) + '</dd></div>';
    }).join('');
    side.hidden = false;
    side.innerHTML =
      '<img class="pay__photo" src="' + esc(pic) + '" alt="" width="640" height="427">' +
      '<p class="bk__sidehead">' + esc(name()) + '</p>' +
      (ref() ? '<p class="pay__ref">Booking reference <b>' + esc(ref()) + '</b></p>' : '') +
      '<dl class="bk__sum">' +
      '<div><dt>Arrival</dt><dd>' + nice(O.stay_from) + '<small>from ' + esc(P().check_in_time || '1:00 PM') + '</small></dd></div>' +
      '<div><dt>Departure</dt><dd>' + nice(O.stay_to) + '<small>by ' + esc(P().check_out_time || '11:00 AM') + '</small></dd></div>' +
      '<div><dt>Guests</dt><dd>' + guests() + '</dd></div></dl>' +
      '<dl class="bk__sum bk__sum--money">' + rows +
      '<div class="bk__total"><dt>Total</dt><dd>' + money(O.total) + '</dd></div>' +
      (paid > 0 ? '<div><dt>Paid</dt><dd>− ' + money(paid) + '</dd></div>' : '') +
      (claimed > 0 ? '<div><dt>Being checked</dt><dd>' + money(claimed) + '</dd></div>' : '') +
      (!paid && !claimed && +O.deposit > 0 && +O.deposit < +O.total - 0.5 ? '<div class="bk__now"><dt>Pay now' + (O.deposit_pct != null ? ' (' + esc(O.deposit_pct) + '%)' : '') + '</dt><dd>' + money(O.deposit) + '</dd></div>' : '') +
      (rest > 0.5 ? '<div><dt>At check-in</dt><dd>' + money(rest) + '</dd></div>' : '') +
      '</dl><p class="bk__fine">Room only. You pay Eagles Crest directly. There are no other charges for the stay.</p>';
  }

  /* ---------------- the page, by what the engine says ---------------- */
  const reach = () => '<p class="pay__reach">' +
    '<a class="bk__btn bk__btn--wa" href="' + waLink('Hello, it is about my booking at Eagles Crest' + (ref() ? ', ' + ref() : '') + '.') + '" target="_blank" rel="noopener">WhatsApp us</a>' +
    '<a class="bk__btn bk__btn--line" href="tel:' + esc(CFG.phone || '') + '">Call ' + esc(CFG.phoneShown || '') + '</a></p>';
  const card = (tick, head, body, extra) => '<div class="bk__step pay__card" role="status">' +
    (tick ? '<span class="pay__tick" aria-hidden="true">✓</span>' : '') + '<h2>' + esc(head) + '</h2>' + body + (extra || '') + '</div>';
  const setTitle = (h1) => { $('#pay-title').textContent = h1; document.title = h1 + ' | Eagles Crest Homestay Kufri'; };
  const againBtn = (back, label) => (back ? '<p><a class="bk__btn" href="' + esc(back) + '">' + label + '</a></p>' : '');
  const setSteps = (k) => root.querySelectorAll('.bk__steps li').forEach((li, i) => {
    li.classList.toggle('is-done', i < k - 1); li.classList.toggle('is-current', i === k - 1);
  });

  function fail(msg, retry) {
    setTitle('Your booking');
    side.hidden = true;
    box.innerHTML = card(false, 'We could not open this page', '<p>' + esc(msg) + '</p><p>' +
      (retry ? 'Your booking link still works. Try again in a moment.' : 'Open the full link from your email again, or ask us.') + '</p>',
    (retry ? '<p><button type="button" class="bk__btn" data-act="retry">Try again</button></p>' : '') + reach());
  }

  function draw() {
    clearTimeout(ticking);
    const back = canRebook() ? bookLink() : null;
    const claimed = +O.claimed > 0;
    const settled = due() <= 0.5;
    drawSide();
    setSteps(settled || claimed || O.status === 'accepted' ? 5 : 4);

    if (O.status === 'lost' || O.status === 'withdrawn') {
      setTitle('Your booking');
      box.innerHTML = O.newer
        ? card(false, 'We have sent you a new price', '<p>This price was replaced by a newer one for your dates.</p>', '<p><a class="bk__btn" href="pay.html?t=' + encodeURIComponent(O.newer) + '">See the new price</a></p>')
        : card(false, O.kind === 'cart' ? 'These dates are no longer held for you' : 'This price is closed', '<p>The dates may still be free. Choose them again to check.</p>', againBtn(back, 'Choose dates again') + reach());
      return;
    }
    if (O.booking_cancelled) {
      setTitle('Your booking');
      box.innerHTML = card(false, 'Your booking is cancelled', '<p>' + (ref() ? 'Reference <b>' + esc(ref()) + '</b>. ' : '') +
        (+O.refunded > 0 ? 'Your refund of <b>' + money(O.refunded) + '</b> is on its way. ' : '') + 'There is nothing more to pay.</p>', reach());
      return;
    }
    if (O.status === 'expired' && !settled && !claimed) {
      setTitle('Pay and reserve');
      box.innerHTML = card(false, O.kind === 'cart' ? 'The time to pay ran out' : 'This price has expired',
        '<p>' + (O.kind === 'cart' ? 'We held ' + what() + ' for you for a short time, and nothing was taken. ' : '') + 'The dates may still be free.</p>',
        againBtn(back, 'Check the dates again') + reach());
      return;
    }
    if (settled || O.status === 'accepted') {
      bought();
      setTitle('Your booking');
      box.innerHTML = card(true, 'Your stay is confirmed',
        '<p>' + (ref() ? 'Reference <b>' + esc(ref()) + '</b>. ' : '') + 'We look forward to welcoming you to Eagles Crest.</p>' +
        '<p>' + (settled ? '<b>Paid in full.</b> There is nothing more to do.' : claimed ? 'We are checking your payment of <b>' + money(O.claimed) + '</b>. You do not need to do anything.' : '<b>' + money(due()) + '</b> is due at check-in.') + '</p>' +
        '<p>Check-in is from ' + esc(P().check_in_time || '1:00 PM') + ' on ' + nice(O.stay_from, true) + '. <a href="' + esc(CFG.maps || '#') + '" target="_blank" rel="noopener">Open the location in Google Maps</a>. In heavy snow, a 4x4 is best for the last stretch.</p>', reach());
      return;
    }
    if (claimed) {
      setTitle('Your booking');
      box.innerHTML = card(true, 'We have your payment screenshot',
        '<p>We are checking your payment of <b>' + money(O.claimed) + '</b> with the bank, usually the same day, and will email you when it is confirmed. ' + cap1(what()) + ' stays held for you while we check.</p>' +
        (ref() ? '<p>Your booking reference is <b>' + esc(ref()) + '</b>.</p>' : ''), reach());
      return;
    }
    drawOpen(back);
  }

  function drawOpen(back) {
    setTitle('Pay and reserve');
    const ways = payWays();
    const now = payNow();
    const rest = due() - now;
    const direct = !!(ways.upi || ways.bank.length);
    if (!sentBy) sentBy = ways.upi ? 'UPI' : 'Bank transfer';
    const copyBtn = (v) => '<button type="button" class="pay__copy" data-copy="' + esc(v) + '"><span>Copy</span></button>';
    const banner = O.holds_rooms
      ? '<p class="pay__kept" role="status"><span>We are holding ' + what() + ' for you until <b>' + esc(timeAt(O.expires_at)) + '</b>.</span> <b class="pay__left" id="time-left"></b></p>'
      : '<p class="pay__kept" role="status"><span><b>Nothing is held for you yet.</b> This price stands until ' + nice(O.expires_at, true) + '. The dates go to whoever pays first.</span></p>';
    const lead = '<p>' + (rest > 0.5 ? 'Pay ' + money(now) + ' now to confirm ' + what() + '. The rest, ' + money(rest) + ', is paid at check-in.' : 'This confirms ' + what() + '.') + '</p>';
    let body;
    if (direct) {
      const bank = ways.bank.map((kv) => '<div class="pay__row"><span>' + esc(keyLabel(kv[0])) + '</span><b>' + esc(kv[1]) + '</b>' + (/number|ifsc|swift/i.test(kv[0]) ? copyBtn(kv[1]) : '<i></i>') + '</div>').join('');
      body =
        '<div class="bk__step"><h2><span class="pay__n">1</span>Pay ' + money(now) + '</h2>' + lead +
        '<div class="pay__box">' +
        (ways.upi ? '<div class="pay__row"><span>UPI ID</span><b>' + esc(ways.upi) + (ways.upiName ? '<small>The name shown is ' + esc(ways.upiName) + '</small>' : '') + '</b>' + copyBtn(ways.upi) + '</div>' : '') +
        (ways.upi && ways.bank.length ? '<p class="pay__or">Or by bank transfer</p>' : '') + bank + '</div>' +
        (ways.note ? '<p class="bk__small">' + esc(ways.note) + '</p>' : '') + '</div>' +
        '<div class="bk__step"><h2><span class="pay__n">2</span>Send us the screenshot</h2><p>We match it with the bank and confirm by email, usually the same day. ' +
        (O.holds_rooms ? cap1(what()) + ' stays held for you while we check.' : 'The dates are held for you from the moment you send it.') + '</p>' +
        '<div class="bk__row">' +
        '<div class="bk__field"><label for="amt">Amount paid</label><input id="amt" type="number" inputmode="decimal" min="1" step="any" value="' + esc(Math.round(now * 100) / 100) + '"></div>' +
        (ways.upi && ways.bank.length ? '<div class="bk__field"><span class="bk__label" id="by-l">Paid by</span><div class="bk__picks bk__picks--row" role="radiogroup" aria-labelledby="by-l">' +
          ['UPI', 'Bank transfer'].map((m) => '<label><input type="radio" name="by" value="' + m + '"' + (sentBy === m ? ' checked' : '') + '><span>' + m + '</span></label>').join('') + '</div></div>' : '') +
        '</div>' +
        (proof
          ? '<div class="pay__proof is-chosen">' + (/^data:image/.test(proof) ? '<img src="' + proof + '" alt="">' : '<span class="pay__pdf">PDF</span>') + '<span><b>' + esc(proofName || 'Screenshot') + '</b>Ready to send</span><button type="button" class="pay__copy" data-act="unproof"><span>Change</span></button></div>'
          : '<label class="pay__proof"><input id="proof" type="file" accept="image/*,application/pdf"><span><b>Add the screenshot</b>A photo or a PDF of the payment, so we can match it</span></label>') +
        '<p class="bk__error" id="pay-err" role="alert" hidden></p>' +
        '<button type="button" class="bk__btn bk__btn--block" data-act="claim">Send the screenshot</button></div>';
    } else {
      body = '<div class="bk__step"><h2>Pay ' + money(now) + '</h2>' + lead + '<p>Call or WhatsApp us for the payment details, and we will confirm ' + what() + ' for you.</p>' + reach() + '</div>';
    }
    const policy = P().cancellation || 'Cancel 30 or more days before check-in for a full refund. Cancel 15 to 29 days before check-in for a 50% refund. Cancel less than 15 days before check-in and the booking is not refunded.';
    box.innerHTML = banner + body +
      '<ul class="pay__terms">' +
      '<li><b>Cancellation.</b> ' + esc(policy) + '</li>' +
      '<li><b>Meals</b> are not in this price. Order them at the property.</li>' +
      '<li><b>Check-in</b> from ' + esc(P().check_in_time || '1:00 PM') + ', <b>check-out</b> by ' + esc(P().check_out_time || '11:00 AM') + '.</li></ul>' +
      (back ? '<p><button type="button" class="bk__btn bk__btn--line" data-act="change">Change dates or rooms</button></p>' : '');
    if (O.holds_rooms && O.expires_at) tick();
  }
  function timeAt(t) {
    try { return new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).format(new Date(t)); }
    catch (e) { return ''; }
  }

  // the time left, on the engine's clock
  function tick() {
    clearTimeout(ticking);
    const el = $('#time-left');
    if (!el) return;
    const left = Date.parse(O.expires_at) - (Date.now() + skew);
    if (left <= 0) {
      el.textContent = 'Time is up.';
      ticking = setTimeout(() => call('open').then((r) => { if (r.ok) { O = r.body; draw(); } }), 1500);
      return;
    }
    const s = Math.floor(left / 1000);
    el.textContent = s >= 3600 ? plural(Math.floor(s / 3600), 'hour') + ' left' : Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2) + ' left';
    el.classList.toggle('is-low', s < 300);
    ticking = setTimeout(tick, 1000 - (left % 1000));
  }

  function say(msg) {
    const e = $('#pay-err');
    if (!e) return;
    e.innerHTML = msg;
    e.hidden = false;
    e.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function bought() {
    const k = 'ec.bought.' + (ref() || TOKEN.slice(0, 12));
    try { if (sessionStorage.getItem(k)) return; sessionStorage.setItem(k, '1'); } catch (e) { /* private mode */ }
    track('purchase', { transaction_id: ref(), currency: 'INR', value: +O.total,
      items: lines().map((l) => ({ item_id: code(l), item_name: nameOf(l), price: lineTotal(l), quantity: 1 })) });
  }

  /* ---------------- the guest's moves ---------------- */
  function sendClaim(btn) {
    $('#pay-err').hidden = true;
    const amount = Math.round((+$('#amt').value || 0) * 100) / 100;
    if (!(amount > 0)) return say('Enter the amount you paid.');
    if (!proof) return say('Add the payment screenshot, so we can match it.');
    btn.disabled = true;
    btn.textContent = 'Sending…';
    track('add_payment_info', { currency: 'INR', value: amount, payment_type: sentBy });
    call('claim', { amount, proof, method: sentBy }).then((r) => {
      if (!r.ok) {
        btn.disabled = false;
        btn.textContent = 'Send the screenshot';
        if (r.status === 409 && r.body.sold_out) return soldOut(r.body.error);
        if (r.status === 410) return call('open').then((o) => { if (o.ok) { O = o.body; draw(); } });
        return say(esc(r.body.error || 'That did not send. Please try again.'));
      }
      O.claimed = (+O.claimed || 0) + amount;
      proof = null;
      draw();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }
  function soldOut(msg) {
    const back = canRebook() ? bookLink() : null;
    setTitle('Pay and reserve');
    box.innerHTML = card(false, msg || 'Those dates were just booked by someone else.', '<p>Nothing was taken from you. Other dates may be free.</p>', againBtn(back, 'Choose again') + reach());
  }
  // change my dates: held rooms are let go first, or the guest would be refused their own rooms
  function change(el) {
    const back = bookLink();
    el.disabled = true;
    el.textContent = 'One moment…';
    const go = () => { location.href = back; };
    if (O.kind === 'cart' && O.status !== 'accepted') call('abandon').then(go); else go();
  }
  function copy(text, btn) {
    const ok = () => { const label = btn.querySelector('span'); label.textContent = 'Copied'; setTimeout(() => { label.textContent = 'Copy'; }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(ok, () => {});
  }
  // a screenshot only has to show an amount, a reference and a date: made small, never over 8 MB
  function shrink(file) {
    return new Promise((res, rej) => {
      const toData = (blob) => {
        if (blob.size > 8 * 1024 * 1024) return rej(new Error('That file is too large. Please use a screenshot.'));
        const fr = new FileReader();
        fr.onload = () => res(fr.result);
        fr.onerror = () => rej(new Error('We could not read that file.'));
        fr.readAsDataURL(blob);
      };
      if (file.type === 'application/pdf') return toData(file);
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        const s = Math.min(1, 1200 / Math.max(img.width, img.height));
        const c = document.createElement('canvas');
        c.width = Math.round(img.width * s);
        c.height = Math.round(img.height * s);
        const g = c.getContext('2d');
        g.fillStyle = '#fff';
        g.fillRect(0, 0, c.width, c.height);
        g.drawImage(img, 0, 0, c.width, c.height);
        c.toBlob((b) => toData(b || file), 'image/jpeg', 0.72);
      };
      img.onerror = () => { URL.revokeObjectURL(url); rej(new Error('That file is not a picture. Try another, or a PDF.')); };
      img.src = url;
    });
  }

  document.addEventListener('click', (e) => {
    const c = e.target.closest('[data-copy]');
    if (c) { copy(c.getAttribute('data-copy'), c); return; }
    const a = e.target.closest('[data-act]');
    if (!a) return;
    const act = a.getAttribute('data-act');
    if (act === 'retry') start();
    else if (!O) return;
    else if (act === 'change') change(a);
    else if (act === 'claim') sendClaim(a);
    else if (act === 'unproof') { proof = null; draw(); }
  });
  document.addEventListener('change', (e) => {
    if (e.target.name === 'by') { sentBy = e.target.value; return; }
    if (e.target.id !== 'proof') return;
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    const amt = $('#amt') ? $('#amt').value : '';
    shrink(file)
      .then((d) => { proof = d; proofName = file.name || 'Screenshot'; draw(); if (amt && $('#amt')) $('#amt').value = amt; })
      .catch((err) => { proof = null; say(esc(err.message)); });
  });

  function start() {
    if (opening) return;
    if (!/^[0-9a-f]{64}$/.test(TOKEN)) return fail('This link is incomplete.');
    opening = true;
    box.innerHTML = '<p class="bk__wait">Opening your booking…</p>';
    call('open').then((r) => {
      opening = false;
      if (!r.ok) return fail(r.body.error || NO_SIGNAL, !r.status || r.status >= 500 || r.status === 429);
      O = r.body;
      skew = O.now ? Date.parse(O.now) - Date.now() : 0;
      draw();
    });
  }
  start();
})();
