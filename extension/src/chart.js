/*
 * X Analytics Readable Graph - chart.js
 * 自前 Canvas 2D 棒グラフ描画モジュール（外部ライブラリなし・HiDPI 対応）。
 * X ダーク画面に馴染む高コントラスト UI。
 * 依存: window.XAnalyticsSeries（series.js を先に読み込むこと）
 */
(function (root) {
  'use strict';

  var COLORS = {
    bar: '#1d9bf0',          // X ブルー（単一系列）
    barHover: '#4cb3f5',
    clipped: '#f7a531',      // アンバー（クリップ状態色。色だけに頼らず ▲/CLIP/注記を併用）
    clippedHover: '#ffbe5c',
    grid: 'rgba(231, 233, 234, 0.09)',
    axisText: '#9aa4ae',
    text: '#e7e9ea',
    muted: '#71767b',
    crosshair: 'rgba(231, 233, 234, 0.35)',
    tooltipBg: 'rgba(22, 30, 40, 0.96)',
    tooltipBorder: 'rgba(231, 233, 234, 0.18)',
    capLine: 'rgba(247, 165, 49, 0.75)'
  };

  var FONT = '11px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';
  var FONT_BOLD = 'bold 11px -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif';

  function formatFull(n) {
    if (n === null || n === undefined || !isFinite(n)) return '-';
    var neg = n < 0;
    var abs = Math.abs(n);
    var rounded = Math.round(abs * 100) / 100;
    var parts = String(rounded).split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (neg ? '-' : '') + parts.join('.');
  }

  function createChart(canvas, opts) {
    opts = opts || {};
    var seriesLib = root.XAnalyticsSeries;
    if (!seriesLib) throw new Error('XAnalyticsChart: XAnalyticsSeries が読み込まれていません');

    var ctx = canvas.getContext('2d');
    var state = {
      points: [],
      mode: 'log',
      percentile: 99,
      stats: null,
      transform: null,
      ticks: [],
      hoverIndex: -1,
      geom: null // 描画時に確定する座標情報
    };

    function setData(data) {
      state.points = (data && data.points) || [];
      if (data && data.mode) state.mode = data.mode;
      if (data && data.percentile !== undefined) state.percentile = data.percentile;
      state.stats = seriesLib.computeStats(state.points);
      state.transform = seriesLib.transformSeries(state.points, state.mode, { percentile: state.percentile });
      state.ticks = seriesLib.buildYAxisTicks(state.mode, state.stats, state.transform);
      if (state.hoverIndex >= state.points.length) state.hoverIndex = -1;
      draw();
    }

    function setMode(mode, percentile) {
      setData({ points: state.points, mode: mode, percentile: percentile });
    }

    function setHoverIndex(idx) {
      if (idx === null || idx === undefined || idx < 0 || idx >= state.points.length) {
        state.hoverIndex = -1;
      } else {
        state.hoverIndex = idx;
      }
      draw();
    }

    function getHoverIndex() { return state.hoverIndex; }

    function resize() {
      draw();
    }

    function draw() {
      var dpr = root.devicePixelRatio || 1;
      var cssW = canvas.clientWidth || canvas.width || 600;
      var cssH = canvas.clientHeight || canvas.height || 300;
      var pxW = Math.max(1, Math.round(cssW * dpr));
      var pxH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== pxW) canvas.width = pxW;
      if (canvas.height !== pxH) canvas.height = pxH;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
      ctx.font = FONT;

      var pts = state.transform ? state.transform.transformedPoints : [];
      if (pts.length === 0) {
        ctx.fillStyle = COLORS.muted;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText('データ待機中…', cssW / 2, cssH / 2);
        state.geom = null;
        return;
      }

      var padL = 52, padR = 14, padT = 30, padB = 30;
      var plotW = Math.max(10, cssW - padL - padR);
      var plotH = Math.max(10, cssH - padT - padB);

      // 変換後ドメイン
      var dMin = Math.min(0, state.transform.yMin);
      var dMax = state.transform.yMax;
      if (!(dMax > dMin)) dMax = dMin + 1;
      dMax += (dMax - dMin) * 0.06; // 上側の余白

      function yPos(yv) {
        return padT + (dMax - yv) / (dMax - dMin) * plotH;
      }

      var n = pts.length;
      var slot = plotW / n;
      var barW = Math.max(1, slot - (slot > 3 ? 1.5 : 0));
      function xCenter(i) { return padL + slot * (i + 0.5); }

      // --- グリッド線＋Y 軸ラベル（実数表記・近接ラベル間引き） ---
      ctx.textAlign = 'right';
      ctx.textBaseline = 'middle';
      var lastLabelY = null;
      state.ticks.forEach(function (t) {
        var y = yPos(t.yValue);
        if (y < padT - 1 || y > padT + plotH + 1) return;
        ctx.strokeStyle = COLORS.grid;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, y + 0.5);
        ctx.lineTo(padL + plotW, y + 0.5);
        ctx.stroke();
        if (lastLabelY === null || Math.abs(y - lastLabelY) >= 14) {
          ctx.fillStyle = COLORS.axisText;
          ctx.fillText(t.label, padL - 6, y);
          lastLabelY = y;
        }
      });

      // --- X 軸の日付ラベル（重ならない間隔） ---
      var maxLabels = Math.max(2, Math.floor(plotW / 56));
      var step = Math.max(1, Math.ceil(n / maxLabels));
      ctx.fillStyle = COLORS.axisText;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'top';
      for (var i = 0; i < n; i += step) {
        var d = pts[i].date || '';
        var label = d.slice(5); // MM-DD
        if (i === 0) label = d.slice(0, 4) + '/' + label; // 先頭は年付き
        ctx.fillText(label, xCenter(i), padT + plotH + 6);
      }
      // 軸線
      ctx.strokeStyle = COLORS.grid;
      ctx.beginPath();
      ctx.moveTo(padL, padT + plotH + 0.5);
      ctx.lineTo(padL + plotW, padT + plotH + 0.5);
      ctx.stroke();

      // --- 棒 ---
      var baseYv = 0; // 変換空間での 0（log10(0+1)=0）
      if (baseYv < dMin) baseYv = dMin;
      if (baseYv > dMax) baseYv = dMax;
      var baselineY = yPos(baseYv);
      for (var j = 0; j < n; j++) {
        var p = pts[j];
        var yTop = yPos(p.displayValue);
        var y0 = Math.min(baselineY, yTop);
        var h = Math.max(1, Math.abs(baselineY - yTop));
        var x = xCenter(j) - barW / 2;
        var isHover = j === state.hoverIndex;
        if (p.clipped) {
          ctx.fillStyle = isHover ? COLORS.clippedHover : COLORS.clipped;
        } else {
          ctx.fillStyle = isHover ? COLORS.barHover : COLORS.bar;
        }
        ctx.fillRect(x, y0, barW, h);
        // クリップマーカー ▲
        if (p.clipped) {
          var cx = xCenter(j);
          var triY = Math.max(padT + 2, yTop - 4);
          ctx.fillStyle = COLORS.clipped;
          ctx.beginPath();
          ctx.moveTo(cx, triY - 5);
          ctx.lineTo(cx - 4, triY + 1);
          ctx.lineTo(cx + 4, triY + 1);
          ctx.closePath();
          ctx.fill();
        }
      }

      // --- クリップ上限の破線＋CLIP バッジ＋上部注記 ---
      if (state.mode === 'clip' && state.transform.clippedCount > 0) {
        var capY = yPos(state.transform.cap);
        ctx.strokeStyle = COLORS.capLine;
        ctx.setLineDash([4, 3]);
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(padL, capY + 0.5);
        ctx.lineTo(padL + plotW, capY + 0.5);
        ctx.stroke();
        ctx.setLineDash([]);
        // CLIP バッジ
        ctx.font = FONT_BOLD;
        var badge = 'CLIP';
        var bw = ctx.measureText(badge).width + 10;
        ctx.fillStyle = COLORS.clipped;
        ctx.fillRect(padL + plotW - bw, capY - 16, bw, 14);
        ctx.fillStyle = '#14171a';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(badge, padL + plotW - bw / 2, capY - 9);
        // 上部注記
        ctx.font = FONT;
        ctx.fillStyle = COLORS.clipped;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        var capLabel = seriesLib.formatCompactNumber(state.transform.cap);
        ctx.fillText(
          '上限 P' + state.percentile + ' (' + capLabel + ') でクリップ: ' +
          state.transform.clippedCount + '日超過',
          padL, padT - 14
        );
      } else if (state.mode === 'log') {
        ctx.font = FONT;
        ctx.fillStyle = COLORS.muted;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.fillText('対数スケール (log10) — 目盛は実数', padL, padT - 14);
      }

      // --- ホバー: 縦クロスヘア＋ツールチップ ---
      if (state.hoverIndex >= 0 && state.hoverIndex < n) {
        var hi = state.hoverIndex;
        var hp = pts[hi];
        var hx = xCenter(hi);
        ctx.strokeStyle = COLORS.crosshair;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(hx + 0.5, padT);
        ctx.lineTo(hx + 0.5, padT + plotH);
        ctx.stroke();

        var lines = [hp.date];
        if (hp.clipped) {
          lines.push('上限超過（' + seriesLib.formatCompactNumber(state.transform.cap) + ' で表示）');
          lines.push('実数: ' + formatFull(hp.rawValue));
        } else {
          lines.push('実数: ' + formatFull(hp.rawValue));
        }
        ctx.font = FONT;
        var tw = 0;
        lines.forEach(function (l) { tw = Math.max(tw, ctx.measureText(l).width); });
        var boxW = tw + 16;
        var boxH = lines.length * 15 + 10;
        var bx = hx + 10;
        if (bx + boxW > padL + plotW) bx = hx - 10 - boxW;
        var by = padT + 6;
        ctx.fillStyle = COLORS.tooltipBg;
        ctx.strokeStyle = COLORS.tooltipBorder;
        ctx.lineWidth = 1;
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(bx, by, boxW, boxH, 4);
        else ctx.rect(bx, by, boxW, boxH);
        ctx.fill();
        ctx.stroke();
        ctx.textAlign = 'left';
        ctx.textBaseline = 'top';
        lines.forEach(function (l, li) {
          ctx.fillStyle = li === 0 ? COLORS.text : (hp.clipped && li === 1 ? COLORS.clipped : COLORS.axisText);
          ctx.fillText(l, bx + 8, by + 6 + li * 15);
        });
      }

      state.geom = { padL: padL, padT: padT, plotW: plotW, plotH: plotH, n: n, slot: slot };
    }

    // マウスホバー
    canvas.addEventListener('mousemove', function (ev) {
      if (!state.geom) return;
      var rect = canvas.getBoundingClientRect();
      var x = ev.clientX - rect.left;
      var g = state.geom;
      if (x < g.padL || x > g.padL + g.plotW) {
        if (state.hoverIndex !== -1) setHoverIndex(-1);
        return;
      }
      var idx = Math.floor((x - g.padL) / g.slot);
      if (idx < 0) idx = 0;
      if (idx >= g.n) idx = g.n - 1;
      if (idx !== state.hoverIndex) setHoverIndex(idx);
    });
    canvas.addEventListener('mouseleave', function () { setHoverIndex(-1); });

    return {
      setData: setData,
      setMode: setMode,
      setHoverIndex: setHoverIndex,
      getHoverIndex: getHoverIndex,
      resize: resize,
      getState: function () { return state; }
    };
  }

  root.XAnalyticsChart = { create: createChart, COLORS: COLORS, formatFull: formatFull };
})(typeof self !== 'undefined' ? self : this);
