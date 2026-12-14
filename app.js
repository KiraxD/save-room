/* SAVE ROOM · booking logic
   Availability comes from the room's own booking sheet. With `endpoint` set in
   config.js that sheet is a live Google Sheet behind an Apps Script web app, so
   two people cannot book the same hour. Without it, the site falls back to
   schedule.json, which only works for one device at a time.

   Nothing here invents availability: every taken hour is a real row. */

(function () {
  'use strict';

  var CFG = window.SAVE_ROOM_CONFIG || {};
  var API = String(CFG.endpoint || '').trim();
  var TZ = CFG.timezone || 'Asia/Kolkata';
  var OPEN = CFG.openHour, CLOSE = CFG.closeHour;
  var PRICE = CFG.pricePerHour;
  var HOURS = [];
  for (var i = OPEN; i < CLOSE; i++) HOURS.push(i);

  var STORE_KEY = 'saveroom.requests.v1';
  var OPEN_DATE = /^\d{4}-\d{2}-\d{2}$/.test(String(CFG.openDate || '')) ? String(CFG.openDate) : '';
  var state = { booked: [], closedDates: [], loaded: false, date: null, start: null, hours: 1, requests: [], failed: false };

  function $(sel, root) { return (root || document).querySelector(sel); }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hh(h) { return pad(h) + ':00'; }

  function nowZoned() {
    var fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    });
    var p = {};
    fmt.formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
    return { date: p.year + '-' + p.month + '-' + p.day, minutes: (+p.hour) * 60 + (+p.minute) };
  }
  function addDays(iso, n) {
    var d = new Date(iso + 'T12:00:00');
    d.setDate(d.getDate() + n);
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function notOpenYet(date) { return !!OPEN_DATE && String(date) < OPEN_DATE; }
  function firstDay() { var t = nowZoned().date; return notOpenYet(t) ? OPEN_DATE : t; }
  function prettyDate(iso, long) {
    return new Date(iso + 'T12:00:00').toLocaleDateString('en-IN',
      long ? { weekday: 'long', day: 'numeric', month: 'long' } : { weekday: 'short', day: 'numeric', month: 'short' });
  }
  function shortDay(iso) {
    return new Date(iso + 'T12:00:00').toLocaleDateString('en-IN', { weekday: 'short' }).toUpperCase();
  }
  function dayNum(iso) { return new Date(iso + 'T12:00:00').getDate(); }

  /* ---------- availability ---------- */

  function occupiedMap(date) {
    var set = {};
    state.booked.forEach(function (b) {
      if (b.date !== date) return;
      for (var h = 0; h < b.hours; h++) set[b.startHour + h] = true;
    });
    return set;
  }
  function isClosed(date) { return state.closedDates.indexOf(date) !== -1; }
  function dayBookedHours(date) {
    return state.booked.reduce(function (sum, b) { return b.date === date ? sum + b.hours : sum; }, 0);
  }
  function remainingCapacity(date) {
    return Math.max(0, (CFG.maxHoursPerDay || 24) - dayBookedHours(date));
  }
  function freeRun(date, start) {
    if (isClosed(date)) return 0;
    var occ = occupiedMap(date), run = 0, cap = remainingCapacity(date);
    for (var h = start; h < CLOSE && run < cap; h++) {
      if (occ[h]) break;
      run++;
      if (run >= CFG.maxHours) break;
    }
    return run;
  }
  function startAllowed(date, start) {
    var now = nowZoned();
    if (notOpenYet(date)) return false;
    if (date < now.date) return false;
    if (date === now.date && start * 60 < now.minutes + (CFG.leadMinutes || 0)) return false;
    return true;
  }
  function openHoursOn(date) {
    if (isClosed(date) || notOpenYet(date)) return 0;
    var occ = occupiedMap(date), free = 0, now = nowZoned();
    HOURS.forEach(function (h) {
      if (occ[h]) return;
      if (date === now.date && h * 60 < now.minutes) return;
      free++;
    });
    return Math.min(free, remainingCapacity(date));
  }
  function nextOpenHour(date) {
    for (var k = 0; k < HOURS.length; k++) {
      var h = HOURS[k];
      if (freeRun(date, h) > 0 && startAllowed(date, h)) return h;
    }
    return null;
  }

  /* ---------- data ---------- */

  function normalise(raw) {
    var out = { booked: [], closedDates: [] };
    if (!raw || typeof raw !== 'object') return out;
    if (Array.isArray(raw.closedDates)) {
      out.closedDates = raw.closedDates.filter(function (d) { return /^\d{4}-\d{2}-\d{2}$/.test(d); });
    }
    if (Array.isArray(raw.booked)) {
      raw.booked.forEach(function (b) {
        if (!b || !/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) return;
        var start = parseInt(String(b.start || '').slice(0, 2), 10);
        var hours = parseInt(b.hours, 10);
        if (isNaN(start) || start < OPEN || start >= CLOSE) return;
        if (isNaN(hours) || hours < 1) return;
        out.booked.push({ date: b.date, startHour: start, hours: Math.min(hours, CLOSE - start) });
      });
    }
    return out;
  }

  function loadAvailability() {
    var url = API
      ? API + (API.indexOf('?') === -1 ? '?' : '&') + 't=' + Date.now()
      : 'schedule.json?t=' + Date.now();
    return fetch(url, { cache: 'no-store', method: 'GET' })
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); })
      .then(function (d) { return normalise(d); })
      .catch(function () { return { booked: [], closedDates: [], failed: true }; });
  }

  function loadRequests() {
    try {
      var raw = JSON.parse(localStorage.getItem(STORE_KEY) || '[]');
      return Array.isArray(raw) ? raw : [];
    } catch (e) { return []; }
  }
  function saveRequests() {
    try { localStorage.setItem(STORE_KEY, JSON.stringify(state.requests.slice(-20))); } catch (e) {}
  }

  /* ---------- render: day strip ---------- */

  function renderDays() {
    var wrap = $('#dayChips');
    if (!wrap) return;
    wrap.innerHTML = '';
    var today = firstDay();
    var opensToday = notOpenYet(nowZoned().date);
    for (var n = 0; n < (CFG.advanceDays || 7); n++) {
      var iso = addDays(today, n);
      var closed = isClosed(iso);
      var free = openHoursOn(iso);
      var b = el('button', 'day');
      b.type = 'button';
      b.setAttribute('aria-pressed', String(iso === state.date));
      if (closed || free === 0) b.disabled = true;
      b.innerHTML = '<span class="day-top">' + (n === 0 ? (opensToday ? 'OPENS' : 'TODAY') : shortDay(iso)) + '</span>' +
        '<span class="day-num">' + dayNum(iso) + '</span>' +
        '<span class="day-sub">' + (closed ? 'closed' : (free === 0 ? 'full' : free + 'h open')) + '</span>';
      b.addEventListener('click', function (iso) {
        return function () {
          state.date = iso;
          state.start = null;
          state.hours = 1;
          renderDays(); renderSlots(); renderDurations(); renderSummary();
        };
      }(iso));
      wrap.appendChild(b);
    }
  }

  /* ---------- render: slot grid ---------- */

  function renderSlots() {
    var wrap = $('#slotGrid');
    if (!wrap) return;
    wrap.innerHTML = '';
    var occ = occupiedMap(state.date);
    HOURS.forEach(function (h) {
      var booked = !!occ[h];
      var past = !startAllowed(state.date, h);
      var b = el('button', 'slot');
      b.type = 'button';
      var label = booked ? 'booked' : (past ? 'past' : 'open');
      b.innerHTML = '<span class="slot-time">' + hh(h) + '</span><span class="slot-state">' + label + '</span>';
      if (booked || past || freeRun(state.date, h) === 0) {
        b.disabled = true;
        b.classList.add(booked ? 'is-booked' : 'is-off');
      } else {
        b.setAttribute('aria-pressed', String(state.start === h));
        b.addEventListener('click', function (h) {
          return function () {
            state.start = h;
            var run = freeRun(state.date, h);
            if (state.hours > run) state.hours = Math.min(run, CFG.maxHours);
            renderSlots(); renderDurations(); renderSummary();
          };
        }(h));
      }
      wrap.appendChild(b);
    });
    var empty = $('#slotEmpty');
    if (empty) empty.hidden = openHoursOn(state.date) > 0;
  }

  function renderDurations() {
    var wrap = $('#durRow');
    if (!wrap) return;
    wrap.innerHTML = '';
    var run = state.start == null ? 0 : freeRun(state.date, state.start);
    for (var n = CFG.minHours || 1; n <= CFG.maxHours; n++) {
      var b = el('button', 'dur');
      b.type = 'button';
      b.textContent = n + (n === 1 ? ' hour' : ' hours');
      b.disabled = run < n;
      b.setAttribute('aria-pressed', String(state.hours === n));
      b.addEventListener('click', function (n) {
        return function () { state.hours = n; renderDurations(); renderSummary(); };
      }(n));
      wrap.appendChild(b);
    }
  }

  function renderSummary() {
    var has = state.start != null && state.date;
    var set = function (sel, txt) { var n = $(sel); if (n) n.textContent = txt; };
    set('#sumDate', has ? prettyDate(state.date, true) : 'Pick a day');
    set('#sumTime', has ? hh(state.start) + ' to ' + hh(state.start + state.hours) : 'Pick a slot');
    set('#sumHours', has ? state.hours + (state.hours === 1 ? ' hour' : ' hours') : '1 hour');
    set('#sumTotal', has ? 'Rs ' + (state.hours * PRICE) : 'Rs ' + PRICE);
    var btn = $('#bookBtn');
    if (btn) btn.disabled = !has;
    var note = $('#sumNote');
    if (note) note.textContent = has ? 'Rate: Rs ' + PRICE + ' an hour' : 'Slots are hourly, Rs ' + PRICE + ' each.';
  }

  /* ---------- render: hero + board ---------- */

  function renderTrack(node, date) {
    if (!node) return;
    node.innerHTML = '';
    node.style.setProperty('--n', HOURS.length);
    var occ = occupiedMap(date), now = nowZoned();
    HOURS.forEach(function (h) {
      var c = el('i');
      if (occ[h]) c.className = 'is-booked';
      else if (date === now.date && h * 60 < now.minutes) c.className = 'is-past';
      c.title = hh(h) + (occ[h] ? ' booked' : ' open');
      node.appendChild(c);
    });
    var scale = node.parentNode ? node.parentNode.querySelector('.track-scale') : null;
    if (scale) {
      scale.innerHTML = '';
      scale.style.setProperty('--n', HOURS.length);
      HOURS.forEach(function (h) {
        var sp = el('span', null, h % 3 === 0 ? pad(h) : '');
        scale.appendChild(sp);
      });
    }
  }

  function renderHero() {
    var today = firstDay();
    var day = today;
    var label = prettyDate(today, false).toUpperCase();
    var open = openHoursOn(today);
    var next = nextOpenHour(today);
    if (open === 0) {
      var t = addDays(today, 1);
      if (!isClosed(t) && openHoursOn(t) > 0) {
        day = t;
        label = 'TOMORROW \u00B7 ' + prettyDate(t, false).toUpperCase();
        open = openHoursOn(t);
        next = nextOpenHour(t);
      }
    }
    var set = function (sel, txt) { var n = $(sel); if (n) n.textContent = txt; };
    if (notOpenYet(nowZoned().date)) {
      set('#todayLabel', 'OPENS ' + label);
      set('#heroOpen', 'Taking bookings');
      set('#heroNext', 'First slot 00:00 on ' + prettyDate(today, false));
      renderTrack($('#heroTrack'), day);
      return;
    }
    set('#todayLabel', label);
    set('#heroOpen', open === 0 ? 'Full today' : open + (open === 1 ? ' hour open' : ' hours open'));
    set('#heroNext', next == null ? 'Nothing free' : 'Next slot ' + hh(next));
    renderTrack($('#heroTrack'), day);
  }

  function renderBoard() {
    var today = firstDay();
    var list = $('#boardList');
    if (!list) return;
    renderTrack($('#boardTrack'), today);
    list.innerHTML = '';
    var rows = state.booked.filter(function (b) { return b.date === today; })
      .sort(function (a, b) { return a.startHour - b.startHour; });
    if (!rows.length) {
      list.appendChild(el('p', 'board-empty', notOpenYet(nowZoned().date)
        ? 'The room opens on ' + prettyDate(today, true) + '. Nothing is booked yet, so every hour is free.'
        : (isClosed(today) ? 'The room is closed today.' : 'Nothing booked today. The whole day is open.')));
    } else {
      rows.forEach(function (b) {
        var row = el('div', 'board-row');
        row.appendChild(el('span', 'board-time', hh(b.startHour) + ' to ' + hh(b.startHour + b.hours)));
        row.appendChild(el('span', 'board-what', b.hours + (b.hours === 1 ? ' hour' : ' hours')));
        row.appendChild(el('span', 'board-tag', 'taken'));
        list.appendChild(row);
      });
      var free = openHoursOn(today);
      var now = nowZoned();
      var closedForToday = now.date === today && now.minutes >= CLOSE * 60;
      list.appendChild(el('p', 'board-note', closedForToday
        ? 'Nothing left today. Tomorrow takes bookings again.'
        : (free === 0
            ? 'Today is full: ' + dayBookedHours(today) + ' of ' + (CFG.maxHoursPerDay || 24) + ' hours booked.'
            : dayBookedHours(today) + ' of ' + (CFG.maxHoursPerDay || 24) + ' hours booked today, ' + free + ' still open.')));
    }
    renderMyRequests();
  }

  function renderMyRequests() {
    var wrap = $('#myRequests');
    if (!wrap) return;
    var mine = state.requests.slice().reverse();
    wrap.innerHTML = '';
    if (!mine.length) { wrap.hidden = true; return; }
    wrap.hidden = false;
    $('#myRequestsCount').textContent = mine.length;
    var list = $('#myRequestsList');
    list.innerHTML = '';
    mine.slice(0, 5).forEach(function (r) {
      var row = el('div', 'req-row');
      row.appendChild(el('span', 'req-ref', r.ref));
      row.appendChild(el('span', 'req-when', prettyDate(r.date, false) + ' \u00B7 ' + r.start + ' \u00B7 ' + r.hours + 'h'));
      row.appendChild(el('span', 'req-state', r.confirmed ? 'confirmed' : 'held'));
      list.appendChild(row);
    });
  }

  function renderAll() {
    renderDays(); renderSlots(); renderDurations(); renderSummary();
    renderHero(); renderBoard();
  }

  /* ---------- booking ---------- */

  function phoneOk(v) {
    var digits = String(v || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.indexOf('91') === 0) digits = digits.slice(2);
    return digits.length === 10 && /^[6-9]/.test(digits);
  }
  function cleanPhone(v) {
    var digits = String(v || '').replace(/\D/g, '');
    if (digits.length === 12 && digits.indexOf('91') === 0) digits = digits.slice(2);
    return digits;
  }
  function refCode() {
    var a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789', s = '';
    for (var i = 0; i < 4; i++) s += a.charAt(Math.floor(Math.random() * a.length));
    return 'SR-' + s;
  }
  function endTime(r) {
    return hh(parseInt(String(r.start).slice(0, 2), 10) + r.hours);
  }
  function requestMessage(r) {
    return 'Hi ' + CFG.brand + ', I want to book the room.\n' +
      'Ref: ' + r.ref + '\n' +
      'Day: ' + prettyDate(r.date, true) + '\n' +
      'Time: ' + r.start + ' to ' + endTime(r) + ' (' + r.hours + (r.hours === 1 ? ' hour' : ' hours') + ')\n' +
      'Name: ' + r.name + '\n' +
      'Phone: ' + r.phone;
  }

  function showConfirmation(r) {
    var box = $('#confirmation');
    if (!box) return;
    box.hidden = false;
    box.innerHTML = '';
    var head = el('div', 'conf-head');
    head.appendChild(el('span', 'conf-label', CFG.autoConfirm ? 'Booked' : 'Hour held'));
    head.appendChild(el('span', 'conf-ref', r.ref));
    box.appendChild(head);

    var dl = el('dl', 'conf-list');
    [['Day', prettyDate(r.date, true)], ['Time', r.start + ' to ' + endTime(r)], ['Hours', r.hours + 'h'],
     ['Total', 'Rs ' + r.hours * PRICE], ['Name', r.name]].forEach(function (pair) {
      dl.appendChild(el('dt', null, pair[0]));
      dl.appendChild(el('dd', null, pair[1]));
    });
    box.appendChild(dl);

    var actions = el('div', 'conf-actions');
    var phone = String(CFG.bookingPhone || '').replace(/\D/g, '');
    var msg = requestMessage(r);
    if (phone) {
      var wa = el('a', 'btn btn-solid', 'Send on WhatsApp');
      wa.href = 'https://wa.me/' + phone + '?text=' + encodeURIComponent(msg);
      wa.target = '_blank';
      wa.rel = 'noopener';
      actions.appendChild(wa);
    } else {
      var copy = el('button', 'btn btn-solid', 'Copy request');
      copy.type = 'button';
      copy.addEventListener('click', function () {
        navigator.clipboard.writeText(msg).then(function () {
          copy.textContent = 'Copied';
          setTimeout(function () { copy.textContent = 'Copy request'; }, 1800);
        });
      });
      actions.appendChild(copy);
    }
    box.appendChild(actions);
    box.appendChild(el('p', 'conf-note', CFG.autoConfirm
      ? 'That hour is now blocked for everyone else. Show ' + r.ref + ' at the room.'
      : 'That hour is held for you and shows as taken to everyone else. The room confirms on WhatsApp.'));
    box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function afterBooking(r) {
    state.requests.push(r);
    saveRequests();
    showConfirmation(r);
    renderMyRequests();
    state.start = null;
    state.hours = 1;
    var form = $('#bookForm');
    if (form) form.reset();
  }

  function bindForm() {
    var form = $('#bookForm');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var err = $('#formError');
      var btn = $('#bookBtn');
      var name = $('#fName').value.trim();
      var phone = $('#fPhone').value.trim();
      if (name.length < 2) { err.textContent = 'Add a name so the room knows who is coming.'; return; }
      if (!phoneOk(phone)) { err.textContent = 'Add a 10 digit mobile number.'; return; }
      if (state.start == null) { err.textContent = 'Pick a slot first.'; return; }
      if (freeRun(state.date, state.start) < state.hours) {
        err.textContent = 'That slot just filled up. Pick another time.';
        renderSlots(); renderDurations(); return;
      }
      err.textContent = '';

      var draft = {
        date: state.date,
        start: hh(state.start),
        hours: state.hours,
        name: name,
        phone: cleanPhone(phone)
      };

      if (!API) {
        draft.ref = refCode();
        draft.confirmed = false;
        afterBooking(draft);
        renderSlots(); renderDurations(); renderSummary();
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Holding your hour';
      fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify(draft)
      })
        .then(function (r) { return r.json(); })
        .then(function (res) {
          btn.textContent = 'Request this slot';
          if (!res || res.ok !== true) {
            if (res && res.reason === 'taken') {
              err.textContent = 'Someone took that hour a moment ago. Pick another.';
              refresh();
            } else {
              err.textContent = (res && res.message) || 'The booking sheet did not accept that. Try again.';
            }
            renderSummary();
            return;
          }
          draft.ref = res.ref || refCode();
          draft.confirmed = false;
          afterBooking(draft);
          refresh();
        })
        .catch(function () {
          btn.textContent = 'Request this slot';
          err.textContent = 'Could not reach the booking sheet. Check your connection and try again.';
          renderSummary();
        });
    });
  }

  /* ---------- refresh ---------- */

  var refreshing = false;
  function refresh() {
    if (refreshing) return;
    refreshing = true;
    loadAvailability().then(function (data) {
      refreshing = false;
      state.booked = data.booked;
      state.closedDates = data.closedDates;
      state.failed = !!data.failed;
      var stamp = $('#scheduleStamp');
      if (stamp) {
        stamp.textContent = state.failed
          ? 'The booking sheet is not answering right now. Try again in a moment.'
          : (CFG.autoConfirm
              ? 'Nothing is charged here. You pay by UPI after your session.'
              : 'Nothing is charged here. You pay by UPI after your session.');
      }
      if (state.start != null && freeRun(state.date, state.start) < state.hours) {
        state.start = null;
        state.hours = 1;
        var err = $('#formError');
        if (err && err.textContent === '') err.textContent = 'That hour was just taken. Pick another.';
      }
      renderAll();
    });
  }

  /* ---------- boot ---------- */

  function boot() {
    state.requests = loadRequests();
    state.date = firstDay();
    loadAvailability().then(function (data) {
      state.booked = data.booked;
      state.closedDates = data.closedDates;
      state.loaded = true;
      state.failed = !!data.failed;
      if (isClosed(state.date) || openHoursOn(state.date) === 0) {
        for (var n = 1; n < (CFG.advanceDays || 7); n++) {
          var iso = addDays(firstDay(), n);
          if (!isClosed(iso) && openHoursOn(iso) > 0) { state.date = iso; break; }
        }
      }
      renderAll();
      var stamp = $('#scheduleStamp');
      if (stamp && data.failed) stamp.textContent = 'The booking sheet is not answering right now. Try again in a moment.';
    });
    bindForm();
    var yr = $('#year'); if (yr) yr.textContent = new Date().getFullYear();
    var tel = $('#contactLine');
    if (tel && CFG.bookingPhone) tel.textContent = '+' + String(CFG.bookingPhone).replace(/\D/g, '');

    var every = (CFG.refreshSeconds || 0) * 1000;
    if (every > 0) {
      setInterval(function () {
        if (document.visibilityState === 'visible') refresh();
      }, every);
      document.addEventListener('visibilitychange', function () {
        if (document.visibilityState === 'visible') refresh();
      });
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
