/* Small SVG chart helpers. No libraries, no build step.
   Every chart gets a hover and keyboard readout, a legend when it has more than one series,
   and a data-table twin, so no value is reachable by color or hover alone.
   A chart is made once and then given new options, so stepping through weeks redraws in place. */
(function () {
  'use strict';
  var NS = 'http://www.w3.org/2000/svg';

  function svgEl(name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    for (var key in attrs) {
      if (attrs[key] !== null && attrs[key] !== undefined) node.setAttribute(key, attrs[key]);
    }
    if (parent) parent.appendChild(node);
    return node;
  }
  function htmlEl(name, cls, text, parent) {
    var node = document.createElement(name);
    if (cls) node.className = cls;
    if (text !== null && text !== undefined) node.textContent = text;
    if (parent) parent.appendChild(node);
    return node;
  }
  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }
  function cssVar(name) {
    return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  }
  function int(v) { return v === null || v === undefined ? 'n/a' : Math.round(v).toLocaleString('en-US'); }

  function niceTicks(lo, hi, target) {
    var span = hi - lo || 1;
    var raw = span / Math.max(1, target);
    var mag = Math.pow(10, Math.floor(Math.log(raw) / Math.LN10));
    var norm = raw / mag;
    var step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
    var start = Math.floor(lo / step + 1e-9) * step;
    var end = Math.ceil(hi / step - 1e-9) * step;
    var out = [];
    for (var v = start; v <= end + step / 2; v += step) out.push(Math.round(v * 1e6) / 1e6);
    return out;
  }
  function scale(d0, d1, r0, r1) {
    return function (v) { return r0 + (v - d0) / (d1 - d0 || 1) * (r1 - r0); };
  }
  function luminance(hex) {
    var h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    var c = [0, 2, 4].map(function (i) {
      var v = parseInt(h.substr(i, 2), 16) / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
  }
  /* Text color that reads on top of a fill given as a CSS custom property. */
  function inkOn(token) {
    var hex = cssVar(token);
    if (!/^#[0-9a-f]{3,6}$/i.test(hex)) return '#ffffff';
    var L = luminance(hex);
    return 1.05 / (L + 0.05) >= (L + 0.05) / 0.053 ? '#ffffff' : '#0b0b0b';
  }

  /* ---------- card, legend, table view, tooltip ---------- */
  function card(parent, o) {
    o = o || {};
    var fig = htmlEl('figure', 'card', null, parent);
    var title = htmlEl('h3', null, o.title || '', fig);
    var sub = htmlEl('p', 'sub', o.subtitle || '', fig);
    var legend = htmlEl('ul', 'legend', null, fig);
    var plot = htmlEl('div', 'plot', null, fig);
    var tip = htmlEl('div', 'tooltip', null, plot);
    tip.setAttribute('role', 'status');
    var after = htmlEl('div', null, null, fig);
    var tableHost = htmlEl('div', null, null, fig);
    var source = htmlEl('p', 'source', o.source || '', fig);
    var ctx = {
      figure: fig, plot: plot, tip: tip, after: after,
      setTitle: function (t) { title.textContent = t; },
      setSub: function (t) { sub.textContent = t || ''; sub.hidden = !t; },
      setSource: function (t) { source.textContent = t || ''; source.hidden = !t; },
      setLegend: function (items) {
        clear(legend);
        (items || []).forEach(function (item) {
          var li = htmlEl('li', null, null, legend);
          var key = htmlEl('span', 'key-' + (item.kind || 'line'), null, li);
          if (item.kind === 'band') { if (item.color) key.style.background = item.color; }
          else if (item.kind === 'dot' || item.kind === 'rect') key.style.background = item.color;
          else key.style.borderTopColor = item.color;
          htmlEl('span', null, item.label, li);
        });
      },
      /* The table keeps its open or closed state when its rows are replaced. */
      setTable: function (t) {
        var was = tableHost.querySelector('details');
        var open = was ? was.open : false;
        clear(tableHost);
        if (!t) return;
        var d = tableView(tableHost, t);
        d.open = open;
      }
    };
    ctx.setSub(o.subtitle);
    ctx.setSource(o.source);
    if (o.legend) ctx.setLegend(o.legend);
    return ctx;
  }

  function tableView(parent, t) {
    var details = htmlEl('details', 'table-view', null, parent);
    htmlEl('summary', null, t.summary || 'Show the data as a table', details);
    var wrap = htmlEl('div', 'table-scroll', null, details);
    wrap.setAttribute('tabindex', '0');
    wrap.setAttribute('role', 'region');
    wrap.setAttribute('aria-label', t.caption || 'Data table');
    var table = htmlEl('table', null, null, wrap);
    if (t.caption) htmlEl('caption', null, t.caption, table).style.cssText = 'text-align:left;caption-side:top;color:var(--ink-2);padding-bottom:6px';
    var head = htmlEl('tr', null, null, htmlEl('thead', null, null, table));
    t.columns.forEach(function (c) { htmlEl('th', null, c, head).setAttribute('scope', 'col'); });
    var body = htmlEl('tbody', null, null, table);
    t.rows.forEach(function (row) {
      var tr = htmlEl('tr', null, null, body);
      row.forEach(function (cell) { htmlEl('td', null, cell, tr); });
    });
    return details;
  }

  function showTip(ctx, x, y, head, rows) {
    var tip = ctx.tip;
    clear(tip);
    if (head) htmlEl('div', 'tt-head', head, tip);
    rows.forEach(function (r) {
      var line = htmlEl('div', 'tt-row', null, tip);
      if (r.color) {
        var key = htmlEl('span', r.kind === 'dot' ? 'key-dot' : r.kind === 'rect' ? 'key-rect' : 'key-line', null, line);
        if (r.kind === 'dot' || r.kind === 'rect') key.style.background = r.color; else key.style.borderTopColor = r.color;
      }
      htmlEl('span', 'tt-val', r.value, line);
      if (r.name) htmlEl('span', 'tt-name', r.name, line);
    });
    tip.classList.add('on');
    var w = ctx.plot.clientWidth, tw = tip.offsetWidth, th = tip.offsetHeight;
    var left = x + 14;
    if (left + tw > w) left = Math.max(0, x - tw - 14);
    var top = Math.max(0, y - th - 10);
    tip.style.left = left + 'px';
    tip.style.top = top + 'px';
  }
  function hideTip(ctx) { ctx.tip.classList.remove('on'); }

  /* Redraw on a width or color-scheme change, and whenever the page hands over new options.
     A plot with no width (a hidden pane) waits for its first real size. */
  var mounted = [];
  function mount(ctx, draw) {
    var last = -1;
    function run() {
      var w = Math.round(ctx.plot.clientWidth);
      if (!w) return;
      last = w;
      Array.prototype.slice.call(ctx.plot.querySelectorAll('svg')).forEach(function (old) { ctx.plot.removeChild(old); });
      hideTip(ctx);
      draw(w);
    }
    if (window.ResizeObserver) {
      new ResizeObserver(function () {
        if (Math.round(ctx.plot.clientWidth) !== last) run();
      }).observe(ctx.plot);
    } else {
      window.addEventListener('resize', run);
    }
    mounted.push(run);
    return { redraw: run };
  }
  function redrawAll() { mounted.forEach(function (run) { run(); }); }

  function textWidth(text, size, bold) { return String(text).length * size * (bold ? 0.6 : 0.56); }

  /* ---------- line chart on a weekly axis ----------
     o.n            number of weeks on the axis
     o.series       [{ label, color, values, width, endLabel, endDot, tip, tipValues }]
     o.band         { lo, hi, color, label }  a range around one series
     o.hlines       [{ value, label, color, dash }]  a goal or an outcome
     o.markers      [{ i, label, short, priority }]  key dates
     o.report       { i, label }  the report date
     o.shades       [{ from, to }]  weeks covered by a note
     o.xTicks       [{ i, label }]
     The crosshair lists every series that has a value in that week. */
  function weekChart(ctx) {
    var o = null;
    var m = mount(ctx, function (W) { if (o) drawWeek(ctx, W, o); });
    return { set: function (opts) { o = opts; m.redraw(); } };
  }

  function drawWeek(ctx, W, o) {
    var narrow = W < 560;
    var H = o.height || (narrow ? 300 : 340);
    var n = o.n;
    var markers = o.markers || [];
    var top = 10 + (o.report ? 16 : 0) + (markers.length ? 30 : 0);
    var rightLabels = !narrow && o.rightLabels !== false;
    var m = { t: top, r: rightLabels ? (o.rightPad || 104) : 12, b: 28, l: o.leftPad || 46 };
    var x = scale(0, n - 1, m.l + 2, W - m.r - 2);

    var all = [];
    o.series.forEach(function (s) { s.values.forEach(function (v) { if (v !== null && v !== undefined) all.push(v); }); });
    if (o.band) o.band.lo.concat(o.band.hi).forEach(function (v) { if (v !== null && v !== undefined) all.push(v); });
    (o.hlines || []).forEach(function (h) { all.push(h.value); });
    if (!all.length) all = [0, 1];
    var lo = o.yMin !== undefined ? o.yMin : Math.min.apply(null, all);
    var hi = Math.max.apply(null, all);
    if (hi <= lo) hi = lo + 1;
    var yT = niceTicks(lo, hi, narrow ? 4 : 5);
    var y = scale(yT[0], yT[yT.length - 1], H - m.b, m.t);
    var compact = yT[yT.length - 1] >= 10000;
    var yFmt = o.yFmt || function (v) { return compact && v ? (v / 1000) + 'K' : int(v); };
    var tipFmt = o.tipFmt || int;

    var root = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', tabindex: 0, 'aria-label': o.ariaLabel || '', 'class': 'hit' }, null);
    ctx.plot.insertBefore(root, ctx.tip);

    var g = svgEl('g', { 'class': 'tick' }, root);
    yT.forEach(function (t) {
      svgEl('line', { x1: m.l, x2: W - m.r, y1: y(t), y2: y(t), stroke: 'var(--grid)', 'stroke-width': 1 }, g);
      svgEl('text', { x: m.l - 8, y: y(t) + 4, 'text-anchor': 'end' }, g).textContent = yFmt(t);
    });
    svgEl('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, stroke: 'var(--axis)', 'stroke-width': 1 }, root);

    var xt = o.xTicks || [];
    var every = xt.length > 1 && (x(n - 1) - x(0)) / xt.length < 34 ? 2 : 1;
    var gx = svgEl('g', { 'class': 'tick' }, root);
    xt.forEach(function (t, k) {
      if (k % every !== 0) return;
      svgEl('line', { x1: x(t.i), x2: x(t.i), y1: H - m.b, y2: H - m.b + 4, stroke: 'var(--axis)', 'stroke-width': 1 }, gx);
      svgEl('text', { x: x(t.i), y: H - m.b + 18, 'text-anchor': 'middle' }, gx).textContent = t.label;
    });

    (o.shades || []).forEach(function (sh) {
      var half = (x(1) - x(0)) / 2;
      var s0 = Math.max(m.l, x(sh.from) - half), s1 = Math.min(W - m.r, x(sh.to) + half);
      svgEl('rect', { x: s0, y: m.t, width: Math.max(0, s1 - s0), height: H - m.b - m.t, fill: 'var(--band)' }, root);
    });

    /* Key dates: a hairline each, and a label wherever one fits in the two rows above the plot. */
    var rowsUsed = [[], []];
    var order = markers.slice().sort(function (a, b) { return (b.priority || 0) - (a.priority || 0) || a.i - b.i; });
    order.forEach(function (k) {
      var text = narrow ? (k.short || k.label) : k.label;
      var tw = textWidth(text, 11) + 8;
      var cx = Math.min(Math.max(x(k.i), tw / 2 + 1), W - tw / 2 - 1);
      k.row = -1;
      for (var r = 0; r < 2 && k.row < 0; r++) {
        var free = rowsUsed[r].every(function (iv) { return cx + tw / 2 <= iv[0] || cx - tw / 2 >= iv[1]; });
        if (free) { rowsUsed[r].push([cx - tw / 2, cx + tw / 2]); k.row = r; k.cx = cx; k.text = text; }
      }
    });
    markers.forEach(function (k) {
      var topY = k.row === 1 ? m.t - 17 : m.t - 3;
      svgEl('line', { x1: x(k.i), x2: x(k.i), y1: topY, y2: H - m.b, stroke: 'var(--axis)', 'stroke-width': 1 }, root);
    });

    if (o.band) {
      var hiPts = [], loPts = [];
      o.band.hi.forEach(function (v, i) {
        if (v === null || v === undefined) return;
        hiPts.push(x(i).toFixed(1) + ',' + y(v).toFixed(1));
        loPts.unshift(x(i).toFixed(1) + ',' + y(o.band.lo[i]).toFixed(1));
      });
      if (hiPts.length === 1) {
        var only = o.band.hi.findIndex(function (v) { return v !== null && v !== undefined; });
        svgEl('rect', { x: x(only) - 4, y: y(o.band.hi[only]), width: 8, height: Math.max(1, y(o.band.lo[only]) - y(o.band.hi[only])), rx: 2, fill: o.band.color || 'var(--band)' }, root);
      } else if (hiPts.length > 1) {
        svgEl('polygon', { points: hiPts.concat(loPts).join(' '), fill: o.band.color || 'var(--band)' }, root);
      }
    }

    var labels = [];     // candidates, in priority order
    (o.hlines || []).forEach(function (h) {
      svgEl('line', { x1: m.l, x2: W - m.r, y1: y(h.value), y2: y(h.value), stroke: h.color || 'var(--ink)', 'stroke-width': 1.5, 'stroke-dasharray': h.dash ? '5 4' : null }, root);
      if (rightLabels) labels.push({ x: W - m.r + 8, y: y(h.value) + 4, text: h.label, anchor: 'start', strong: !!h.strong, edge: true });
      else labels.push({ x: W - m.r - 2, y: y(h.value) - 6, text: h.label, anchor: 'end', halo: true, strong: !!h.strong });
    });

    o.series.forEach(function (s) {
      var d = '', lastI = -1, pen = false;
      var has = function (k) { return s.values[k] !== null && s.values[k] !== undefined; };
      s.values.forEach(function (v, i) {
        if (!has(i)) { pen = false; return; }
        d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
        pen = true;
        lastI = i;
      });
      if (d) svgEl('path', { d: d, fill: 'none', stroke: s.color, 'stroke-width': s.width || 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, root);
      s.values.forEach(function (v, i) {       // a week with no neighbor on either side still gets a mark
        if (has(i) && !has(i - 1) && !has(i + 1) && i !== lastI) {
          svgEl('circle', { cx: x(i), cy: y(v), r: 3.5, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2 }, root);
        }
      });
      if (lastI < 0) return;
      if (s.endDot !== false) svgEl('circle', { cx: x(lastI), cy: y(s.values[lastI]), r: 4, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2 }, root);
      if (s.endLabel) labels.push({ x: x(lastI) + 9, y: y(s.values[lastI]) + 4, text: s.endLabel, anchor: 'start', strong: !!s.strong, halo: lastI < n - 1, edge: rightLabels && lastI === n - 1 });
    });

    if (o.report) {
      var rx = x(o.report.i);
      svgEl('line', { x1: rx, x2: rx, y1: 16, y2: H - m.b, stroke: 'var(--ink)', 'stroke-width': 1.25 }, root);
      var rw = textWidth(o.report.label, 12.5, true);
      var rcx = Math.min(Math.max(rx, rw / 2 + 2), W - rw / 2 - 2);
      svgEl('text', { x: rcx, y: 11, 'text-anchor': 'middle', 'class': 'direct strong' }, root).textContent = o.report.label;
    }
    /* Key-date names go on last, with a halo, so no line runs through them. */
    markers.forEach(function (k) {
      if (k.row < 0) return;
      svgEl('text', { x: k.cx, y: k.row === 1 ? m.t - 21 : m.t - 7, 'text-anchor': 'middle', 'class': 'mark-label halo' }, root).textContent = k.text;
    });

    /* Labels in the right margin that would touch are spread apart, each joined to its line by a
       short leader. Any other label that would run off the chart or sit on one already placed is
       dropped; the legend, the readout, and the table carry it. */
    var edge = labels.filter(function (L) { return L.edge; }).sort(function (a, b) { return a.y - b.y; });
    edge.forEach(function (L) { L.y0 = L.y; });
    var groups = edge.map(function (L) { return { items: [L], mid: L.y }; }), again = true;
    while (again) {
      again = false;
      for (var gi = 0; gi < groups.length - 1; gi++) {
        var ga = groups[gi], gb = groups[gi + 1];
        if ((gb.mid - (gb.items.length - 1) * 7) - (ga.mid + (ga.items.length - 1) * 7) < 14) {
          var both = ga.items.concat(gb.items);
          groups.splice(gi, 2, { items: both, mid: both.reduce(function (sum, L) { return sum + L.y0; }, 0) / both.length });
          again = true;
          break;
        }
      }
    }
    groups.forEach(function (gr) {
      gr.items.forEach(function (L, k) {
        L.y = gr.mid + (k - (gr.items.length - 1) / 2) * 14;
        if (Math.abs(L.y - L.y0) > 3) svgEl('line', { x1: L.x - 7, y1: L.y0 - 4, x2: L.x - 2, y2: L.y - 4, stroke: 'var(--muted)', 'stroke-width': 1 }, root);
      });
    });
    var placed = [];
    labels.forEach(function (L) {
      var tw = textWidth(L.text, 12.5, L.strong);
      var x0 = L.anchor === 'end' ? L.x - tw : L.x, x1 = x0 + tw;
      if (x0 < 0 || x1 > W) return;
      var box = [x0, L.y - 11, x1, L.y + 4];
      var hits = placed.some(function (b) { return box[0] < b[2] + 4 && box[2] > b[0] - 4 && box[1] < b[3] + 1 && box[3] > b[1] - 1; });
      if (hits && !L.edge) return;       // labels in the margin were already spread apart
      placed.push(box);
      svgEl('text', { x: L.x, y: L.y, 'text-anchor': L.anchor, 'class': 'direct' + (L.strong ? ' strong' : '') + (L.halo ? ' halo' : '') }, root).textContent = L.text;
    });

    /* Crosshair layer */
    var tips = o.series.filter(function (s) { return s.tip !== false; });
    var hair = svgEl('line', { y1: m.t, y2: H - m.b, stroke: 'var(--muted)', 'stroke-width': 1, visibility: 'hidden' }, root);
    var dots = tips.map(function (s) {
      return svgEl('circle', { r: 4.5, fill: s.color, stroke: 'var(--surface)', 'stroke-width': 2, visibility: 'hidden' }, root);
    });
    var current = -1;
    function show(i) {
      current = i;
      hair.setAttribute('x1', x(i)); hair.setAttribute('x2', x(i)); hair.setAttribute('visibility', 'visible');
      var rows = [], topY = H - m.b;
      tips.forEach(function (s, k) {
        var v = (s.tipValues || s.values)[i];
        if (v === null || v === undefined) { dots[k].setAttribute('visibility', 'hidden'); return; }
        dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(v)); dots[k].setAttribute('visibility', 'visible');
        topY = Math.min(topY, y(v));
        rows.push({ color: s.color, value: tipFmt(v), name: s.label });
      });
      if (o.band && o.band.lo[i] !== null && o.band.lo[i] !== undefined) {
        rows.push({ value: tipFmt(o.band.lo[i]) + ' to ' + tipFmt(o.band.hi[i]), name: o.band.label });
      }
      if (o.tipExtra) rows = rows.concat(o.tipExtra(i) || []);
      showTip(ctx, x(i), topY, o.tipHead ? o.tipHead(i) : '', rows);
    }
    function hide() {
      current = -1;
      hair.setAttribute('visibility', 'hidden');
      dots.forEach(function (d) { d.setAttribute('visibility', 'hidden'); });
      hideTip(ctx);
    }
    var overlay = svgEl('rect', { x: m.l, y: 0, width: W - m.l - m.r, height: H, fill: 'transparent' }, root);
    overlay.addEventListener('pointermove', function (ev) {
      var box = root.getBoundingClientRect();
      var px = (ev.clientX - box.left) * (W / box.width);
      var i = Math.max(0, Math.min(n - 1, Math.round((px - x(0)) / ((x(n - 1) - x(0)) / (n - 1)))));
      if (i !== current) show(i);
    });
    overlay.addEventListener('pointerleave', hide);
    root.addEventListener('focus', function () { show(o.focusIndex !== undefined ? o.focusIndex : n - 1); });
    root.addEventListener('blur', hide);
    root.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowLeft') { show(Math.max(0, (current < 0 ? n : current) - 1)); ev.preventDefault(); ev.stopPropagation(); }
      if (ev.key === 'ArrowRight') { show(Math.min(n - 1, current + 1)); ev.preventDefault(); ev.stopPropagation(); }
      if (ev.key === 'Escape') hide();
    });
  }

  /* ---------- dot and range: one row per method on a shared scale, with reference lines ----------
     o.rows   [{ label, value, lo, hi, color, bandColor, note }]
     o.refs   [{ value, label, dash }] */
  function rangePlot(ctx) {
    var o = null;
    var m = mount(ctx, function (W) { if (o) drawRange(ctx, W, o); });
    return { set: function (opts) { o = opts; m.redraw(); } };
  }

  function drawRange(ctx, W, o) {
    var rowH = o.rowHeight || 30;
    var m = { t: 24, r: 44, b: 26, l: 106 };
    var H = m.t + m.b + rowH * o.rows.length;
    var vals = [];
    o.rows.forEach(function (r) { [r.value, r.lo, r.hi].forEach(function (v) { if (v !== null && v !== undefined) vals.push(v); }); });
    (o.refs || []).forEach(function (r) { vals.push(r.value); });
    var lo = Math.min.apply(null, vals), hi = Math.max.apply(null, vals);
    var pad = Math.max(5, (hi - lo) * 0.08);
    var xT = niceTicks(lo - pad, hi + pad, W < 430 ? 3 : 5);
    var x = scale(xT[0], xT[xT.length - 1], m.l, W - m.r);
    var root = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.ariaLabel || '' }, null);
    ctx.plot.insertBefore(root, ctx.tip);
    var gx = svgEl('g', { 'class': 'tick' }, root);
    xT.forEach(function (t) {
      svgEl('line', { x1: x(t), x2: x(t), y1: m.t, y2: H - m.b, stroke: 'var(--grid)', 'stroke-width': 1 }, gx);
      svgEl('text', { x: x(t), y: H - m.b + 17, 'text-anchor': 'middle' }, gx).textContent = int(t);
    });
    var topUsed = [];
    (o.refs || []).forEach(function (r) {
      svgEl('line', { x1: x(r.value), x2: x(r.value), y1: m.t - 6, y2: H - m.b, stroke: 'var(--ink)', 'stroke-width': 1.5, 'stroke-dasharray': r.dash ? '5 4' : null }, root);
      var tw = textWidth(r.label, 12.5, true);
      var cx = Math.min(Math.max(x(r.value), tw / 2 + 2), W - tw / 2 - 2);
      if (topUsed.some(function (iv) { return cx - tw / 2 < iv[1] + 6 && cx + tw / 2 > iv[0] - 6; })) return;
      topUsed.push([cx - tw / 2, cx + tw / 2]);
      svgEl('text', { x: cx, y: 12, 'text-anchor': 'middle', 'class': 'direct strong' }, root).textContent = r.label;
    });
    o.rows.forEach(function (r, i) {
      var cy = m.t + rowH * (i + 0.5);
      svgEl('text', { x: m.l - 12, y: cy + 4, 'text-anchor': 'end', 'class': 'direct' }, root).textContent = r.label;
      if (r.value === null || r.value === undefined) {
        svgEl('text', { x: m.l + 8, y: cy + 4, 'class': 'halo' }, root).textContent = r.note || 'not available';
        return;
      }
      var end = x(r.value);
      if (r.lo !== null && r.lo !== undefined) {
        svgEl('rect', { x: x(r.lo), y: cy - 5, width: Math.max(1, x(r.hi) - x(r.lo)), height: 10, rx: 4, fill: r.bandColor || 'var(--band)' }, root);
        end = Math.max(end, x(r.hi));
      }
      svgEl('circle', { cx: x(r.value), cy: cy, r: 5, fill: r.color, stroke: 'var(--surface)', 'stroke-width': 2 }, root);
      var text = int(r.value);
      var right = end + 10 + textWidth(text, 12.5, true) < W;
      svgEl('text', { x: right ? end + 10 : (r.lo !== null && r.lo !== undefined ? x(r.lo) : x(r.value)) - 10, y: cy + 4, 'text-anchor': right ? 'start' : 'end', 'class': 'direct strong halo' }, root).textContent = text;
      var said = r.label + ': ' + int(r.value) + (r.lo !== null && r.lo !== undefined ? ', range ' + int(r.lo) + ' to ' + int(r.hi) : '');
      var hit = svgEl('rect', { x: 0, y: cy - rowH / 2, width: W, height: rowH, fill: 'transparent', tabindex: 0, 'class': 'hit', role: 'img', 'aria-label': said }, root);
      function on() {
        var rows = [{ color: r.color, kind: 'dot', value: int(r.value), name: 'projected class' }];
        if (r.lo !== null && r.lo !== undefined) rows.push({ value: int(r.lo) + ' to ' + int(r.hi), name: '90% range' });
        (o.refs || []).forEach(function (ref) { rows.push({ value: (r.value - ref.value >= 0 ? '+' : '−') + int(Math.abs(r.value - ref.value)), name: 'against ' + ref.name }); });
        showTip(ctx, x(r.value), cy - 6, r.label, rows);
      }
      function off() { hideTip(ctx); }
      hit.addEventListener('pointermove', on); hit.addEventListener('pointerleave', off);
      hit.addEventListener('focus', on); hit.addEventListener('blur', off);
    });
  }

  /* ---------- tall segmented bar: one whole split into parts ----------
     parts [{ label, value, token, text, tipRows }]. A part prints its figure only where it fits. */
  function segBar(ctx, parts, said) {
    var old = ctx.plot.querySelector('.segbar');
    if (old) ctx.plot.removeChild(old);
    if (ctx.segWatch) { ctx.segWatch.disconnect(); ctx.segWatch = null; }
    var live = parts.filter(function (p) { return p.value > 0; });
    if (!live.length) return;          // nothing to split: no bar at all
    var bar = htmlEl('div', 'segbar', null, null);
    ctx.plot.insertBefore(bar, ctx.tip);
    bar.setAttribute('role', 'group');
    bar.setAttribute('aria-label', said || '');
    var nodes = live.map(function (p) {
      var b = htmlEl('div', 'part hit', null, bar);
      b.style.flex = p.value + ' 1 0px';
      b.style.background = 'var(' + p.token + ')';
      b.style.color = inkOn(p.token);
      b.setAttribute('tabindex', '0');
      b.setAttribute('role', 'img');
      b.setAttribute('aria-label', p.label + ': ' + p.tipRows.map(function (r) { return r.value + ' ' + r.name; }).join(', '));
      var t = htmlEl('span', null, p.text, b);
      function on() { showTip(ctx, b.offsetLeft + b.offsetWidth / 2, bar.offsetTop, p.label, p.tipRows); }
      function off() { hideTip(ctx); }
      b.addEventListener('pointermove', on); b.addEventListener('pointerleave', off);
      b.addEventListener('focus', on); b.addEventListener('blur', off);
      return { box: b, text: t };
    });
    function fit() {
      nodes.forEach(function (nd) {
        nd.text.style.display = '';
        if (nd.text.offsetWidth + 14 > nd.box.clientWidth) nd.text.style.display = 'none';
      });
    }
    fit();
    if (window.ResizeObserver) { ctx.segWatch = new ResizeObserver(fit); ctx.segWatch.observe(bar); }
  }

  /* ---------- bars that sit in table cells ---------- */
  function divergeBar(share, most) {      // share and most are ratios; the bar grows from the middle
    var node = htmlEl('span', 'dbar', null, null);
    node.setAttribute('aria-hidden', 'true');
    if (share === null || share === undefined || !isFinite(share) || !share) return node;
    var i = htmlEl('i', share > 0 ? 'pos' : 'neg', null, node);
    i.style.width = (Math.min(1, Math.abs(share) / (most || 1)) * 50).toFixed(1) + '%';
    return node;
  }
  function magBar(value, most, cls) {
    var node = htmlEl('span', 'mbar' + (cls ? ' ' + cls : ''), null, null);
    node.setAttribute('aria-hidden', 'true');
    if (value > 0) htmlEl('i', null, null, node).style.width = (Math.min(1, value / (most || 1)) * 100).toFixed(1) + '%';
    return node;
  }

  /* Colors come from CSS custom properties, so a theme change repaints by itself. Charts are
     redrawn anyway, because text set inside a fill picks black or white by the fill's lightness. */
  var themeHooks = [];
  function onTheme(fn) { themeHooks.push(fn); }
  function themeChanged() { redrawAll(); themeHooks.forEach(function (fn) { fn(); }); }
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    if (mq.addEventListener) mq.addEventListener('change', themeChanged);
  }
  if (window.MutationObserver) {
    new MutationObserver(themeChanged).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
  }

  window.Charts = {
    int: int, htmlEl: htmlEl, svgEl: svgEl, clear: clear, cssVar: cssVar, inkOn: inkOn,
    card: card, tableView: tableView, showTip: showTip, hideTip: hideTip,
    weekChart: weekChart, rangePlot: rangePlot, segBar: segBar, divergeBar: divergeBar, magBar: magBar,
    redrawAll: redrawAll, onTheme: onTheme
  };
})();
