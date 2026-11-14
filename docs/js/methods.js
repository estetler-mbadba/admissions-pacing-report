/* The methods page. The prose is fixed. Every count, date, threshold, and table is filled
   from the data files when the page loads. */
(function () {
  'use strict';
  var P = window.Pacing, C = window.Charts, D = P.data, meta = P.meta, CY = P.CY, N = P.N, M = P.method, K = P.checks;
  var $ = P.$, el = C.htmlEl, int = P.int, one = P.one, date = P.date;
  var S = P.readState();
  var cycles = meta.cycles.map(String);

  function text(id, value) { $(id).textContent = value; }
  function row(body, list, cls) {
    var tr = el('tr', cls || null, null, body);
    list.forEach(function (v, i) {
      var cell = el(i === 0 ? 'th' : 'td', null, v === null || v === undefined ? '' : v, tr);
      if (i === 0) cell.setAttribute('scope', 'row');
    });
    return tr;
  }
  function head(table, list) {
    var tr = el('tr', null, null, el('thead', null, null, table));
    list.forEach(function (h) { el('th', null, h, tr).setAttribute('scope', 'col'); });
    return el('tbody', null, null, table);
  }
  function left(table, columns) {          // text columns read from the left
    Array.prototype.forEach.call(table.querySelectorAll('tr'), function (tr) {
      columns.forEach(function (k) { if (tr.children[k]) tr.children[k].style.textAlign = 'left'; });
    });
  }
  function minus(n) { return n < 0 ? P.MINUS + int(-n) : int(n); }
  function classes(list) { return P.joinAnd(list) + (list.length === 1 ? ' class' : ' classes'); }
  function trained(m) { return 'the fall ' + classes(String(m.trained_on).split(',').map(function (x) { return x.trim(); })); }

  /* thresholds, as the pipeline exports them */
  Array.prototype.forEach.call(document.querySelectorAll('[data-m]'), function (n) { n.textContent = P.plain(M[n.getAttribute('data-m')]); });
  Array.prototype.forEach.call(document.querySelectorAll('[data-m-pct]'), function (n) { n.textContent = P.plain(M[n.getAttribute('data-m-pct')] * 100) + '%'; });

  var hash = location.hash.indexOf('=') >= 0 ? '#' + P.serialize(S) : '';
  ['brand', 'to-report', 'foot-report'].forEach(function (id) { $(id).href = 'index.html' + hash; });
  ['to-summary', 'foot-summary'].forEach(function (id) { $(id).href = 'summary.html' + hash; });
  P.setStatus(meta.generated_on ? 'Data built ' + date.med(meta.generated_on) : '');

  /* ---------- definitions ---------- */
  var done = cycles.filter(function (c) { return !meta.finished || meta.finished[c] !== false; });
  text('def-finding', P.cap(P.word(D.stages.length)) + ' stages are counted for ' + P.word(cycles.length) + ' entering classes, fall ' +
    cycles[0] + ' to fall ' + cycles[cycles.length - 1] + ', in ' + N + ' weekly reports from ' + date.long(P.reportDate(0)) + ' to ' + date.long(P.reportDate(N - 1)) + '.' +
    (meta.export_date ? ' The files are dated ' + date.med(meta.export_date) + '. By then ' + (done.length === cycles.length ? 'every class' : P.word(done.length) + ' of the classes') +
      ' had reached census, which is what makes a class finished.' : ''));
  D.stages.forEach(function (s) {
    row($('def-rows'), [s.label, s.definition, s.dims.filter(function (k) { return k !== 'overall'; }).map(function (k) { return P.dim(k).label; }).join(', ')]);
  });
  D.dims.forEach(function (d) {
    if (d.key === 'overall') return;
    row($('dim-rows'), [d.label, d.values.map(function (v) { return v.label; }).join(', ')]);
  });
  text('dim-sub', P.roundNote());
  var calBody = head($('cal-table'), ['Key date'].concat(cycles.map(function (c) { return c + ' class'; })).concat(['First ' + CY + ' report that includes it']));
  (meta.calendar[CY] || []).forEach(function (e) {
    var out = [e.label];
    cycles.forEach(function (c) { var hit = P.eventOf(c, e.event); out.push(hit ? date.med(hit.date) : ''); });
    out.push(e.week === null || e.week === undefined ? '' : date.long(P.reportDate(e.week)) + ' (week ' + (e.week + 1) + ')');
    row(calBody, out);
  });

  /* ---------- cleaning ---------- */
  text('clean-finding', P.cap(P.word($('rules').children.length)) + ' rules turn the raw exports into tables that can be counted. Each rule is one SQL statement, so each can be read, tested, and argued with on its own.');
  var steps = [];
  D.cleaning.forEach(function (r) { if (steps.indexOf(r.step) < 0) steps.push(r.step); });
  steps.sort(function (a, b) { return a - b; });
  function clean(cycle, step) { return D.cleaning.filter(function (r) { return String(r.cycle) === cycle && r.step === step; })[0] || null; }
  var cleanBody = head($('clean-table'), ['Step'].concat(cycles.map(function (c) { return c + ' class'; })));
  steps.forEach(function (st, k) {
    var any = clean(CY, st) || clean(cycles[0], st);
    row(cleanBody, [any.label].concat(cycles.map(function (c) { var r = clean(c, st); return r ? minus(r.n) : ''; })), any.n >= 0 && k > 0 ? 'total' : null);
  });
  var first = clean(CY, steps[0]), last = clean(CY, steps[steps.length - 1]);
  if (first && last) {
    text('clean-sub', 'The ' + CY + ' class starts with ' + int(first.n) + ' ' + P.lower(first.label) + ' and ends with ' + int(last.n) + ' ' + P.lower(last.label) + '.');
    var paced = P.series('applications', 'overall', 'All', CY)[N - 1];
    text('apps-two', 'For the fall ' + CY + ' class, the pacing stage "' + P.stage('applications').label + '" ends at ' + int(paced) +
      ': submitted applications, one per person. The total the college reported is ' + int(last.n) + '.');
  }

  /* ---------- reconciliation ---------- */
  var MEASURE = { applications: 'Applications', admits: 'Offers of admission', enrolled: 'Enrolled students', ed_applications: 'Early Decision applications', ed_admits: 'Early Decision offers' };
  var pub = meta.published || [];
  var matched = pub.filter(function (r) { return r.model_value === r.reported_value; }).length;
  var perClass = pub.filter(function (r) { return String(r.cycle) === CY; }).length;
  text('rec-finding', pub.length && matched === pub.length
    ? 'All ' + pub.length + ' reported totals are reproduced exactly: ' + P.word(perClass) + ' totals for each of ' + P.word(cycles.length) + ' classes.'
    : matched + ' of ' + pub.length + ' reported totals are reproduced exactly. The others are listed with their differences.');
  var recBody = head($('rec-table'), ['Class', 'Measure', 'Model total', 'Reported total', 'Difference', 'Source']);
  var measureOrder = Object.keys(MEASURE);
  function rank(r) { var k = measureOrder.indexOf(r.measure); return k < 0 ? measureOrder.length : k; }
  pub.slice().sort(function (a, b) { return a.cycle - b.cycle || rank(a) - rank(b); }).forEach(function (r) {
    var tr = row(recBody, [r.cycle + ' class', MEASURE[r.measure] || r.measure, int(r.model_value), int(r.reported_value), P.signed(r.model_value - r.reported_value), r.source]);
    tr.lastChild.style.cssText = 'white-space:normal;color:var(--ink-2)';
  });
  left($('rec-table'), [1, 5]);

  /* ---------- checks ---------- */
  if (!K || !K.checks) {
    text('checks-finding', 'Checks not run. Build the data with pipeline/checks.py and the full list appears here.');
    $('checks-card').hidden = true;
  } else {
    text('checks-finding', K.passed + ' of ' + K.total + ' checks passed when the data was last built' + (K.generated_on ? ', on ' + date.med(K.generated_on) : '') + '.' +
      (K.passed === K.total ? '' : ' Failed checks are marked FAIL.'));
    K.checks.forEach(function (c) {
      var tr = el('tr', null, null, $('checks-rows'));
      [c.group, c.name, c.passed ? 'Pass' : 'FAIL', c.detail].forEach(function (v) { el('td', null, v, tr); });
      if (!c.passed) tr.children[2].style.fontWeight = '650';
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-group]'), function (n) {
      var mine = K.checks.filter(function (c) { return c.group === n.getAttribute('data-group'); });
      if (mine.length) n.textContent = '(' + P.cap(P.word(mine.length)) + (mine.length === 1 ? ' check' : ' checks') + ' in the list below.)';
    });
    /* The number of report dates rebuilt without hindsight is read from that check's own detail. */
    var hind = K.checks.filter(function (c) { return c.group === 'No hindsight'; })[0];
    var found = hind && /(\d+)\s+report dates/.exec(hind.detail || '');
    if (found) text('hindsight-dates', 'This was done for ' + P.word(+found[1]) + ' report dates.');
  }

  /* ---------- projections ---------- */
  var newest = P.others[0], firstWeek = -1;
  (D.projection[CY] && D.projection[CY][newest] || []).some(function (r, i) { if (r) { firstWeek = i; return true; } return false; });
  if (firstWeek > 0) {
    text('baseline-start', 'On the report, the fall ' + newest + ' class can be used as a baseline from the report of ' + date.long(P.reportDate(firstWeek)) +
      ', the first one dated after its census.');
  }
  var fitted = [];
  (D.model[CY] || []).forEach(function (m, i) { if (m && m.from_model) fitted.push(i); });
  if (fitted.length) {
    var m0 = D.model[CY][fitted[0]];
    text('model-weeks', 'For the fall ' + CY + ' class the model on the report was fitted in ' + P.word(fitted.length) + ' weekly reports, ' + date.short(P.reportDate(fitted[0])) + ' to ' +
      date.short(P.reportDate(fitted[fitted.length - 1])) + ', on undecided admits from ' + trained(m0) + ', with the rest of the projection on the ' + m0.baseline + ' baseline.');
  } else {
    text('model-weeks', 'For the fall ' + CY + ' class the model was not fitted in any week.');
  }
  var coefWeek = fitted.indexOf(S.w) >= 0 ? S.w : fitted.indexOf(meta.default_week) >= 0 ? meta.default_week : fitted[0];
  var coefs = D.coefficients.filter(function (r) { return String(r.cycle) === CY && r.week_index === coefWeek; });
  if (coefs.length) {
    text('coef-head', 'What the yield model weighed in the report of ' + date.long(P.reportDate(coefWeek)));
    var coefBody = head($('coef-table'), ['Known on the report date', 'Students in the earlier classes with it', 'Coefficient', 'Odds ratio']);
    coefs.forEach(function (r) {
      var base = r.feature === 'Intercept', none = r.coefficient === null || r.coefficient === undefined;
      var tr = row(coefBody, [base ? 'Baseline (a student with none of the traits below)' : r.feature, int(r.training_students),
        none ? 'not estimated' : (r.coefficient < 0 ? P.MINUS : '') + Math.abs(r.coefficient).toFixed(2),
        base ? '' : none || r.odds_ratio === null || r.odds_ratio === undefined ? 'not estimated' : r.odds_ratio.toFixed(2)]);
      if (none) { tr.children[2].className = 'quiet'; tr.children[3].className = 'quiet'; }
    });
  } else {
    text('coef-head', 'The yield model was not fitted, so there are no weights to show');
    $('coef-table').parentNode.hidden = true;
  }
  /* weeks in which the model said it was outside its experience, for any class */
  var warned = [];
  Object.keys(D.model || {}).sort().forEach(function (c) {
    (D.model[c] || []).forEach(function (m, i) { if (m && m.warning) warned.push({ cycle: c, i: i, m: m }); });
  });
  if (warned.length) {
    $('warn-block').hidden = false;
    var warnClasses = [];
    warned.forEach(function (x) { if (warnClasses.indexOf(x.cycle) < 0) warnClasses.push(x.cycle); });
    text('warn-head', 'The model warned it was outside its experience in ' + P.word(warned.length) + (warned.length === 1 ? ' week' : ' weeks') + ', in the fall ' + classes(warnClasses));
    text('warn-sub', 'A warning is the model saying that many of the students it is asked about are in a position no earlier class was in. The report shows the warning beside the model’s number in any week that has one.');
    var warnBody = head($('warn-table'), ['Class', 'As of', 'Share of undecided admits', 'Warning']);
    warned.forEach(function (x) {
      var tr = row(warnBody, ['Fall ' + x.cycle, date.med(D.weeks[x.i].dates[x.cycle]), P.pctAbs(x.m.unsupported_share), x.m.warning]);
      tr.children[2].className = 'num';
    });
    $('warn-table').querySelector('thead th:nth-child(3)').className = 'num';
  }
  var rdEvent = P.eventOf(CY, 'rd_release');
  text('plan-text', 'Before Regular Decision offers go out' + (rdEvent ? ' (' + date.med(rdEvent.date) + ' for the ' + CY + ' class)' : '') +
    ', most applications have no decision. Until then the projection assumes the earlier class’s admit rates as well as its yield. The report says so each week before that date, and the back-test below shows how wide the misses were.');

  /* ---------- back-test, like for like ---------- */
  var tested = P.backCycles();
  var COLS = ['Ratio', 'Pipeline', 'Yield model'];
  var SAY = { Pipeline: 'Pipeline method', 'Yield model': 'Yield model', Ratio: 'Ratio method' };
  var COLOR = { Pipeline: 'var(--series-1)', 'Yield model': 'var(--series-3)', Ratio: 'var(--series-2)' };
  var reply = P.phaseKeys.filter(function (k) { return /reply window/i.test(k); })[0] || P.phaseKeys[2];
  var replyPhase = P.phaseFor(reply);
  var combos = [];
  tested.forEach(function (c) { P.bases(c).forEach(function (b) { combos.push([c, b]); }); });
  text('back-finding', 'Every weekly projection is compared with the class that enrolled, and methods are compared only where they learned from the same class or classes. ' +
    'The reply window, between Regular Decision offers and the deposit deadline, is where all three methods have a figure.');
  combos.forEach(function (cb) {
    var line = P.backSentence(cb[0], cb[1], replyPhase);
    if (line) el('li', null, line, $('back-list'));
  });
  tested.forEach(function (c) { var line = P.coverageSentence(c); if (line) el('li', null, line, $('back-list')); });

  function grouped(table, lead, cols) {
    var th = el('thead', null, null, table), r1 = el('tr', null, null, th), r2 = el('tr', null, null, th);
    lead.forEach(function (h) { var c = el('th', null, h, r1); c.rowSpan = 2; c.setAttribute('scope', 'col'); });
    cols.forEach(function (mth) {
      var g = el('th', 'group', SAY[mth], r1);
      g.colSpan = 2; g.setAttribute('scope', 'colgroup');
      el('th', null, 'Average miss', r2).setAttribute('scope', 'col');
      el('th', null, 'Largest miss', r2).setAttribute('scope', 'col');
    });
    return el('tbody', null, null, table);
  }
  function missCells(tr, cycle, key, basis, cols) {
    cols.forEach(function (mth) {
      var r = P.back(cycle, key, basis, mth);
      [r ? one(r.mean_abs_error) : 'n/a', r ? one(r.max_abs_error) : 'n/a'].forEach(function (v) { var td = el('td', null, v, tr); if (!r) td.className = 'quiet'; });
    });
  }
  var replyBody = grouped($('back-table'), ['Class tested', 'Learned from', 'Weeks'], COLS);
  combos.forEach(function (cb) {
    var any = P.back(cb[0], reply, cb[1], 'Pipeline') || P.back(cb[0], reply, cb[1], 'Yield model') || P.back(cb[0], reply, cb[1], 'Ratio');
    if (!any) return;
    var tr = el('tr', null, null, replyBody);
    el('th', null, 'Fall ' + cb[0], tr).setAttribute('scope', 'row');
    el('td', null, P.cap(P.basisShort(cb[1])), tr).style.textAlign = 'left';
    el('td', null, any.weeks, tr);
    missCells(tr, cb[0], reply, cb[1], COLS);
  });
  $('back-table').querySelector('thead th:nth-child(2)').style.textAlign = 'left';
  text('back-source', 'Average miss is the mean absolute error across the weeks of the reply window. "n/a" means the method has no figure on that basis: the two SQL methods learn from one class at a time. ' +
    P.cap(P.word(cycles.length)) + ' classes allow only ' + P.word(tested.length) + ' to be tested, so read these as rough guides. Synthetic data.');

  var otherBody = grouped($('back-other'), ['Phase of the cycle', 'Class tested', 'Learned from', 'Weeks'], ['Ratio', 'Pipeline']);
  P.phaseKeys.filter(function (k) { return k !== reply; }).forEach(function (key) {
    var rowsHere = combos.filter(function (cb) { return P.back(cb[0], key, cb[1], 'Pipeline') || P.back(cb[0], key, cb[1], 'Ratio'); });
    rowsHere.forEach(function (cb, k) {
      var tr = el('tr', null, null, otherBody);
      if (k === 0) { var th = el('th', null, key.slice(2), tr); th.rowSpan = rowsHere.length; th.setAttribute('scope', 'rowgroup'); th.style.verticalAlign = 'top'; }
      var any = P.back(cb[0], key, cb[1], 'Pipeline') || P.back(cb[0], key, cb[1], 'Ratio');
      el('td', null, 'Fall ' + cb[0], tr).style.textAlign = 'left';
      el('td', null, P.cap(P.basisShort(cb[1])), tr).style.textAlign = 'left';
      el('td', null, any.weeks, tr);
      missCells(tr, cb[0], key, cb[1], ['Ratio', 'Pipeline']);
      if (k === rowsHere.length - 1) Array.prototype.forEach.call(tr.children, function (cell) { cell.style.borderBottomColor = 'var(--axis)'; });
    });
  });
  Array.prototype.forEach.call($('back-other').querySelectorAll('thead tr:first-child th'), function (th, k) { if (k === 1 || k === 2) th.style.textAlign = 'left'; });

  /* the week-by-week chart, for one class and one basis at a time */
  var chartable = combos.filter(function (cb) { var w = (D.backtest_weekly[cb[0]] || {})[cb[1]]; return w && w.Pipeline; });
  var backHost = $('back-chart');
  if (chartable.length) {
    var pick = el('div', 'ctl', null, backHost);
    pick.style.cssText = 'flex-direction:row;flex-wrap:wrap;align-items:center;gap:6px 10px;margin:0 0 10px';
    el('span', 'ctl-label', 'Class tested, and what it learned from', pick).id = 'back-label';
    var seg = el('div', 'seg', null, pick);
    seg.style.cssText = 'height:auto;flex-wrap:wrap';
    seg.setAttribute('role', 'radiogroup');
    seg.setAttribute('aria-labelledby', 'back-label');
    var backCard = C.card(backHost, {}), backPlot = C.weekChart(backCard);
    var shown = chartable[0];
    var drawBack = function () {
      var c = shown[0], b = shown[1], weekly = D.backtest_weekly[c][b], enrolled = P.actual(c), kd = P.keyDates(c);
      var series = ['Ratio', 'Pipeline', 'Yield model'].map(function (mth) {
        return { label: SAY[mth], color: COLOR[mth], values: weekly[mth] || [], endDot: false };
      }).filter(function (s2) { return s2.values.length; });
      var rows = D.weeks.map(function (wk, i) {
        return [date.med(wk.dates[c])].concat(COLS.map(function (mth) { var v = (weekly[mth] || [])[i]; return v === null || v === undefined ? '' : int(v); }));
      });
      backCard.setTitle('Fall ' + c + ' class, learning from ' + P.basisWords(b) + ': what each weekly report projected' + (enrolled !== null ? ', against the ' + int(enrolled) + ' who enrolled' : ''));
      backCard.setSub('All three methods here learned from the same class. The yield model has a figure only in the reply window. A line that starts late had nothing to project from before then.');
      backCard.setLegend(series.map(function (s2) { return { label: s2.label, color: s2.color }; }).concat(enrolled !== null ? [{ label: 'Class that enrolled', color: 'var(--ink)' }] : []));
      backCard.setTable({ caption: 'Projected fall ' + c + ' class by weekly report, learning from ' + P.basisWords(b), columns: ['As of'].concat(COLS.map(function (mth) { return SAY[mth]; })), rows: rows });
      backCard.setSource('Vertical lines mark key dates of the ' + c + ' class. ED is Early Decision and RD is Regular Decision. Synthetic data.');
      backPlot.set({
        n: N, height: 320, rightPad: 96, xTicks: P.monthTicks(), series: series,
        hlines: enrolled !== null ? [{ value: enrolled, label: 'Enrolled ' + int(enrolled) }] : [],
        markers: kd.map(function (k) { return { i: k.i, label: k.label, short: k.short, priority: k.priority }; }),
        tipHead: function (i) { return 'As of ' + date.med(D.weeks[i].dates[c]); },
        ariaLabel: 'Back-test of the fall ' + c + ' class, learning from ' + P.basisWords(b) + ': weekly projections by method' +
          (enrolled !== null ? ' against the ' + int(enrolled) + ' students who enrolled' : '') + '. Use the left and right arrow keys to read each week.'
      });
    };
    chartable.forEach(function (cb, k) {
      var lab = el('label', null, null, seg), inp = el('input', null, null, lab);
      inp.type = 'radio'; inp.name = 'back'; inp.value = k; inp.checked = k === 0;
      el('span', null, 'Fall ' + cb[0] + ' from ' + P.basisShort(cb[1]), lab);
      inp.addEventListener('change', function () { if (inp.checked) { shown = cb; drawBack(); } });
    });
    drawBack();
  }

  /* ---------- the same back-test on other random seeds: shown only when the study has been run ---------- */
  var study = D.seed_study;
  if (study && study.rows && study.rows.length) {
    $('seeds').hidden = false;
    $('tab-seeds').hidden = false;
    text('seed-finding', 'A single seed is one draw: the records come from random numbers, and another draw gives different errors. The reply-window back-test was run on ' +
      P.word(study.seeds) + ' seeds, and the table gives the middle result with the lowest and the highest.');
    var seedBody = head($('seed-table'), ['Class tested', 'Learned from', 'Method', 'Seeds', 'Median average miss', 'Lowest', 'Highest']);
    study.rows.slice().sort(function (a, b) {
      var ba = P.bases(a.cycle), ia = ba.indexOf(a.basis), ib = ba.indexOf(b.basis);
      return a.cycle - b.cycle || (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || (a.basis < b.basis ? -1 : a.basis > b.basis ? 1 : 0) || COLS.indexOf(a.method) - COLS.indexOf(b.method);
    }).forEach(function (r) {
      row(seedBody, ['Fall ' + r.cycle, P.cap(P.basisShort(r.basis)), SAY[r.method] || r.method, int(r.seeds), one(r.median), one(r.low), one(r.high)]);
    });
    left($('seed-table'), [1, 2]);
    text('limit-seeds', 'The section on other seeds shows how far the back-test moves from one draw to the next.');
  } else {
    text('limit-seeds', 'The back-test here comes from a single draw.');
  }

  /* ---------- bias check ---------- */
  var cal = D.calibration, flagged = cal.filter(function (r) { return r.flag; });
  var calWeeks = [], groups = [], calCycles = [];
  cal.forEach(function (r) {
    var k = r.cycle + ':' + r.week_index;
    if (calWeeks.indexOf(k) < 0) calWeeks.push(k);
    if (groups.indexOf(r.group_name) < 0) groups.push(r.group_name);
    if (calCycles.indexOf(String(r.cycle)) < 0) calCycles.push(String(r.cycle));
  });
  calCycles.sort();
  text('bias-finding', cal.length
    ? flagged.length + ' of ' + int(cal.length) + ' group checks are flagged, across ' + calWeeks.length + ' reply-window reports in ' + P.word(calCycles.length) +
      (calCycles.length === 1 ? ' class.' : ' classes.') + ' The check runs only for a finished class, because it needs to know who enrolled.'
    : 'No bias check is available in this build.');
  text('bias-groups', 'The groups checked in this example: ' + groups.join(', ') + '.');
  var biasBody = head($('bias-table'), ['Class', 'Method', 'Weeks checked', 'Group checks', 'Flagged', 'Share flagged']);
  calCycles.forEach(function (c) {
    ['Yield model', 'Pipeline'].forEach(function (mth) {
      var rows = cal.filter(function (r) { return String(r.cycle) === c && r.method === mth; });
      if (!rows.length) return;
      var wk = [];
      rows.forEach(function (r) { if (wk.indexOf(r.week_index) < 0) wk.push(r.week_index); });
      var f = rows.filter(function (r) { return r.flag; }).length;
      row(biasBody, ['Fall ' + c, SAY[mth], wk.length, rows.length, f, P.pctAbs(f / rows.length)]);
    });
  });
  left($('bias-table'), [1]);

  /* ---------- limits and footer ---------- */
  text('limit-classes', P.cap(P.word(cycles.length)) + ' classes only.');
  text('limit-classes-text', 'That allows ' + P.word(tested.length) + ' to be tested, each against the classes before it. Read every accuracy figure as a rough guide.');
  var cover = tested.map(function (c) { return P.coverageSentence(c); }).filter(Boolean);
  text('limit-range', cover.join(' '));
  text('limit-goal', 'The class goal on the report is ' + int(meta.class_goal.value) + '. ' + (meta.class_goal.note || 'It was made up for the example.'));
  var info = P.checksInfo();
  text('checks-pill', P.cap(info.text) + (K && K.generated_on ? ' when the data was last built, ' + date.med(K.generated_on) : ''));

  P.measure();
  P.spy();
  if (S.section) P.go(S.section);
  window.addEventListener('hashchange', function () {
    var st = P.readState();
    if (st.section) P.go(st.section);
  });
})();
