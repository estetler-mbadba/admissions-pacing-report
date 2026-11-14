/* The weekly report. One view object (week, comparison class, stage, breakdown, segment,
   reveal) drives every section, and every sentence with a number in it is written from the data.
   With "Show what happened next" off, no figure dated after the report week is read for the report class. */
(function () {
  'use strict';
  var P = window.Pacing, C = window.Charts, D = P.data, meta = P.meta, CY = P.CY, N = P.N;
  var $ = P.$, el = C.htmlEl, int = P.int, one = P.one, date = P.date;
  var S = P.readState();
  var goal = meta.class_goal.value;
  var rdWeek = P.eventWeek('rd_release');
  var PREV = String(+CY - 1);
  var REVEAL = '"Show what happened next"';
  var M = P.method;

  function set(patch) {
    for (var k in patch) S[k] = patch[k];
    P.normalize(S);
    P.writeState(S);
    render();
  }
  function text(id, value) { $(id).textContent = value; }
  function cells(tr, list, tag) {
    return list.map(function (v) {
      var td = el(tag || 'td', null, null, tr);
      if (v && v.nodeType) td.appendChild(v); else td.textContent = v === null || v === undefined ? '' : v;
      return td;
    });
  }
  function headRow(table, list) {
    var tr = el('tr', null, null, el('thead', null, null, table));
    list.forEach(function (h) { el('th', null, h, tr).setAttribute('scope', 'col'); });
  }

  /* ---------- controls ---------- */
  var slider = $('week'), prev = $('prev'), next = $('next'), dimSel = $('dim'), reveal = $('reveal');
  slider.max = N - 1;
  slider.addEventListener('input', function () { set({ w: +slider.value }); });
  prev.addEventListener('click', function () { set({ w: S.w - 1 }); });
  next.addEventListener('click', function () { set({ w: S.w + 1 }); });
  P.keyDates().forEach(function (k) {
    var b = el('button', null, null, $('ticks'));
    b.type = 'button';
    b.tabIndex = -1;       // a pointer shortcut; the slider and the arrow keys reach every week
    b.style.left = 'calc(8px + (100% - 16px) * ' + (k.i / (N - 1)) + ')';
    b.title = k.full + ', ' + date.med(k.date);
    b.setAttribute('aria-label', k.full + ', ' + date.med(k.date) + '. Jump to the report of ' + date.long(P.reportDate(k.i)));
    b.addEventListener('click', function () { set({ w: k.i }); });
  });
  var radios = P.others.map(function (c, k) {
    var lab = el('label', null, null, $('cmp'));
    var inp = el('input', null, null, lab);
    inp.type = 'radio'; inp.name = 'cmp'; inp.value = c;
    el('span', null, (k === 0 ? 'Last year' : k === 1 ? 'Two years ago' : 'Class') + ' (' + c + ')', lab);
    inp.addEventListener('change', function () { if (inp.checked) set({ c: c }); });
    return inp;
  });
  dimSel.addEventListener('change', function () { set({ d: dimSel.value, v: '' }); });
  reveal.addEventListener('change', function () { set({ r: reveal.checked ? 1 : 0 }); });
  document.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    var t = ev.target;
    if (t && t.closest && t.closest('input, select, textarea, svg, .table-scroll, [contenteditable]')) return;
    ev.preventDefault();
    set({ w: S.w + (ev.key === 'ArrowLeft' ? -1 : 1) });
  });
  var dimsShown = '';

  function renderShell() {
    var rd = P.reportDate(S.w);
    P.setStatus('Report date ' + date.long(rd) + ' · ' + P.nextEvent(S.w).text);
    slider.value = S.w;
    slider.setAttribute('aria-valuetext', date.long(rd) + ', week ' + (S.w + 1) + ' of ' + N);
    slider.style.setProperty('--fill', 'calc(8px + (100% - 16px) * ' + (S.w / (N - 1)) + ')');
    text('week-out', date.long(rd));
    prev.disabled = S.w === 0;
    next.disabled = S.w === N - 1;
    radios.forEach(function (r) { r.checked = r.value === S.c; });
    var dims = P.stage(S.s).dims;
    if (dims.join() !== dimsShown) {
      dimsShown = dims.join();
      C.clear(dimSel);
      dims.forEach(function (k) { el('option', null, P.dim(k).label, dimSel).value = k; });
    }
    dimSel.value = S.d;
    reveal.checked = !!S.r;
    var hash = '#' + P.serialize(S);
    ['to-summary', 'foot-summary'].forEach(function (id) { $(id).href = 'summary.html' + hash; });
    ['to-methods', 'foot-methods', 'foot-methods-2'].forEach(function (id) { $(id).href = 'methods.html' + hash; });
    $('status').href = 'methods.html' + hash + '&at=checks';
    document.title = 'Admissions Pacing Report: ' + date.med(rd);
  }

  function renderHeader() {
    var rd = P.reportDate(S.w);
    text('eyebrow', 'Weekly pacing report · Fall ' + CY + ' entering class · Week ' + (S.w + 1) + ' of ' + N);
    text('headline', P.headlineText(S.w, S.c));
    text('deck', 'The fall ' + CY + ' entering class as it stood on the morning of ' + date.long(rd) +
      ', counting everything through Sunday night. Each figure sits beside the ' + S.c + ' class on the same month and day, ' +
      date.med(D.weeks[S.w].dates[S.c]) + '.' + (S.r ? ' Later weeks are visible because ' + REVEAL + ' is on.' : ''));
  }

  /* ---------- stage cards ---------- */
  var tiles = D.stages.map(function (s) {
    var b = el('button', 'tile', null, $('tiles'));
    b.type = 'button';
    b.title = s.definition;
    var t = { stage: s, node: b, label: el('span', 'label', s.label, b), value: el('span', 'value', '', b), delta: el('span', 'delta', null, b), then: el('span', 'then', '', b) };
    b.addEventListener('click', function () { set({ s: s.key, v: '' }); });
    return t;
  });
  function deltaInto(node, r) {
    C.clear(node);
    el('i', 'arr ' + (r.diff > 0 ? 'up' : r.diff < 0 ? 'down' : 'flat'), null, node).setAttribute('aria-hidden', 'true');
    el('span', null, P.signed(r.diff) + (r.pct !== null ? ' (' + P.pct(r.pct) + ')' : ''), node);
  }
  function renderTiles() {
    tiles.forEach(function (t) {
      var r = P.compare(t.stage.key, 'overall', 'All', S.w, S.c);
      t.value.textContent = int(r.now);
      deltaInto(t.delta, r);
      t.then.textContent = S.c + ' class: ' + int(r.then);
      t.node.setAttribute('aria-pressed', t.stage.key === S.s ? 'true' : 'false');
      t.node.setAttribute('aria-label', t.stage.label + ': ' + int(r.now) + ', ' + P.gapWords(r, S.c) + ' on the same date' +
        (r.pct !== null && r.diff ? ' (' + P.pct(r.pct) + ')' : '') + '. Chart this stage.');
    });
    text('tiles-note', 'Each card sets the ' + CY + ' class beside the ' + S.c + ' class on the same month and day. ' +
      'A triangle pointing up means ahead and one pointing down means behind. Select a card to chart that stage.');
  }

  function renderFindings() {
    var kf = $('kf');
    C.clear(kf);
    P.findings(S.w, S.c).forEach(function (f) {
      var a = el('a', null, null, el('li', null, null, kf));
      a.href = '#' + f.target;
      var t = el('span', 'kf-text', null, a);
      if (f.kind === 'warn') el('span', 'tag', 'Caution', t);
      t.appendChild(document.createTextNode(f.text));
      el('span', null, f.go, el('span', 'kf-go', null, a));
      a.addEventListener('click', function (ev) {
        ev.preventDefault();
        if (f.stage && (f.stage !== S.s || S.v)) set({ s: f.stage, v: '' });
        P.go(f.target);
      });
    });
  }

  /* ---------- pacing chart ---------- */
  var pacingCard = C.card($('pacing-chart'), {}), pacingPlot = C.weekChart(pacingCard);
  function renderPacing() {
    var st = P.stage(S.s), dim = S.v ? S.d : 'overall', val = S.v || 'All', oc = P.otherCycle(S.c), rd = P.reportDate(S.w);
    var r = P.compare(S.s, dim, val, S.w, S.c), r2 = P.compare(S.s, dim, val, S.w, oc);
    var subject = st.label + (S.v ? ' (' + P.valueLabel(S.d, S.v) + ')' : '');
    text('pacing-kicker', 'Pacing · ' + subject);
    var title;
    if (!r.now && !r.then && !r2.then) title = subject + ' have not started in any of the three classes by this date';
    else if (!r.then && !r2.then) title = subject + ' stand at ' + int(r.now) + '; neither earlier class had any by this date';
    else title = subject + ' are ' + P.shareWords(r, S.c) + ' and ' + P.shareWords(r2, oc) + ' on the same date';
    text('pacing-title', title);
    var p = $('pacing-finding');
    C.clear(p);
    function side(x) { return x.pct !== null ? ', ' + P.pct(x.pct) : ''; }
    p.appendChild(document.createTextNode(st.definition + ' On ' + date.long(rd) + ' the count is ' + int(r.now) + '. That is ' +
      P.gapWords(r, S.c) + ' (' + int(r.then) + ' on ' + date.med(D.weeks[S.w].dates[S.c]) + side(r) + ') and ' +
      P.gapWords(r2, oc) + ' (' + int(r2.then) + side(r2) + ').'));
    if (S.v) {
      p.appendChild(document.createTextNode(' The chart shows one segment. '));
      var back = el('button', 'rowbtn', 'Show all students', p);
      back.type = 'button';
      back.addEventListener('click', function () { set({ v: '' }); });
    }
    if (S.d === 'round' && S.v && (S.s === 'admits' || S.s === 'deposits')) p.appendChild(document.createTextNode(' ' + P.roundNote()));
    var host = $('pacing-notes');
    C.clear(host);
    P.notesFor(S.c, S.w).filter(function (nt) { return P.affects(nt).indexOf(S.s) >= 0; }).forEach(function (nt) {
      var box = el('p', 'callout', null, host);
      el('strong', null, (nt.kind === 'release' ? 'Release dates differ from the ' + S.c + ' class. ' : 'Analyst note on the ' + S.c + ' class. '), box);
      box.appendChild(document.createTextNode(nt.note + ' This report falls inside the weeks the note covers, the reports of ' +
        date.short(P.reportDate(nt.first_week)) + ' to ' + date.short(P.reportDate(nt.last_week)) + '.'));
    });
    var pc = P.pacingChart(S, { reveal: !!S.r });
    pacingCard.setTitle(subject + ': running total by weekly report');
    pacingCard.setSub('The ' + CY + ' class through ' + date.long(rd) + (S.r && S.w < N - 1 ? ', then what happened next in a lighter line' : '') +
      '. The earlier classes are shown in full, read on the same month and day.');
    pacingCard.setLegend(pc.legend);
    pacingCard.setTable(pc.table);
    pacingCard.setSource('Running totals, counted through the Sunday night before each Monday report. Vertical lines mark key dates of the ' + CY +
      ' class. ED is Early Decision and RD is Regular Decision.' + (pc.notes.length ? ' Shaded weeks carry a note on the ' + S.c + ' class: an analyst’s, or a decision release that fell on a different day.' : '') +
      ' Synthetic data.');
    pacingPlot.set(pc.options);
  }

  /* ---------- segment table ---------- */
  function segmentRows(dimKey) {
    return P.dim(dimKey).values.map(function (v) {
      var r = P.compare(S.s, dimKey, v.key, S.w, S.c);
      r.key = v.key; r.dim = dimKey; r.label = dimKey === 'overall' ? 'All students' : v.label;
      return r;
    });
  }
  function renderSegments() {
    var st = P.stage(S.s), d = P.dim(S.d), rd = P.reportDate(S.w), what = P.lower(st.label);
    var rows = segmentRows(S.d), total = P.compare(S.s, 'overall', 'All', S.w, S.c);
    var pool = S.d === 'overall'
      ? st.dims.filter(function (k) { return k !== 'overall'; }).reduce(function (acc, k) { return acc.concat(segmentRows(k)); }, [])
      : rows;
    var rated = pool.filter(function (r) { return r.then >= M.cell_min && r.pct !== null; });
    var behind = rated.filter(function (r) { return r.diff < 0; }).sort(function (a, b) { return a.pct - b.pct; })[0];
    var ahead = rated.filter(function (r) { return r.diff > 0; }).sort(function (a, b) { return b.pct - a.pct; })[0];
    function name(r) { return r.label + (S.d === 'overall' ? ' (' + P.lower(P.dim(r.dim).label) + ')' : ''); }
    function detail(r) {
      return r.label + ': ' + int(r.now) + ' against ' + int(r.then) + ' for the ' + S.c + ' class, ' + (r.diff < 0 ? 'down ' : 'up ') + int(Math.abs(r.diff)) + '.';
    }
    var title;
    if (behind && ahead) title = 'Furthest behind in ' + what + ': ' + name(behind) + ', down ' + P.pctAbs(behind.pct) + '. Furthest ahead: ' + name(ahead) + ', up ' + P.pctAbs(ahead.pct) + '.';
    else if (behind) title = 'Every segment is behind in ' + what + '. Furthest: ' + name(behind) + ', down ' + P.pctAbs(behind.pct) + '.';
    else if (ahead) title = 'Every segment is level or ahead in ' + what + '. Furthest: ' + name(ahead) + ', up ' + P.pctAbs(ahead.pct) + '.';
    else title = 'There are too few ' + what + ' to compare segments yet';
    text('segments-kicker', 'Segments · ' + st.label);
    text('segments-title', title);
    var parts = [];
    if (behind) parts.push(detail(behind));
    if (ahead) parts.push(detail(ahead));
    if (!behind && !ahead) parts.push('No segment has at least ' + P.plain(M.cell_min) + ' ' + what + ' in the ' + S.c + ' class by this date. Pick an earlier stage, or a later report week.');
    else if (S.d === 'overall') parts.push('These are the widest gaps across every breakdown this stage has. Choose one under "Break down by" to see all of its segments.');
    else parts.push('Select a segment name to chart it. Segments with fewer than ' + P.plain(M.cell_min) + ' in the ' + S.c + ' class are left out of the headline.');
    text('segments-finding', parts.join(' '));
    text('segments-head', st.label + (S.d === 'overall' ? ', all students' : ' by ' + P.lower(d.label)));
    text('segments-sub', 'The ' + CY + ' class on ' + date.med(rd) + ' beside the ' + S.c + ' class on ' + date.med(D.weeks[S.w].dates[S.c]) + '.' +
      (S.d === 'round' && (S.s === 'admits' || S.s === 'deposits') ? ' ' + P.roundNote() : ''));
    text('segments-source', 'The bar shows the percent difference from the ' + S.c + ' class: left of the line is behind, right is ahead. ' +
      'A percent on a small count moves a lot, so read it with the count beside it. Synthetic data.');

    var table = $('segments-table');
    C.clear(table);
    headRow(table, [S.d === 'overall' ? 'Students' : d.label, CY + ' class', S.c + ' class', 'Difference', 'Percent', 'Behind or ahead']);
    table.querySelector('th:last-child').className = 'barcell';
    var most = 0.05;
    rows.concat([total]).forEach(function (r) { if (r.pct !== null) most = Math.max(most, Math.abs(r.pct)); });
    var body = el('tbody', null, null, table);
    function line(r, label, isTotal) {
      var tr = el('tr', isTotal ? 'total' : null, null, body);
      var th = el('th', null, null, tr);
      th.setAttribute('scope', 'row');
      if (S.d !== 'overall' && !isTotal) {
        var b = el('button', 'rowbtn', label, th);
        b.type = 'button';
        b.title = 'Chart this segment';
        b.setAttribute('aria-pressed', S.v === r.key ? 'true' : 'false');
        b.addEventListener('click', function () { set({ v: S.v === r.key ? '' : r.key }); P.go('pacing'); });
      } else th.textContent = label;
      var c = cells(tr, [int(r.now), int(r.then), P.signed(r.diff), P.pct(r.pct), C.divergeBar(r.pct, most)]);
      c[4].className = 'barcell';
    }
    rows.forEach(function (r) { line(r, r.label, false); });
    if (S.d !== 'overall') line(total, 'All students', true);
  }

  /* ---------- where the class will land ---------- */
  var PARTS = [
    { key: 'deposited', label: 'Banked deposits', token: '--ord-1' },
    { key: 'open', label: 'Undecided admits', token: '--ord-2' },
    { key: 'waitlist', label: 'Waitlist', token: '--ord-3' },
    { key: 'review', label: 'In review', token: '--ord-4' },
    { key: 'future', label: 'Still to come', token: '--ord-5' }
  ];
  var partsCard = C.card($('projection-parts'), {});
  var partsTable = el('table', 'tight', null, el('div', 'table-scroll', null, partsCard.after));
  var projCard = C.card($('projection-chart'), {}), projPlot = C.weekChart(projCard);

  function projTile(host, o) {
    var t = el('div', 'tile' + (o.quiet ? ' quiet' : ''), null, host);
    var lab = el('span', 'label', null, t);
    if (o.color) { var key = el('i', 'key', null, lab); key.style.borderTopColor = o.color; if (o.dash) key.style.borderTopStyle = 'dashed'; }
    lab.appendChild(document.createTextNode(o.label));
    var v = el('span', 'value', o.value, t);
    if (o.small) v.style.cssText = 'font-size:17px;line-height:1.3;padding-bottom:3px';
    var dl = el('span', 'delta', null, t);
    if (o.gap !== null && o.gap !== undefined) {
      el('i', 'arr ' + (o.gap > 0 ? 'up' : o.gap < 0 ? 'down' : 'flat'), null, dl).setAttribute('aria-hidden', 'true');
      el('span', null, o.gap === 0 ? 'On the goal' : P.signed(o.gap) + ' against the goal', dl);
    } else dl.textContent = o.deltaText || '';
    var note = el('span', 'then', null, t);
    if (o.warning) {
      el('span', 'tag', 'Warning', note);
      note.appendChild(document.createTextNode(o.warning + ' '));
    }
    note.appendChild(document.createTextNode(o.note || ''));
  }

  function renderProjection() {
    var w = S.w, c = S.c, rd = P.reportDate(w), p = P.proj(w, c), m = P.model(w), on = P.modelOn(w), h = P.headline(w, c);
    var actual = S.r ? P.actual(CY) : null;      // read only when the reader asks for it
    var lastYear = c === P.others[0], R = P.plain(M.range_pct);
    var why = p ? '' : P.whyNoProjection(w, c);
    text('projection-title', h ? 'The ' + h.short + ' projects a class of ' + int(h.value) + ', ' + P.goalWords(h.value)
      : 'No projection can be made from the ' + c + ' class yet');

    var say = [];
    if (!p) say.push(why + ' Choose the other class under "Compare with" to see a projection from a class that had finished.');
    if (on) {
      say.push('The yield model’s ' + R + '% range is ' + int(m.low) + ' to ' + int(m.high) + ', and the goal ' + P.rangeWords(h) + '.');
      if (p) say.push('The pipeline method, with the ' + c + ' class as its baseline, says ' + int(p.pipeline) + '.');
    }
    if (p) {
      if (p.ratio !== null) say.push('The ratio method says ' + int(p.ratio) + '.');
      else say.push('The ratio method has no figure yet, because it needs at least ' + P.plain(M.ratio_min_deposits) + ' net deposits in both classes by this date.');
      if (P.notesFor(c, w).some(function (nt) { return P.affects(nt).indexOf('deposits') >= 0; })) {
        say.push('A note covers the ' + c + ' class’s deposits this week. The pipeline and the ratio both lean on how that class behaved at this point, so read them with care, or choose the other class under "Compare with".');
      }
    }
    say.push('The goal of ' + int(goal) + ' is invented for this example.');
    if (actual !== null) say.push('The class that enrolled was ' + int(actual) + '.');
    text('projection-finding', say.join(' '));

    var warn = $('projection-warning');
    warn.hidden = !(m && m.warning);
    C.clear(warn);
    if (m && m.warning) {
      el('strong', null, 'The yield model is outside its experience this week. ', warn);
      warn.appendChild(document.createTextNode(m.warning));
    }
    var plan = $('projection-plan');
    plan.hidden = !(p && w < rdWeek);
    C.clear(plan);
    if (p && w < rdWeek) {
      var soft = p.from_review + p.from_future;
      el('strong', null, 'A planning number, not a forecast. ', plan);
      plan.appendChild(document.createTextNode('Regular Decision offers do not go out until ' + date.med(P.keyDates().filter(function (k) { return k.i === rdWeek; })[0].date) +
        '. Until then the projection assumes ' + (lastYear ? 'last year’s admit rates and yield (the ' + c + ' class)' : 'the admit rates and yield of the ' + c + ' class') +
        '. ' + int(soft) + ' of the ' + int(p.pipeline) + ' projected students (' + P.pctAbs(p.pipeline ? soft / p.pipeline : 0) +
        ') come from applications that are still in review or have not arrived.'));
    }

    var host = $('projection-tiles');
    C.clear(host);
    function miss(v) {
      if (actual === null) return '';
      var off = Math.round(v) - actual;
      return off === 0 ? ' Matched the class that enrolled.' : ' Missed the class that enrolled by ' + P.signed(off) + '.';
    }
    var notYet = 'The ' + c + ' class had not finished by this date, so it cannot be a baseline yet.';
    if (p) {
      projTile(host, { label: 'Pipeline method', color: 'var(--series-1)', value: int(p.pipeline), gap: Math.round(p.pipeline) - goal,
        note: 'Every application placed in a state, times how often that state enrolled in the ' + c + ' class.' + miss(p.pipeline) });
    } else {
      projTile(host, { label: 'Pipeline method', color: 'var(--series-1)', value: 'No figure yet', small: true, quiet: true, deltaText: '', note: notYet });
    }
    if (p && p.ratio !== null) {
      projTile(host, { label: 'Ratio method', color: 'var(--series-2)', value: int(p.ratio), gap: Math.round(p.ratio) - goal,
        note: 'Net deposits to date, scaled by how much of the ' + c + ' class was still to come.' + miss(p.ratio) });
    } else {
      projTile(host, { label: 'Ratio method', color: 'var(--series-2)', value: 'No figure yet', small: true, quiet: true, deltaText: '',
        note: p ? 'It needs at least ' + P.plain(M.ratio_min_deposits) + ' net deposits in both classes by this date.' : notYet });
    }
    if (on) {
      projTile(host, { label: 'Yield model', color: 'var(--series-3)', value: int(m.projected), gap: Math.round(m.projected) - goal, warning: m.warning,
        note: R + '% range ' + int(m.low) + ' to ' + int(m.high) + '. ' + P.rangeNote() + miss(m.projected) });
    } else {
      projTile(host, { label: 'Yield model', color: 'var(--series-3)', value: 'Nothing to add this week', small: true, quiet: true, deltaText: '',
        note: 'The model is fitted only in the reply window, from Regular Decision offers to the deposit deadline' +
          (P.phaseOf(w).n === 3 ? ', and only while at least ' + P.plain(M.model_min_target) + ' admitted students are undecided.' : '.') });
    }
    projTile(host, { label: 'Class goal', color: 'var(--ink)', dash: true, value: int(goal), deltaText: '', note: meta.class_goal.note || 'Invented for the example.' });
    if (actual !== null) {
      projTile(host, { label: 'Class that enrolled', color: 'var(--ink)', value: int(actual), gap: actual - goal, note: 'Shown because ' + REVEAL + ' is on.' });
    }
    text('projection-note', 'The pipeline and ratio methods follow the "Compare with" choice. The yield model does not: it learns from every earlier finished class together, ' +
      'replaces only the pipeline’s figure for undecided admits, and keeps the rest of the projection on one baseline.' +
      (on ? ' This week it was fitted on ' + int(m.n_train) + ' undecided admits from the fall ' +
        P.joinAnd(String(m.trained_on).split(',').map(function (x) { return x.trim(); })) + (String(m.trained_on).indexOf(',') >= 0 ? ' classes' : ' class') +
        ', and the rest of its projection uses the ' + m.baseline + ' baseline.' : ''));

    /* what the pipeline number is made of */
    partsCard.setTitle('What the pipeline number is made of');
    C.clear(partsTable);
    if (!p) {
      partsCard.setSub(why);
      partsCard.setLegend([]);
      C.segBar(partsCard, [], '');
      partsCard.setSource('Synthetic data.');
    } else {
      partsCard.setSub(one(p.pipeline) + ' expected enrollments, by where each application stood on ' + date.med(rd) + '. Rates come from the ' + c + ' class at the same point.');
      var live = PARTS.filter(function (q) { return p['from_' + q.key] > 0; });
      partsCard.setLegend(live.map(function (q) { return { label: q.label, kind: 'rect', color: 'var(' + q.token + ')' }; }));
      C.segBar(partsCard, PARTS.map(function (q) {
        var v = p['from_' + q.key];
        return { label: q.label, value: v, token: q.token, text: int(v),
          tipRows: [{ value: one(v), name: 'expected to enroll' }, { value: int(p[q.key]), name: q.key === 'future' ? 'applications expected' : 'applications' }] };
      }), 'Pipeline projection of ' + int(p.pipeline) + ' split into its parts');
      headRow(partsTable, ['Where it stands', 'Expected', 'Applications', 'Rate']);
      var body = el('tbody', null, null, partsTable), sumN = 0;
      PARTS.forEach(function (q) {
        var n = p[q.key], v = p['from_' + q.key];
        sumN += n;
        var tr = el('tr', null, null, body);
        var th = el('th', null, null, tr);
        th.setAttribute('scope', 'row');
        var sw = el('span', 'key-rect', null, th);
        sw.style.background = 'var(' + q.token + ')';
        sw.style.marginRight = '8px';
        th.appendChild(document.createTextNode(q.label));
        cells(tr, [one(v), int(n) + (q.key === 'future' && n ? ' est.' : ''), n > 0 ? P.pctAbs(v / n) : '']);
      });
      var tot = el('tr', 'total', null, body);
      el('th', null, 'Pipeline projection', tot).setAttribute('scope', 'row');
      cells(tot, [one(p.pipeline), int(sumN), '']);
      partsCard.setSource('"Expected" is the number expected to enroll. Undecided admits have an offer and have not replied. Waitlist means offered a place on the waitlist, ' +
        'whether or not the student has accepted it. "In review" has no decision yet, or was deferred. "Still to come" estimates applications not yet submitted. ' +
        'Parts are rounded, so they may not add exactly. Synthetic data.');
    }

    /* projections by week */
    var upto = S.r ? N - 1 : w;
    var pipe = [], ratio = [], mod = [], lo = [], hi = [], rows = [], gaps = false;
    for (var i = 0; i < N; i++) {
      var q = i <= upto ? P.proj(i, c) : null, mm = i <= upto ? P.model(i) : null, fit = !!(mm && mm.from_model);
      if (i <= upto && !q) gaps = true;
      pipe.push(q ? q.pipeline : null);
      ratio.push(q ? q.ratio : null);
      mod.push(fit ? mm.projected : null); lo.push(fit ? mm.low : null); hi.push(fit ? mm.high : null);
      if (i <= upto) rows.push([date.long(P.reportDate(i)), q ? int(q.pipeline) : '', !q || q.ratio === null ? '' : int(q.ratio), fit ? int(mm.projected) : '', fit ? int(mm.low) + ' to ' + int(mm.high) : '']);
    }
    var lines = [{ value: goal, label: 'Goal ' + int(goal), dash: true }];
    if (actual !== null) lines.push({ value: actual, label: 'Enrolled ' + int(actual) });
    var legend = [
      { label: 'Pipeline method', color: 'var(--series-1)' },
      { label: 'Ratio method', color: 'var(--series-2)' },
      { label: 'Yield model', color: 'var(--series-3)' },
      { label: 'Yield model ' + R + '% range', kind: 'band', color: 'var(--model-band)' },
      { label: 'Class goal (invented)', kind: 'dash', color: 'var(--ink)' }
    ];
    if (actual !== null) legend.push({ label: 'Class that enrolled', color: 'var(--ink)' });
    var kd = P.keyDates();
    projCard.setTitle('Projected class by weekly report');
    projCard.setSub('What each Monday’s report projected' + (S.r ? ', for the whole cycle' : ', through ' + date.med(rd)) + ', with the ' + c +
      ' class as the baseline for the pipeline and ratio. The yield model appears only in the reply window.' +
      (gaps ? ' The ' + c + ' lines start later, because that class could not be a baseline before its own census.' : ''));
    projCard.setLegend(legend);
    projCard.setTable({ caption: 'Projected class by weekly report', columns: ['Report date', 'Pipeline', 'Ratio', 'Yield model', 'Yield model ' + R + '% range'], rows: rows });
    projCard.setSource('Before Regular Decision offers go out, the projection assumes the baseline class’s admit rates, so it is a planning number and not a forecast. ' +
      P.rangeNote() + ' The goal is invented for this example. Synthetic data.');
    function has(arr) { return arr[upto] !== null && arr[upto] !== undefined; }
    function endAt(arr, name) { return has(arr) ? name + ' ' + int(arr[upto]) : null; }
    projPlot.set({
      n: N, height: 330, rightPad: 100, xTicks: P.monthTicks(),
      series: [
        { label: 'Ratio method', color: 'var(--series-2)', values: ratio, endLabel: S.r ? null : endAt(ratio, 'Ratio') },
        { label: 'Pipeline method', color: 'var(--series-1)', values: pipe, endLabel: S.r ? null : endAt(pipe, 'Pipeline'), strong: !on },
        { label: 'Yield model', color: 'var(--series-3)', values: mod, endLabel: S.r || !on ? null : endAt(mod, 'Yield model'), strong: true }
      ],
      band: { lo: lo, hi: hi, color: 'var(--model-band)', label: 'yield model ' + R + '% range' },
      hlines: lines,
      markers: kd.map(function (k) { return { i: k.i, label: k.label, short: k.short, priority: k.priority }; }),
      report: { i: w, label: 'Report date ' + date.short(rd) },
      focusIndex: w,
      tipHead: function (i) { return 'Report of ' + date.long(P.reportDate(i)); },
      ariaLabel: 'Projected class size by weekly report through ' + date.long(P.reportDate(upto)) + '.' + (has(pipe) ? ' Pipeline method ' + int(pipe[upto]) + '.' : '') +
        (has(ratio) ? ' Ratio method ' + int(ratio[upto]) + '.' : '') + (has(mod) ? ' Yield model ' + int(mod[upto]) + '.' : '') +
        ' The goal is ' + int(goal) + '. Use the left and right arrow keys to read each week.'
    });
  }

  /* ---------- how far to trust it ----------
     Methods are compared only where they learned from the same class or classes. The report class's
     own back-test and bias check need its final count, so they appear only on request. */
  var COLS = ['Ratio', 'Pipeline', 'Yield model'];
  function renderTrust() {
    var ph = P.phaseOf(S.w);
    var all = P.backCycles();
    var tested = all.filter(function (c) { return S.r || c !== CY; });
    var lead = tested.indexOf(PREV) >= 0 ? PREV : tested[0];
    var leadRows = lead ? COLS.slice(1).concat(COLS.slice(0, 1)).map(function (mth) { return P.back(lead, ph.key, P.bases(lead)[0], mth); }).filter(Boolean) : [];
    text('trust-title', leadRows.length
      ? ph.label + ': ' + P.joinAnd(leadRows.map(function (r, k) {
        return k === 0 ? 'the ' + P.METHOD_SAY[r.method] + ' missed the fall ' + lead + ' class by ' + one(r.mean_abs_error) + ' students on average' : 'the ' + P.METHOD_SAY[r.method] + ' by ' + one(r.mean_abs_error);
      }))
      : 'No back-test from an earlier class is available for this point in the cycle');
    text('trust-finding', 'This report falls in the phase "' + ph.label + '". Each line below compares methods that learned from the same class or classes, ' +
      'so the comparison is like for like. Each weekly projection used only what was known that week.');
    var list = $('trust-list');
    C.clear(list);
    tested.forEach(function (c) {
      P.bases(c).forEach(function (b) {
        var line = P.backSentence(c, b, ph);
        if (line) el('li', null, line, list);
      });
      if (ph.n === 3 && P.coverageSentence(c)) el('li', null, P.coverageSentence(c), list);
    });
    if (ph.n !== 3) el('li', null, 'The yield model is fitted only in the reply window, so it has no figure in this phase.', list);
    if (!S.r && all.indexOf(CY) >= 0) {
      el('li', null, 'The fall ' + CY + ' class’s own errors depend on its final count, so they stay hidden until ' + REVEAL + ' is on.', list);
    }

    text('backtest-head', 'Back-test: average miss in students, like for like');
    text('backtest-sub', 'Each row is one class, projected week by week from the class or classes named, and compared with the class that enrolled. Read across a row to compare methods on the same information.');
    text('backtest-source', 'The figure is the mean absolute error: the average size of the weekly miss, ignoring direction. "n/a" means the method has no figure there: ' +
      'the SQL methods learn from one class at a time, the yield model is fitted only in the reply window, and the ratio needs deposits in both classes. ' +
      P.cap(P.word(meta.cycles.length)) + ' classes allow only ' + P.word(all.length) + ' to be tested, on generated records whose behavior is steadier than a real college’s, so read these as rough guides. Synthetic data.');
    var table = $('backtest-table');
    C.clear(table);
    headRow(table, ['Phase of the cycle', 'Class tested', 'Learned from', 'Weeks'].concat(COLS.map(function (mth) { return mth === 'Yield model' ? mth : mth + ' method'; })));
    var hs = table.querySelectorAll('thead th');
    hs[1].style.textAlign = 'left'; hs[2].style.textAlign = 'left';
    var body = el('tbody', null, null, table);
    P.phaseKeys.forEach(function (key) {
      var combos = [];
      tested.forEach(function (c) { P.bases(c).forEach(function (b) { if (COLS.some(function (mth) { return P.back(c, key, b, mth); })) combos.push([c, b]); }); });
      combos.forEach(function (cb, k) {
        var tr = el('tr', key === ph.key ? 'now' : null, null, body);
        if (k === 0) {
          var th = el('th', null, key.slice(2), tr);
          th.rowSpan = combos.length; th.setAttribute('scope', 'rowgroup'); th.style.verticalAlign = 'top';
          if (key === ph.key) el('span', 'tag-now', 'This report', th);
        }
        var any = P.back(cb[0], key, cb[1], 'Pipeline') || P.back(cb[0], key, cb[1], 'Yield model') || P.back(cb[0], key, cb[1], 'Ratio');
        var c2 = cells(tr, ['Fall ' + cb[0], P.cap(P.basisShort(cb[1])), any ? any.weeks : '']);
        c2[0].style.textAlign = 'left'; c2[1].style.textAlign = 'left';
        COLS.forEach(function (mth) {
          var r = P.back(cb[0], key, cb[1], mth);
          var td = cells(tr, [r ? one(r.mean_abs_error) : 'n/a'])[0];
          if (!r) td.className = 'quiet';
        });
        if (k === combos.length - 1) Array.prototype.forEach.call(tr.children, function (cell) { cell.style.borderBottomColor = 'var(--axis)'; });
      });
    });

    /* bias check: the report class's own check uses outcomes after the report date */
    var cyc = S.r && P.actual(CY) !== null ? CY : PREV;
    var rows = D.calibration.filter(function (r) { return String(r.cycle) === cyc && r.week_index === S.w; });
    var btable = $('bias-table');
    C.clear(btable);
    btable.parentNode.hidden = !rows.length;
    if (!rows.length) {
      var wk = D.calibration.filter(function (r) { return String(r.cycle) === cyc; }).map(function (r) { return r.week_index; });
      text('bias-head', 'Bias check: nothing to check this week');
      text('bias-sub', wk.length
        ? 'The bias check runs only in the reply window, the reports of ' + date.short(P.reportDate(Math.min.apply(null, wk))) + ' to ' +
          date.short(P.reportDate(Math.max.apply(null, wk))) + ', when enough admitted students are undecided to compare groups.'
        : 'No bias check is available.');
      text('bias-source', 'Synthetic data.');
      return;
    }
    var groups = [];
    rows.forEach(function (r) { if (groups.indexOf(r.group_name) < 0) groups.push(r.group_name); });
    function cal(group, method) { return rows.filter(function (r) { return r.group_name === group && r.method === method; })[0] || null; }
    var flagged = rows.filter(function (r) { return r.flag; });
    text('bias-head', 'Bias check for the ' + cyc + ' class at this week: ' + (flagged.length
      ? flagged.length + ' of ' + rows.length + ' group checks ' + (flagged.length === 1 ? 'is' : 'are') + ' flagged'
      : 'no group is flagged'));
    var sub = cyc === CY
      ? 'The ' + CY + ' class in this report, checked against what happened afterward.'
      : 'With ' + REVEAL + ' off, this is the ' + PREV + ' class at the same week, a check that would have been known. The ' + CY + ' class’s own check uses outcomes after the report date.';
    sub += ' For admitted students who had not replied, it compares the enrollments each method expected with the number who enrolled.';
    if (flagged.length) {
      sub += ' Flagged: ' + flagged.map(function (r) {
        return r.group_name + ' (' + (r.method === 'Yield model' ? 'yield model' : 'pipeline method') + ' ' + (r.gap_points > 0 ? 'expected too many' : 'expected too few') + ', ' + P.signedOne(r.gap_points) + ' points)';
      }).join('; ') + '.';
    }
    var then = D.model && D.model[cyc] ? D.model[cyc][S.w] : null;
    if (then && then.warning) sub += ' That week the yield model for the ' + cyc + ' class carried a warning: ' + then.warning;
    text('bias-sub', sub);
    text('bias-source', 'A flag means the gap for that group was at least ' + P.plain(M.flag_points) + ' percentage points and at least ' + P.plain(M.flag_z) +
      ' standard deviations. A gap that large would be rare by chance if the projection were right. The groups overlap, so read flags as a pattern across weeks, not one at a time. ' +
      'For the yield model the standard deviation includes the uncertainty in the fit. The gap is expected minus actual, as a share of the group; a positive gap means the method expected too many. ' +
      'Race and ethnicity are not in the example data. Synthetic data.');
    var bh = el('thead', null, null, btable), b1 = el('tr', null, null, bh), b2 = el('tr', null, null, bh);
    ['Group', 'Undecided admits', 'Enrolled'].forEach(function (h) { var th = el('th', null, h, b1); th.rowSpan = 2; th.setAttribute('scope', 'col'); });
    ['Yield model', 'Pipeline'].forEach(function (mth) {
      var g = el('th', 'group', mth, b1);
      g.colSpan = 2; g.setAttribute('scope', 'colgroup');
      el('th', null, 'Expected', b2).setAttribute('scope', 'col');
      el('th', null, 'Gap, points', b2).setAttribute('scope', 'col');
    });
    var bb = el('tbody', null, null, btable);
    groups.forEach(function (gname) {
      var a = cal(gname, 'Yield model'), b = cal(gname, 'Pipeline'), any = a || b;
      var tr = el('tr', null, null, bb);
      el('th', null, gname, tr).setAttribute('scope', 'row');
      cells(tr, [int(any.n_open), int(any.actual)]);
      [a, b].forEach(function (r) {
        cells(tr, [r ? one(r.expected) : 'n/a']);
        var td = el('td', null, r ? P.signedOne(r.gap_points) : 'n/a', tr);
        if (r && r.flag) el('span', 'flag', 'Flag', td);
      });
    });
  }

  /* ---------- undecided admits by territory ---------- */
  function renderTerritories() {
    var rows = D.territory_open.filter(function (r) { return String(r.cycle) === CY && r.week_index === S.w; });
    var sec = $('territories'), tab = $('tab-territories');
    sec.hidden = !rows.length;
    tab.hidden = !rows.length;
    if (!rows.length) {      // nothing from another week is left behind in the hidden section
      ['territories-title', 'territories-finding', 'territories-head', 'territories-sub', 'territories-source'].forEach(function (id) { text(id, ''); });
      C.clear($('territories-table'));
      return;
    }
    rows = rows.slice().sort(function (a, b) { return b.expected - a.expected; });
    var rd = P.reportDate(S.w);
    var topN = rows.slice().sort(function (a, b) { return b.n_open - a.n_open; })[0], topE = rows[0];
    var sumN = 0, sumE = 0, sumA = 0;
    var outcome = !!S.r && P.actual(CY) !== null && rows.every(function (r) { return r.actual !== null && r.actual !== undefined; });
    rows.forEach(function (r) { sumN += r.n_open; sumE += r.expected; sumA += r.actual || 0; });
    text('territories-title', topN.territory === topE.territory
      ? topN.territory + ' leads on both counts: ' + int(topN.n_open) + ' undecided admits and ' + int(topE.expected) + ' expected enrollments'
      : topN.territory + ' holds the most undecided admits (' + int(topN.n_open) + '); ' + topE.territory + ' is expected to bring in the most enrollments (' + int(topE.expected) + ')');
    var left = date.days(rd, P.keyDates().filter(function (k) { return k.i === P.eventWeek('deposit_deadline'); })[0].date);
    text('territories-finding', int(sumN) + ' admitted students had not replied by ' + date.long(rd) + '. The yield model expects about ' + int(sumE) + ' of them to enroll' +
      (left > 0 ? ', with ' + left + (left === 1 ? ' day' : ' days') + ' left before the deposit deadline.' : '.') +
      ' The list is ranked by expected enrollments, for the counselor who owns each territory.');
    text('territories-head', 'Undecided admits and expected enrollments by recruiting territory');
    text('territories-sub', 'Admitted students with no reply as of ' + date.med(rd) + '. The expected yield is expected enrollments as a share of undecided admits.');
    text('territories-source', 'Expected enrollments add up the yield model’s probability for each undecided student in the territory. They are averages, not promises.' +
      (outcome ? ' The last column is shown because ' + REVEAL + ' is on.' : '') + ' Synthetic data.');
    var table = $('territories-table');
    C.clear(table);
    var heads = ['Recruiting territory', 'Undecided admits', 'Expected enrollments', 'Expected yield'];
    if (outcome) heads.push('Enrolled');
    headRow(table, heads);
    var hs = table.querySelectorAll('thead th');
    hs[1].className = 'barcell'; hs[2].className = 'barcell';
    var maxN = topN.n_open, maxE = topE.expected, body = el('tbody', null, null, table);
    function line(label, n, e, a, cls) {
      var tr = el('tr', cls, null, body);
      el('th', null, label, tr).setAttribute('scope', 'row');
      var tdN = el('td', 'barcell', null, tr), tdE = el('td', 'barcell', null, tr);
      if (!cls) { tdN.appendChild(C.magBar(n, maxN)); tdE.appendChild(C.magBar(e, maxE, 'model')); }
      else { tdN.appendChild(C.magBar(0, 1)); tdE.appendChild(C.magBar(0, 1)); }
      tdN.appendChild(document.createTextNode(int(n)));
      tdE.appendChild(document.createTextNode(one(e)));
      cells(tr, [n ? P.pctAbs(e / n) : '']);
      if (outcome) cells(tr, [int(a)]);
    }
    rows.forEach(function (r) { line(r.territory, r.n_open, r.expected, r.actual, null); });
    line('All territories', sumN, sumE, sumA, 'total');
  }

  function renderFooter() {
    var info = P.checksInfo(), K = P.checks;
    text('foot-invented', 'The totals the college reported for each class, the weekly shape of each class, the analyst notes, and the class goal of ' +
      int(goal) + ' are all part of the example.');
    text('checks-pill', cap(info.text) + (K && K.generated_on ? ' when the data was last built, ' + date.med(K.generated_on) : ''));
  }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function render() {
    renderShell();
    renderHeader();
    renderTiles();
    renderFindings();
    renderPacing();
    renderSegments();
    renderProjection();
    renderTrust();
    renderTerritories();
    P.measure();
  }

  render();
  renderFooter();
  P.spy();
  C.onTheme(render);
  window.addEventListener('hashchange', function () {
    var st = P.readState();
    if (P.serialize(st) !== P.serialize(S)) { S = st; render(); }
    if (st.section) P.go(st.section);
  });
  if (S.section) P.go(S.section);
})();
