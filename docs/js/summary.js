/* The one-page summary for leadership. It reads the same address as the report, so a link
   carries the report week and the comparison class across. It never shows anything dated
   after the report week, whatever the reveal setting in the address says. */
(function () {
  'use strict';
  var P = window.Pacing, C = window.Charts, D = P.data, meta = P.meta, CY = P.CY, N = P.N, M = P.method;
  var $ = P.$, el = C.htmlEl, int = P.int, date = P.date;
  var S = P.readState();
  var goal = meta.class_goal.value;

  function set(patch) {
    for (var k in patch) S[k] = patch[k];
    P.normalize(S);
    P.writeState(S);
    render();
  }
  function text(id, value) { $(id).textContent = value; }

  /* ---------- controls ---------- */
  var slider = $('week'), prev = $('prev'), next = $('next');
  slider.max = N - 1;
  slider.addEventListener('input', function () { set({ w: +slider.value }); });
  prev.addEventListener('click', function () { set({ w: S.w - 1 }); });
  next.addEventListener('click', function () { set({ w: S.w + 1 }); });
  P.keyDates().forEach(function (k) {
    var b = el('button', null, null, $('ticks'));
    b.type = 'button';
    b.tabIndex = -1;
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
  document.addEventListener('keydown', function (ev) {
    if (ev.defaultPrevented || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey) return;
    if (ev.key !== 'ArrowLeft' && ev.key !== 'ArrowRight') return;
    var t = ev.target;
    if (t && t.closest && t.closest('input, select, textarea, svg, .table-scroll, [contenteditable]')) return;
    ev.preventDefault();
    set({ w: S.w + (ev.key === 'ArrowLeft' ? -1 : 1) });
  });

  /* Printing: draw the charts at page width first, then put the screen layout back. */
  function printing(on) {
    document.documentElement.classList.toggle('printing', on);
    C.redrawAll();
  }
  window.addEventListener('beforeprint', function () { printing(true); });
  window.addEventListener('afterprint', function () { printing(false); });
  $('print').addEventListener('click', function () { window.print(); });

  var tiles = D.stages.map(function (s) {
    var b = el('div', 'tile', null, $('tiles'));
    return { stage: s, label: el('span', 'label', s.label, b), value: el('span', 'value', '', b), delta: el('span', 'delta', null, b), then: el('span', 'then', '', b) };
  });
  var chartCard = C.card($('chart'), {}), chartPlot = C.weekChart(chartCard);
  var rangeCard = C.card($('range'), {}), rangePlot = C.rangePlot(rangeCard);

  function render() {
    var w = S.w, c = S.c, oc = P.otherCycle(c), rd = P.reportDate(w);
    var lead = P.leadStage(w, c), st = P.stage(lead);
    var r = P.compare(lead, 'overall', 'All', w, c), r2 = P.compare(lead, 'overall', 'All', w, oc);
    var p = P.proj(w, c), m = P.model(w), on = P.modelOn(w), h = P.headline(w, c), ne = P.nextEvent(w);

    /* shell */
    P.setStatus('Report date ' + date.long(rd) + ' · ' + ne.text);
    slider.value = w;
    slider.setAttribute('aria-valuetext', date.long(rd) + ', week ' + (w + 1) + ' of ' + N);
    slider.style.setProperty('--fill', 'calc(8px + (100% - 16px) * ' + (w / (N - 1)) + ')');
    text('week-out', date.long(rd));
    prev.disabled = w === 0;
    next.disabled = w === N - 1;
    radios.forEach(function (x) { x.checked = x.value === c; });
    var hash = '#' + P.serialize(S);
    ['to-report', 'to-report-2', 'brand'].forEach(function (id) { $(id).href = 'index.html' + hash; });
    $('to-methods').href = 'methods.html' + hash;
    $('status').href = 'methods.html' + hash + '&at=checks';
    document.title = 'One-page summary, ' + date.med(rd) + ': Admissions Pacing Report';

    /* head and sentences */
    text('what', 'Summary for leadership · Fall ' + CY + ' entering class · Report of ' + date.long(rd));
    text('headline', P.headlineText(w, c));
    var lede = $('lede');
    C.clear(lede);
    function say(t) { el('li', null, t, lede); }
    say('As of ' + date.full(rd) + ', the fall ' + CY + ' class has ' + int(r.now) + ' ' + P.lower(st.label) + ', ' + P.gapWords(r, c) +
      ' on the same date' + (r.pct !== null ? ' (' + P.pct(r.pct) + ')' : '') + '.');
    var notes = P.notesFor(c, w).filter(function (nt) { return P.affects(nt).indexOf(lead) >= 0; });
    var against = 'Against the ' + oc + ' class, ' + P.lower(st.label) + ' are ' + P.gapShort(r2) + (r2.pct !== null && r2.diff ? ' (' + P.pct(r2.pct) + ')' : '') + '.';
    if (notes.length) say('Read that comparison with care. ' + notes.map(function (nt) { return nt.note; }).join(' ') + ' ' + against);
    else say(against);
    var rest = P.stageRows(w, c).filter(function (x) { return x.stage.key !== lead && x.then >= M.cell_min && x.pct !== null; })
      .sort(function (a, b) { return Math.abs(b.pct) - Math.abs(a.pct); }).slice(0, 2);
    if (rest.length) {
      say('Against the ' + c + ' class at the other stages, ' + rest.map(function (x) { return P.lower(x.stage.label) + ' are ' + P.shareShort(x); }).join(' and ') + '.');
    }
    say(P.projectionSentence(w, c));
    if (m && m.warning) say('The yield model is outside its experience this week. ' + m.warning);
    var counts = p || P.proj(w, oc), open = counts ? counts.open : 0;       // how many admits are undecided does not depend on the baseline
    if (ne.key) {
      say((ne.days === 0 ? P.cap(ne.key.say) + ' is today' : 'There ' + (ne.days === 1 ? 'is one day' : 'are ' + ne.days + ' days') + ' to ' + ne.key.say) +
        (open ? ', and ' + int(open) + ' admitted ' + (open === 1 ? 'student has' : 'students have') + ' not replied.' : '.'));
    } else {
      say('The cycle is complete: this report is ' + ne.text + '.');
    }

    /* six numbers */
    tiles.forEach(function (t) {
      var x = P.compare(t.stage.key, 'overall', 'All', w, c);
      t.value.textContent = int(x.now);
      C.clear(t.delta);
      el('i', 'arr ' + (x.diff > 0 ? 'up' : x.diff < 0 ? 'down' : 'flat'), null, t.delta).setAttribute('aria-hidden', 'true');
      el('span', null, P.signed(x.diff) + (x.pct !== null ? ' (' + P.pct(x.pct) + ')' : ''), t.delta);
      t.then.textContent = c + ' class: ' + int(x.then);
    });

    /* one chart: the leading stage, with nothing after the report date */
    var pc = P.pacingChart({ w: w, c: c, s: lead, d: 'overall', v: '' }, { reveal: false, height: 178, compact: true });
    pc.options.rightPad = 76;
    chartCard.setTitle(st.label + ': running total by weekly report');
    chartCard.setSub('The ' + CY + ' class through ' + date.med(rd) + '. Earlier classes in full.');
    chartCard.setLegend(pc.legend.map(function (item) {
      return { label: item.label.replace(', through the report date', '').replace(' (comparison)', '').replace('Weeks with a note on the ' + c + ' class', 'Weeks with a note'), color: item.color, kind: item.kind };
    }));
    chartCard.setTable(pc.table);
    chartCard.setSource('Lines mark key dates. ED: Early Decision. RD: Regular Decision. Synthetic data.');
    chartPlot.set(pc.options);

    /* the projection against the goal, with its range */
    var R = P.plain(M.range_pct), rows = [];
    if (on) rows.push({ label: 'Yield model', value: m.projected, lo: m.low, hi: m.high, color: 'var(--series-3)', bandColor: 'var(--model-band)' });
    rows.push({ label: 'Pipeline method', value: p ? p.pipeline : null, color: 'var(--series-1)', note: 'no figure yet' });
    rows.push({ label: 'Ratio method', value: p ? p.ratio : null, color: 'var(--series-2)', note: 'no figure yet' });
    if (!on) rows.push({ label: 'Yield model', value: null, color: 'var(--series-3)', note: 'nothing to add this week' });
    rangeCard.setTitle(h ? 'Projected class: the ' + h.short + ' says ' + int(h.value) + ', ' + P.goalWords(h.value)
      : 'No projection can be made from the ' + c + ' class yet');
    rangeCard.setSub(on
      ? 'The shaded bar is the yield model’s ' + R + '% range, ' + int(m.low) + ' to ' + int(m.high) + '. The goal ' + P.rangeWords(h) + '.'
      : p ? 'The yield model is fitted only in the reply window, so there is no range this week.'
        : P.whyNoProjection(w, c));
    rangeCard.setLegend([]);
    rangeCard.setTable({ caption: 'Projected class by method', columns: ['Method', 'Projected class', R + '% range', 'Against the goal'],
      rows: rows.filter(function (x) { return x.value !== null && x.value !== undefined; }).map(function (x) {
        return [x.label, int(x.value), x.lo !== undefined && x.lo !== null ? int(x.lo) + ' to ' + int(x.hi) : '', P.signed(Math.round(x.value) - goal)];
      }) });
    rangeCard.setSource('Pipeline and ratio use the ' + c + ' class as the baseline. Synthetic data.');
    rangePlot.set({ rows: rows, refs: [{ value: goal, label: 'Goal ' + int(goal), name: 'the goal', dash: true }], rowHeight: 30,
      ariaLabel: 'Projected class by method against a goal of ' + int(goal) });

    /* two lines of caveats */
    var cav = $('caveats');
    C.clear(cav);
    el('p', null, 'Every record is synthetic and the college is invented. The class goal of ' + int(goal) + ' is invented too. Any resemblance to a real college is coincidental.', cav);
    var ph = P.phaseOf(w), second = on ? P.rangeNote() : 'No range is shown, because the yield model is fitted only in the reply window.';
    if (w < P.eventWeek('rd_release')) {
      if (p) second += ' Regular Decision offers are not out, so the projection assumes the ' + c + ' class’s admit rates and is a planning number, not a forecast.';
    } else {
      var known = P.backCycles().filter(function (x) { return x !== CY; }).pop();
      var line = known ? P.backSentence(known, P.bases(known)[0], ph) : null;
      if (line) second += ' ' + line;
    }
    el('p', null, second, cav);
    text('foot-left', 'Admissions Pacing Report · one-page summary · week ' + (w + 1) + ' of ' + N);
    text('foot-right', P.cap(P.checksInfo().text));
    P.measure();
  }

  render();
  window.addEventListener('hashchange', function () {
    var st = P.readState();
    if (P.serialize(st) !== P.serialize(S)) { S = st; render(); }
  });
})();
