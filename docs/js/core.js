/* Shared by all three pages: the data, the view kept in the address, dates and numbers,
   the page shell, and the sentences that are generated from the data.
   Nothing here draws a figure for a week later than the one it is asked about.
   Every number, date, and threshold comes from the data files when the page loads. */
(function () {
  'use strict';
  var D = window.REPORT_DATA, K = window.REPORT_CHECKS || null, C = window.Charts;
  var meta = D.meta, CY = String(meta.report_cycle), N = D.weeks.length;
  var M = meta.method || {};      // thresholds set in the pipeline code, exported with the data
  var others = meta.cycles.map(String).filter(function (c) { return c !== CY; }).sort().reverse();   // newest first
  var $ = function (id) { return document.getElementById(id); };

  /* ---------- dates ---------- */
  var DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  var DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  var MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function parse(iso) { var p = iso.split('-'); return new Date(Date.UTC(+p[0], +p[1] - 1, +p[2])); }
  var date = {
    long: function (iso) { var d = parse(iso); return DOW[d.getUTCDay()] + ', ' + MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear(); },
    med: function (iso) { var d = parse(iso); return MON[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear(); },
    short: function (iso) { var d = parse(iso); return MON[d.getUTCMonth()] + ' ' + d.getUTCDate(); },
    full: function (iso) { var d = parse(iso); return DAY[d.getUTCDay()] + ', ' + MONTH[d.getUTCMonth()] + ' ' + d.getUTCDate() + ', ' + d.getUTCFullYear(); },
    days: function (a, b) { return Math.round((parse(b) - parse(a)) / 864e5); },
    add: function (iso, n) { var d = parse(iso); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
  };
  function reportDate(w) { return D.weeks[w].report_date; }

  /* ---------- numbers ---------- */
  var MINUS = '−';
  function int(v) { return v === null || v === undefined ? 'n/a' : Math.round(v).toLocaleString('en-US'); }
  function one(v) { return v === null || v === undefined ? 'n/a' : (v < 0 ? MINUS : '') + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 }); }
  function signed(v) {
    if (v === null || v === undefined) return 'n/a';
    var r = Math.round(v);
    return (r > 0 ? '+' : r < 0 ? MINUS : '') + Math.abs(r).toLocaleString('en-US');
  }
  function signedOne(v) {
    if (v === null || v === undefined) return 'n/a';
    var r = Math.round(v * 10) / 10;
    return (r > 0 ? '+' : r < 0 ? MINUS : '') + Math.abs(r).toFixed(1);
  }
  function pctAbs(v) {          // v is a ratio; one decimal while it is small
    if (v === null || v === undefined || !isFinite(v)) return 'n/a';
    var a = Math.abs(v * 100);
    return (a >= 100 ? a.toFixed(0) : a.toFixed(1)) + '%';
  }
  function pct(v) {
    if (v === null || v === undefined || !isFinite(v)) return 'n/a';
    return (v > 0 ? '+' : v < 0 ? MINUS : '') + pctAbs(v);
  }
  var WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
  function word(n) { return n === Math.round(n) && n >= 0 && n < WORDS.length ? WORDS[n] : int(n); }
  function plain(v) { return v === null || v === undefined ? 'n/a' : String(Math.round(v * 100) / 100); }    // a threshold as written: 3, 2, 90
  function joinAnd(list) {
    if (list.length < 2) return list.join('');
    if (list.length === 2) return list[0] + ' and ' + list[1];
    return list.slice(0, -1).join(', ') + ', and ' + list[list.length - 1];
  }
  function lower(s) { return s.charAt(0).toLowerCase() + s.slice(1); }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  /* ---------- lookups ---------- */
  var stageByKey = {}, dimByKey = {};
  D.stages.forEach(function (s) { stageByKey[s.key] = s; });
  D.dims.forEach(function (d) { dimByKey[d.key] = d; });
  var ZERO = [];
  for (var z = 0; z < N; z++) ZERO.push(0);
  function series(stage, dim, value, cycle) {
    var s = D.pacing[stage];
    s = s && s[dim];
    s = s && s[value];
    return (s && s[String(cycle)]) || ZERO;
  }
  function compare(stage, dim, value, w, c) {
    var now = series(stage, dim, value, CY)[w], then = series(stage, dim, value, c)[w];
    return { now: now, then: then, diff: now - then, pct: then > 0 ? (now - then) / then : null };
  }
  function otherCycle(c) { return others.filter(function (o) { return o !== String(c); })[0]; }
  function valueLabel(dim, key) {
    var d = dimByKey[dim], hit = d && d.values.filter(function (v) { return v.key === key; })[0];
    return hit ? hit.label : key;
  }
  /* The stage a page leads with: deposits once the ratio method has enough to work with, applications
     once there are as many as a segment needs for its own rate, inquiries before that. */
  function leadStage(w, c) {
    var dep = compare('deposits', 'overall', 'All', w, c), app = compare('applications', 'overall', 'All', w, c);
    if (Math.max(dep.now, dep.then) >= M.ratio_min_deposits) return 'deposits';
    if (Math.max(app.now, app.then) >= M.cell_min) return 'applications';
    return 'inquiries';
  }
  /* A projection can be missing: a class cannot serve as a baseline before its own census. */
  function proj(w, c) {
    var a = D.projection[CY] && D.projection[CY][String(c)];
    return (a && a[w]) || null;
  }
  function model(w) { var m = D.model && D.model[CY] ? D.model[CY][w] : null; return m || null; }
  function modelOn(w) { var m = model(w); return !!(m && m.from_model); }
  /* The class that enrolled, for a finished class only. */
  function actual(cycle) {
    var v = meta.actual_enrolled ? meta.actual_enrolled[String(cycle)] : null;
    if (meta.finished && meta.finished[String(cycle)] === false) return null;
    return v === undefined ? null : v;
  }
  /* The projection a page leads with: the yield model in the weeks it is fitted, the pipeline
     otherwise, and nothing while the comparison class cannot yet serve as a baseline. */
  function headline(w, c) {
    var m = model(w), p = proj(w, c);
    if (m && m.from_model) return { method: 'Yield model', short: 'yield model', value: m.projected, lo: m.low, hi: m.high };
    if (p) return { method: 'Pipeline', short: 'pipeline method', value: p.pipeline, lo: null, hi: null };
    return null;
  }
  function eventOf(cycle, name) { return (meta.calendar[String(cycle)] || []).filter(function (e) { return e.event === name; })[0] || null; }
  function whyNoProjection(w, c) {
    var census = eventOf(c, 'census');
    if (census && reportDate(w) <= census.date) {
      return 'The ' + c + ' class had not reached census by this date, so its final enrollment was not yet known and nothing can be projected from it.';
    }
    return 'No projection was produced from the ' + c + ' class for this week.';
  }

  /* ---------- calendar ---------- */
  var EVENT = {
    ed1_deadline: { label: 'ED I deadline', short: 'ED I due', say: 'the Early Decision I deadline', priority: 3 },
    ed1_release: { label: 'ED I decisions', short: 'ED I out', say: 'Early Decision I decisions', priority: 3 },
    ed2_deadline: { label: 'ED II deadline', short: 'ED II due', say: 'the Early Decision II deadline', priority: 4 },
    rd_deadline: { label: 'RD deadline', short: 'RD due', say: 'the Regular Decision deadline', priority: 4 },
    ed2_release: { label: 'ED II decisions', short: 'ED II out', say: 'Early Decision II decisions', priority: 2 },
    rd_release: { label: 'RD decisions', short: 'RD out', say: 'Regular Decision decisions', priority: 5 },
    deposit_deadline: { label: 'Deposit deadline', short: 'Deposits due', say: 'the deposit deadline', priority: 5 },
    census: { label: 'Fall census', short: 'Census', say: 'fall census', priority: 2 }
  };
  var cal = {};
  (meta.calendar[CY] || []).forEach(function (e) { cal[e.event] = e; });
  var keyDateCache = {};
  function keyDates(cycle) {       // the report class unless another class is named
    cycle = String(cycle || CY);
    if (keyDateCache[cycle]) return keyDateCache[cycle];
    var byWeek = {}, keyDateList;
    (meta.calendar[cycle] || []).forEach(function (e) {
      if (!EVENT[e.event] || e.week === null || e.week === undefined) return;
      (byWeek[e.week] = byWeek[e.week] || []).push(e);
    });
    keyDateList = Object.keys(byWeek).map(Number).sort(function (a, b) { return a - b; }).map(function (wk) {
      var es = byWeek[wk], a = EVENT[es[0].event];
      var both = es.length === 2 && es[0].event === 'ed2_deadline' && es[1].event === 'rd_deadline';
      return {
        i: wk, date: es[0].date,
        label: both ? 'ED II and RD deadline' : es.map(function (e) { return EVENT[e.event].label; }).join(', '),
        short: both ? 'ED II, RD due' : EVENT[es[0].event].short,
        full: es.map(function (e) { return e.label; }).join(' and '),
        say: both ? 'the Early Decision II and Regular Decision deadlines' : a.say,
        priority: Math.max.apply(null, es.map(function (e) { return EVENT[e.event].priority; }))
      };
    });
    keyDateCache[cycle] = keyDateList;
    return keyDateList;
  }
  function nextEvent(w) {
    var rd = reportDate(w), list = keyDates();
    for (var k = 0; k < list.length; k++) {
      if (list[k].date >= rd) {
        var n = date.days(rd, list[k].date);
        return { key: list[k], days: n, text: n === 0 ? cap(list[k].say) + ': today' : n + (n === 1 ? ' day to ' : ' days to ') + list[k].say };
      }
    }
    var last = list[list.length - 1], after = date.days(last.date, rd);
    return { key: null, days: -after, text: after + (after === 1 ? ' day after ' : ' days after ') + last.say };
  }
  function eventWeek(name) { return cal[name] ? cal[name].week : null; }
  var phaseKeys = [];
  D.backtest.forEach(function (r) { if (phaseKeys.indexOf(r.phase) < 0) phaseKeys.push(r.phase); });
  phaseKeys.sort();
  function phaseFor(key) {
    var label = key.slice(2);
    return { n: +key.charAt(0), key: key, label: label, where: /reply window/i.test(label) ? 'in the reply window' : 'in the phase "' + label + '"' };
  }
  /* The same four phases the back-test uses. The reply window runs from Regular Decision offers to the deposit deadline. */
  function phaseOf(w) {
    var as = D.weeks[w].dates[CY];
    var n = as <= cal.ed1_release.date ? 1 : as <= cal.rd_release.date ? 2 : as <= cal.deposit_deadline.date ? 3 : 4;
    return phaseFor(phaseKeys.filter(function (p) { return p.charAt(0) === String(n); })[0] || (n + ' '));
  }
  /* Notes: an analyst's, or a decision release that fell on a different day in the comparison class. */
  function affects(nt) { return String(nt.affects || '').split(',').map(function (x) { return x.trim(); }).filter(Boolean); }
  function notesFor(cycle, w) {
    return (meta.notes || []).filter(function (nt) {
      return String(nt.cycle) === String(cycle) && (w === undefined || (w >= nt.first_week && w <= nt.last_week));
    });
  }
  function noteKind(nt) { return nt.kind === 'release' ? 'Release dates differ' : 'Analyst note'; }
  function noteStages(nt) {
    return joinAnd(affects(nt).map(function (k) { return stageByKey[k] ? lower(stageByKey[k].label) : k; }));
  }
  function monthTicks() {
    var out = [], last = -1;
    D.weeks.forEach(function (wk, i) {
      var mth = parse(wk.report_date).getUTCMonth();
      if (mth !== last) { out.push({ i: i, label: MON[mth] }); last = mth; }
    });
    return out;
  }

  /* ---------- the view, kept in the address so a link opens the same view ---------- */
  function normalize(st) {
    st.w = parseInt(st.w, 10);
    if (isNaN(st.w)) st.w = meta.default_week;
    st.w = Math.max(0, Math.min(N - 1, st.w));
    st.c = String(st.c);
    if (others.indexOf(st.c) < 0) st.c = others[0];
    if (!stageByKey[st.s]) st.s = leadStage(st.w, st.c);
    if (stageByKey[st.s].dims.indexOf(st.d) < 0) st.d = 'overall';
    var vals = dimByKey[st.d].values.map(function (v) { return v.key; });
    if (st.d === 'overall' || vals.indexOf(st.v) < 0) st.v = '';
    st.r = String(st.r) === '1' ? 1 : 0;
    return st;
  }
  function readState() {
    var st = { w: meta.default_week, c: others[0], s: null, d: 'overall', v: '', r: 0 }, section = null;
    var h = location.hash.replace(/^#/, '');
    if (h.indexOf('=') < 0) section = h || null;
    else h.split('&').forEach(function (pair) {
      var cut = pair.indexOf('='), k = pair.slice(0, cut), v = pair.slice(cut + 1);
      try { v = decodeURIComponent(v); } catch (e) { v = ''; }
      if (k === 'at') section = v;
      else if (st.hasOwnProperty(k)) st[k] = v;
    });
    normalize(st);
    st.section = section;
    return st;
  }
  function serialize(st) {
    return 'w=' + st.w + '&c=' + st.c + '&s=' + st.s + '&d=' + st.d + (st.v ? '&v=' + encodeURIComponent(st.v) : '') + '&r=' + st.r;
  }
  /* The address is rewritten a moment after the last change, not on every step, because a
     browser throttles a page that rewrites its address many times a second (a held arrow key). */
  var pendingHash = null, hashTimer = null;
  function flushState() {
    hashTimer = null;
    if (pendingHash === null || location.hash === pendingHash) return;
    try { history.replaceState(null, '', pendingHash); } catch (e) { location.hash = pendingHash; }
  }
  function writeState(st) {
    pendingHash = '#' + serialize(st);
    if (!hashTimer) hashTimer = window.setTimeout(flushState, 150);
  }
  window.addEventListener('pagehide', function () { if (hashTimer) { window.clearTimeout(hashTimer); flushState(); } });

  /* ---------- generated sentences ---------- */
  function gapWords(r, c) {
    if (r.diff > 0) return int(r.diff) + ' ahead of the ' + c + ' class';
    if (r.diff < 0) return int(-r.diff) + ' behind the ' + c + ' class';
    return 'level with the ' + c + ' class';
  }
  function shareWords(r, c) {
    if (r.pct === null) return gapWords(r, c);
    if (r.diff > 0) return pctAbs(r.pct) + ' ahead of the ' + c + ' class';
    if (r.diff < 0) return pctAbs(r.pct) + ' behind the ' + c + ' class';
    return 'level with the ' + c + ' class';
  }
  function gapShort(r) { return r.diff > 0 ? int(r.diff) + ' ahead' : r.diff < 0 ? int(-r.diff) + ' behind' : 'level'; }
  function shareShort(r) {
    if (r.pct === null) return gapShort(r);
    return r.diff > 0 ? pctAbs(r.pct) + ' ahead' : r.diff < 0 ? pctAbs(r.pct) + ' behind' : 'level';
  }
  function stageRows(w, c) {
    return D.stages.map(function (s) { var r = compare(s.key, 'overall', 'All', w, c); r.stage = s; return r; });
  }
  function headlineText(w, c) {
    var st = stageByKey[leadStage(w, c)], r = compare(st.key, 'overall', 'All', w, c);
    return st.label + ' stand at ' + int(r.now) + ', ' + gapWords(r, c) + ' on the same date';
  }
  function goalWords(value) {
    var goal = meta.class_goal.value, gap = Math.round(value) - goal;
    return gap === 0 ? 'right on the goal of ' + int(goal) : int(Math.abs(gap)) + (gap > 0 ? ' above' : ' below') + ' the goal of ' + int(goal);
  }
  function rangeWords(h) {
    var goal = meta.class_goal.value;
    return goal > h.hi ? 'is above that range' : goal < h.lo ? 'is below that range' : 'sits inside that range';
  }
  /* What the yield model's range does and does not cover, in the model's own terms. */
  function rangeNote() {
    return 'The range covers chance in how undecided admits reply plus the uncertainty in the fitted model. It holds the rest of the projection fixed.';
  }
  /* The round breakdown counts by the round a student applied in. The names come from the dimension itself. */
  function roundNote() {
    var d = dimByKey.round;
    if (!d || !d.values.length) return '';
    return '"' + d.label + '" is the round a student applied in. A student deferred from ' + d.values[0].label +
      ' and admitted later still counts under ' + d.values[0].label + '.';
  }
  function noteFinding(nt, w, c) {
    var keys = affects(nt).filter(function (k) { return stageByKey[k]; });
    if (!keys.length) return null;
    var text = 'Read the ' + noteStages(nt) + (keys.length > 1 ? ' comparisons' : ' comparison') + ' with care. ' +
      (nt.kind === 'release' ? '' : 'Analyst note on the ' + c + ' class: ') + nt.note;
    if (nt.kind !== 'release') {
      var o = otherCycle(c), r = compare(keys[0], 'overall', 'All', w, c), r2 = compare(keys[0], 'overall', 'All', w, o);
      if (r.pct !== null && r2.pct !== null && r.pct !== r2.pct) {
        text += ' This year looks ' + (r.pct > r2.pct ? 'stronger' : 'weaker') + ' against the ' + c + ' class (' + pct(r.pct) +
          ') than against the ' + o + ' class (' + pct(r2.pct) + ').';
      }
    }
    return { stage: keys[keys.length - 1], text: text };
  }
  function projectionSentence(w, c) {
    var h = headline(w, c), goal = meta.class_goal.value, text;
    if (!h) return 'There is no projection on the ' + c + ' baseline yet. ' + whyNoProjection(w, c);
    if (h.method === 'Yield model') {
      text = 'The yield model projects a class of ' + int(h.value) + ', with a ' + plain(M.range_pct) + '% range of ' + int(h.lo) + ' to ' + int(h.hi) +
        '. The goal of ' + int(goal) + ' ' + rangeWords(h) + '.';
    } else {
      text = 'The pipeline method projects a class of ' + int(h.value) + ', ' + goalWords(h.value) + '.';
    }
    text += ' The goal is invented for this example.';
    if (w < eventWeek('rd_release')) text += ' Regular Decision offers are not out yet, so this is a planning number, not a forecast.';
    return text;
  }
  function findings(w, c) {
    var out = [], rows = stageRows(w, c), cn = c + ' class';
    var rated = rows.filter(function (r) { return r.then >= M.cell_min; });
    var behind = rated.filter(function (r) { return r.diff < 0; }).sort(function (a, b) { return a.pct - b.pct; });
    var ahead = rated.filter(function (r) { return r.diff > 0; }).sort(function (a, b) { return b.pct - a.pct; });
    function gap(r, lead) {
      out.push({ kind: 'gap', stage: r.stage.key, target: 'pacing', go: 'Pacing',
        text: r.stage.label + ' are ' + lead + ': ' + int(r.now) + ' against ' + int(r.then) + ' for the ' + cn + ' on the same date, ' +
          (r.diff < 0 ? 'down ' : 'up ') + int(Math.abs(r.diff)) + ' (' + pctAbs(r.pct) + ').' });
    }
    if (behind.length) gap(behind[0], 'furthest behind');
    if (ahead.length) gap(ahead[0], 'furthest ahead');
    if (behind.length > 1 && !ahead.length) gap(behind[1], 'next furthest behind');
    if (ahead.length > 1 && !behind.length) gap(ahead[1], 'next furthest ahead');
    var fresh = rows.filter(function (r) { return r.then === 0 && r.now > 0; }).pop();
    if (fresh) {
      out.push({ kind: 'gap', stage: fresh.stage.key, target: 'pacing', go: 'Pacing',
        text: fresh.stage.label + ' have started: ' + int(fresh.now) + ' so far. The ' + cn + ' had none on the same date.' });
    }
    notesFor(c, w).forEach(function (nt) {
      var f = noteFinding(nt, w, c);
      if (f) out.push({ kind: 'warn', stage: f.stage, target: 'pacing', go: 'Pacing', text: f.text });
    });
    var dep = series('deposits', 'overall', 'All', CY), peak = 0, peakW = 0;
    for (var i = 0; i <= w; i++) if (dep[i] > peak) { peak = dep[i]; peakW = i; }
    if (peak - dep[w] >= 3) {
      out.push({ kind: 'melt', stage: 'deposits', target: 'pacing', go: 'Pacing',
        text: 'Net deposits peaked at ' + int(peak) + ' in the report of ' + date.short(reportDate(peakW)) + ' and have fallen by ' +
          int(peak - dep[w]) + ' since, as students cancelled.' });
    }
    out.push({ kind: 'proj', target: 'projection', go: 'Projection', text: projectionSentence(w, c) });
    var m = model(w);
    if (m && m.warning) out.push({ kind: 'warn', target: 'projection', go: 'Projection', text: 'The yield model is outside its experience this week. ' + m.warning });
    return out;
  }

  /* ---------- the back-test, like for like ----------
     A projection is compared only with others that learned from the same class or classes. */
  var METHODS = ['Pipeline', 'Yield model', 'Ratio'];
  var METHOD_SAY = { Pipeline: 'pipeline', 'Yield model': 'yield model', Ratio: 'ratio' };
  function back(cycle, phaseKey, basis, method) {
    return D.backtest.filter(function (r) {
      return String(r.cycle) === String(cycle) && r.phase === phaseKey && r.basis === basis && r.method === method;
    })[0] || null;
  }
  function backCycles() {
    var out = [];
    D.backtest.forEach(function (r) { if (out.indexOf(String(r.cycle)) < 0) out.push(String(r.cycle)); });
    return out.sort();
  }
  function bases(cycle) {            // single classes first, oldest first, then classes together
    var out = [];
    D.backtest.forEach(function (r) { if (String(r.cycle) === String(cycle) && out.indexOf(r.basis) < 0) out.push(r.basis); });
    return out.sort(function (a, b) { return (a.indexOf(',') >= 0) - (b.indexOf(',') >= 0) || (a < b ? -1 : a > b ? 1 : 0); });
  }
  function basisParts(basis) { return String(basis).split(',').map(function (x) { return x.trim(); }); }
  function basisWords(basis) {
    var parts = basisParts(basis);
    return parts.length === 1 ? 'the fall ' + parts[0] + ' class alone' : 'the fall ' + joinAnd(parts) + ' classes together';
  }
  function basisShort(basis) {
    var parts = basisParts(basis);
    return parts.length === 1 ? parts[0] + ' class' : joinAnd(parts) + ' classes together';
  }
  /* One sentence per class and basis, the methods side by side, with a plain statement
     wherever the simple SQL pipeline did as well as or better than the yield model. */
  function backSentence(cycle, basis, phase) {
    var rows = METHODS.map(function (mth) { return back(cycle, phase.key, basis, mth); }).filter(Boolean);
    if (!rows.length) return null;
    var parts = rows.map(function (r, k) {
      return k === 0 ? 'the ' + METHOD_SAY[r.method] + ' missed the fall ' + cycle + ' class by ' + one(r.mean_abs_error) + ' students on average ' + phase.where
        : 'the ' + METHOD_SAY[r.method] + ' by ' + one(r.mean_abs_error);
    });
    var text = 'Learning from ' + basisWords(basis) + ', ' + joinAnd(parts) + '.';
    var pipe = rows.filter(function (r) { return r.method === 'Pipeline'; })[0], ym = rows.filter(function (r) { return r.method === 'Yield model'; })[0];
    if (pipe && ym && pipe.mean_abs_error <= ym.mean_abs_error) {
      text += ' On this basis the simple SQL pipeline did ' + (pipe.mean_abs_error < ym.mean_abs_error ? 'better than' : 'as well as') + ' the yield model.';
    }
    if (ym && !pipe) text += ' The SQL methods learn from one class at a time, so they have no figure on this basis.';
    return text;
  }
  function coverage(cycle) {
    return (meta.range_coverage || []).filter(function (r) { return String(r.cycle) === String(cycle); })[0] || null;
  }
  function coverageSentence(cycle) {
    var r = coverage(cycle);
    if (!r) return null;
    return 'In the fall ' + cycle + ' back-test, the class that enrolled fell inside the yield model’s range in ' + r.inside + ' of ' + r.weeks + ' weeks.';
  }

  /* ---------- the pacing chart, shared by the report and the one-page summary ----------
     With reveal off, the report class's line stops at the report date and nothing later is passed on. */
  function pacingChart(st, o) {
    o = o || {};
    var w = st.w, c = st.c, oc = otherCycle(c), reveal = !!o.reveal;
    var dim = st.v ? st.d : 'overall', val = st.v || 'All';
    var mine = series(st.s, dim, val, CY), cmp = series(st.s, dim, val, c), third = series(st.s, dim, val, oc);
    var known = mine.map(function (v, i) { return i <= w ? v : null; });
    var kd = keyDates(), byWeek = {};
    kd.forEach(function (k) { byWeek[k.i] = k; });
    var notes = notesFor(c).filter(function (nt) { return affects(nt).indexOf(st.s) >= 0; });
    /* Shade every week a note covers, as one band where notes overlap or touch. */
    var shades = [];
    notes.map(function (nt) { return { from: nt.first_week, to: nt.last_week }; }).sort(function (a, b) { return a.from - b.from; }).forEach(function (sp) {
      var last = shades[shades.length - 1];
      if (last && sp.from <= last.to + 1) last.to = Math.max(last.to, sp.to); else shades.push(sp);
    });
    var list = [
      { label: oc + ' class', color: 'var(--context)', values: third, width: 1.5, endDot: false, endLabel: oc + ' class' },
      { label: c + ' class', color: 'var(--compare)', values: cmp, width: 2, endDot: false, endLabel: c + ' class' }
    ];
    if (reveal && w < N - 1) {
      list.push({ label: CY + ' class after the report date', color: 'var(--this-soft)', values: mine.map(function (v, i) { return i >= w ? v : null; }), width: 2, tip: false, endLabel: CY + ' class', strong: true });
    }
    list.push({ label: CY + ' class', color: 'var(--series-1)', values: known, tipValues: reveal ? mine : known, width: 2.5, strong: true });
    var legend = [
      { label: CY + ' class, through the report date', color: 'var(--series-1)' },
      { label: c + ' class (comparison)', color: 'var(--compare)' },
      { label: oc + ' class', color: 'var(--context)' }
    ];
    if (reveal && w < N - 1) legend.splice(1, 0, { label: CY + ' class, what happened next', color: 'var(--this-soft)' });
    if (shades.length) legend.push({ label: 'Weeks with a note on the ' + c + ' class', kind: 'band' });
    var rows = D.weeks.map(function (wk, i) {
      return [date.long(wk.report_date), i <= w || reveal ? int(mine[i]) : '', int(cmp[i]), int(third[i])];
    });
    return {
      options: {
        n: N, yMin: 0, height: o.height, xTicks: monthTicks(), series: list,
        markers: kd.map(function (k) { return { i: k.i, label: k.label, short: k.short, priority: k.priority }; }),
        report: { i: w, label: (o.compact ? '' : 'Report date ') + date.short(reportDate(w)) + ' · ' + (o.compact ? '' : CY + ' class ') + int(mine[w]) },
        shades: shades,
        focusIndex: w,
        tipHead: function (i) { return 'Report of ' + date.long(reportDate(i)); },
        tipExtra: function (i) {
          var extra = byWeek[i] ? [{ value: byWeek[i].full, name: date.short(byWeek[i].date) }] : [];
          notes.forEach(function (nt) { if (i >= nt.first_week && i <= nt.last_week) extra.push({ value: noteKind(nt), name: 'in the ' + c + ' class' }); });
          return extra;
        },
        ariaLabel: stageByKey[st.s].label + ' by weekly report: the ' + CY + ' class through ' + date.long(reportDate(w)) + ' at ' + int(mine[w]) +
          ', the ' + c + ' class at ' + int(cmp[w]) + ' and the ' + oc + ' class at ' + int(third[w]) + ' on the same date. Use the left and right arrow keys to read each week.'
      },
      legend: legend,
      notes: notes,
      table: { caption: stageByKey[st.s].label + ', running total by weekly report', columns: ['Report date', CY + ' class', c + ' class', oc + ' class'], rows: rows }
    };
  }

  /* ---------- page shell: status line, bar height, section tabs ---------- */
  function checksInfo() {
    if (!K || !K.total) return { text: 'checks not run', cls: '' };
    return { text: K.passed + ' of ' + K.total + ' checks passed', cls: K.passed === K.total ? 'ok' : 'bad' };
  }
  var bar = null, refresh = null;
  function measure() {
    bar = bar || document.querySelector('.bar');
    if (bar) document.documentElement.style.setProperty('--bar-h', Math.ceil(bar.getBoundingClientRect().height) + 'px');
  }
  function go(id) {
    var node = $(id);
    if (node && !node.hidden) node.scrollIntoView({ behavior: 'auto' });
    if (refresh) refresh();
  }
  function spy() {
    var tabs = $('tabs');
    bar = document.querySelector('.bar');
    if (!tabs || !bar) return;
    var links = Array.prototype.slice.call(tabs.querySelectorAll('a[data-sections]'));
    var map = [];
    links.forEach(function (link) {
      link.getAttribute('data-sections').split(' ').forEach(function (id) {
        var node = $(id);
        if (node) map.push({ node: node, link: link });
      });
    });
    if (!map.length) return;
    var waiting = false, last = null;
    function update() {
      waiting = false;
      var live = map.filter(function (m) { return !m.node.hidden; });
      if (!live.length) return;
      var line = bar.getBoundingClientRect().bottom + 32, hit = live[0];
      live.forEach(function (m) { if (m.node.getBoundingClientRect().top <= line) hit = m; });
      var doc = document.documentElement;
      if (window.innerHeight + window.pageYOffset >= doc.scrollHeight - 2) hit = live[live.length - 1];
      if (hit.link === last) return;
      last = hit.link;
      links.forEach(function (l) {
        if (l === last) l.setAttribute('aria-current', 'location'); else l.removeAttribute('aria-current');
      });
      if (tabs.scrollWidth > tabs.clientWidth) {
        var left = last.offsetLeft - 16, right = last.offsetLeft + last.offsetWidth + 16;
        if (left < tabs.scrollLeft) tabs.scrollLeft = Math.max(0, left);
        else if (right > tabs.scrollLeft + tabs.clientWidth) tabs.scrollLeft = right - tabs.clientWidth;
      }
    }
    // A short timer, not an animation frame: it also runs when the page is drawn but not in front.
    function queue() { if (!waiting) { waiting = true; window.setTimeout(update, 50); } }
    refresh = update;
    window.addEventListener('scroll', queue, { passive: true });
    window.addEventListener('resize', function () { measure(); queue(); });
    update();
  }
  /* A link marked data-scroll moves to a section without changing the address, because the
     address carries the view (week, comparison, stage) and must not be replaced by a section name. */
  document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest ? ev.target.closest('a[data-scroll]') : null;
    if (!a || !$(a.getAttribute('data-scroll'))) return;
    ev.preventDefault();
    go(a.getAttribute('data-scroll'));
  });
  function setStatus(text) {
    var node = $('status'), info = checksInfo();
    if (!node) return;
    node.className = 'status' + (info.cls ? ' ' + info.cls : '');
    C.clear(node);
    C.htmlEl('span', null, (text ? text + ' · ' : '') + info.text, node);
  }

  window.Pacing = {
    data: D, checks: K, meta: meta, method: M, CY: CY, N: N, others: others, $: $,
    date: date, reportDate: reportDate, MINUS: MINUS,
    word: word, plain: plain, joinAnd: joinAnd,
    int: int, one: one, signed: signed, signedOne: signedOne, pct: pct, pctAbs: pctAbs, lower: lower, cap: cap,
    stage: function (k) { return stageByKey[k]; }, dim: function (k) { return dimByKey[k]; },
    series: series, compare: compare, otherCycle: otherCycle, valueLabel: valueLabel, leadStage: leadStage,
    proj: proj, model: model, modelOn: modelOn, headline: headline, actual: actual, whyNoProjection: whyNoProjection, eventOf: eventOf,
    keyDates: keyDates, nextEvent: nextEvent, eventWeek: eventWeek, phaseOf: phaseOf, phaseFor: phaseFor, phaseKeys: phaseKeys,
    notesFor: notesFor, affects: affects, noteKind: noteKind, noteStages: noteStages, noteFinding: noteFinding, monthTicks: monthTicks,
    normalize: normalize, readState: readState, serialize: serialize, writeState: writeState,
    gapWords: gapWords, shareWords: shareWords, gapShort: gapShort, shareShort: shareShort, stageRows: stageRows, headlineText: headlineText,
    goalWords: goalWords, rangeWords: rangeWords, rangeNote: rangeNote, roundNote: roundNote, projectionSentence: projectionSentence,
    findings: findings, pacingChart: pacingChart,
    METHODS: METHODS, METHOD_SAY: METHOD_SAY, back: back, backCycles: backCycles, bases: bases, basisWords: basisWords, basisShort: basisShort,
    backSentence: backSentence, coverage: coverage, coverageSentence: coverageSentence,
    checksInfo: checksInfo, measure: measure, spy: spy, go: go, setStatus: setStatus
  };
})();
