/*
 * X Analytics Readable Graph - content.js (ISOLATED world)
 * アナリティクス画面で Shadow DOM パネルを表示し、
 * inject.js (MAIN world) から届いた JSON から系列を抽出して自前 Canvas に描画する。
 * 外部通信なし。認証情報・生 JSON は表示しない。
 */
(function () {
  'use strict';

  if (window.__xargContentLoaded) return;
  window.__xargContentLoaded = true;

  var MESSAGE_SOURCE = 'x-analytics-readable-graph';
  var PANEL_ID = 'xarg-panel-host';

  var state = {
    seriesList: [],
    selectedId: null,
    mode: 'log',       // 'log' | 'clip' | 'linear'
    percentile: 99,    // clip 時のパーセンタイル (99 | 95)
    collapsed: false,
    receivedCount: 0
  };

  var ui = null; // Shadow DOM 参照束

  function isAnalyticsPage(loc) {
    var host = loc.hostname;
    if (host === 'analytics.x.com' || host === 'analytics.twitter.com') return true;
    if (host === 'x.com' || host === 'www.x.com' || host === 'twitter.com' || host === 'www.twitter.com') {
      return /^\/i\/account_analytics/.test(loc.pathname);
    }
    return false;
  }

  // --- Shadow DOM 構築 ---

  var PANEL_CSS = [
    ':host { all: initial; }',
    '* { box-sizing: border-box; font-family: -apple-system, BlinkMacSystemFont, "Helvetica Neue", Arial, sans-serif; }',
    '.panel { position: fixed; right: 16px; bottom: 16px; width: 720px; max-width: calc(100vw - 32px);',
    '  background: #15202b; color: #e7e9ea; border: 1px solid rgba(231,233,234,0.18); border-radius: 12px;',
    '  box-shadow: 0 8px 28px rgba(0,0,0,0.55); z-index: 2147483646; overflow: hidden; font-size: 12px; }',
    '.header { display: flex; align-items: center; gap: 8px; padding: 8px 12px;',
    '  background: #1c2733; border-bottom: 1px solid rgba(231,233,234,0.12); }',
    '.title { font-weight: 700; font-size: 12px; flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '.icon-btn { background: none; border: none; color: #9aa4ae; cursor: pointer; font-size: 14px; padding: 2px 6px; border-radius: 4px; }',
    '.icon-btn:hover { color: #e7e9ea; background: rgba(231,233,234,0.1); }',
    '.body { padding: 10px 12px 12px; }',
    '.controls { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 8px; }',
    '.seg { display: inline-flex; border: 1px solid rgba(231,233,234,0.25); border-radius: 6px; overflow: hidden; }',
    '.seg button { background: transparent; border: none; color: #9aa4ae; padding: 4px 10px; cursor: pointer; font-size: 12px; }',
    '.seg button.active { background: #1d9bf0; color: #ffffff; font-weight: 700; }',
    '.seg button:hover:not(.active) { background: rgba(231,233,234,0.08); color: #e7e9ea; }',
    '.seg.pct button.active { background: #f7a531; color: #14171a; }',
    'select { background: #1c2733; color: #e7e9ea; border: 1px solid rgba(231,233,234,0.25); border-radius: 6px;',
    '  padding: 4px 6px; font-size: 12px; max-width: 200px; }',
    '.stats { display: flex; flex-wrap: wrap; gap: 4px 14px; margin: 2px 0 8px; color: #9aa4ae; font-size: 11px; }',
    '.stats b { color: #e7e9ea; font-weight: 700; }',
    '.stats .clipstat b { color: #f7a531; }',
    '.chart-wrap { position: relative; width: 100%; height: 300px; background: #10161d; border-radius: 8px; overflow: hidden; }',
    'canvas { display: block; width: 100%; height: 100%; }',
    '.status { padding: 28px 12px; text-align: center; color: #71767b; font-size: 12px; }',
    '.minimized .body { display: none; }'
  ].join('\n');

  function el(tag, className, text) {
    var e = document.createElement(tag);
    if (className) e.className = className;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function buildPanel() {
    var host = el('div');
    host.id = PANEL_ID;
    var shadow = host.attachShadow({ mode: 'open' });

    var style = el('style');
    style.textContent = PANEL_CSS;
    shadow.appendChild(style);

    var panel = el('div', 'panel');

    // ヘッダ（タイトル＋折りたたみ）
    var header = el('div', 'header');
    var title = el('div', 'title', 'X Analytics Readable Graph');
    var collapseBtn = el('button', 'icon-btn', '−');
    collapseBtn.title = '折りたたみ / 展開';
    header.appendChild(title);
    header.appendChild(collapseBtn);

    // 本体
    var body = el('div', 'body');

    var controls = el('div', 'controls');
    // モード切替
    var modeSeg = el('div', 'seg');
    var btnLog = el('button', '', '対数 (log10)');
    var btnClip = el('button', '', '外れ値クリップ');
    var btnLinear = el('button', '', '元の線形');
    modeSeg.appendChild(btnLog);
    modeSeg.appendChild(btnClip);
    modeSeg.appendChild(btnLinear);
    // クリップ%切替
    var pctSeg = el('div', 'seg pct');
    var btnP99 = el('button', '', 'P99');
    var btnP95 = el('button', '', 'P95');
    pctSeg.appendChild(btnP99);
    pctSeg.appendChild(btnP95);
    // 系列セレクタ
    var seriesSelect = el('select');

    controls.appendChild(modeSeg);
    controls.appendChild(pctSeg);
    controls.appendChild(seriesSelect);

    var stats = el('div', 'stats');

    var chartWrap = el('div', 'chart-wrap');
    var canvas = el('canvas');
    chartWrap.appendChild(canvas);

    var status = el('div', 'status', 'アナリティクス API の JSON 受信待ち…（ページを表示・操作するとグラフが描画されます）');

    body.appendChild(controls);
    body.appendChild(stats);
    body.appendChild(status);
    body.appendChild(chartWrap);
    panel.appendChild(header);
    panel.appendChild(body);
    shadow.appendChild(panel);

    return {
      host: host, shadow: shadow, panel: panel, body: body,
      collapseBtn: collapseBtn, btnLog: btnLog, btnClip: btnClip, btnLinear: btnLinear,
      btnP99: btnP99, btnP95: btnP95, pctSeg: pctSeg, seriesSelect: seriesSelect,
      stats: stats, status: status, chartWrap: chartWrap, canvas: canvas
    };
  }

  // --- 描画更新 ---

  function currentSeries() {
    if (!state.seriesList.length) return null;
    var found = null;
    state.seriesList.forEach(function (s) {
      if (s.id === state.selectedId) found = s;
    });
    return found || state.seriesList[0];
  }

  function fmt(n) {
    return window.XAnalyticsSeries.formatCompactNumber(n);
  }

  function render() {
    if (!ui) return;
    // モードボタン active 状態
    ui.btnLog.classList.toggle('active', state.mode === 'log');
    ui.btnClip.classList.toggle('active', state.mode === 'clip');
    ui.btnLinear.classList.toggle('active', state.mode === 'linear');
    ui.btnP99.classList.toggle('active', state.percentile === 99);
    ui.btnP95.classList.toggle('active', state.percentile === 95);
    ui.pctSeg.style.display = state.mode === 'clip' ? '' : 'none';

    var s = currentSeries();
    // 系列セレクタの選択肢を同期
    var currentOptions = Array.prototype.map.call(ui.seriesSelect.options, function (o) { return o.value; });
    var wanted = state.seriesList.map(function (x) { return x.id; });
    if (currentOptions.join(',') !== wanted.join(',')) {
      ui.seriesSelect.textContent = '';
      state.seriesList.forEach(function (x) {
        var opt = el('option', '', x.label + ' (' + x.points.length + '日)');
        opt.value = x.id;
        ui.seriesSelect.appendChild(opt);
      });
    }
    if (s) ui.seriesSelect.value = s.id;

    if (!s || !s.points.length) {
      ui.status.style.display = '';
      ui.chartWrap.style.display = 'none';
      ui.stats.textContent = '';
      return;
    }
    ui.status.style.display = 'none';
    ui.chartWrap.style.display = '';

    ui.chart.setData({ points: s.points, mode: state.mode, percentile: state.percentile });

    // 統計ミニバー
    var st = window.XAnalyticsSeries.computeStats(s.points);
    var t = ui.chart.getState().transform;
    ui.stats.textContent = '';
    function stat(label, value, cls) {
      var span = el('span', cls || '');
      span.appendChild(document.createTextNode(label + ' '));
      var b = el('b', '', value);
      span.appendChild(b);
      ui.stats.appendChild(span);
    }
    stat('最大値', fmt(st.max));
    stat('中央値', fmt(st.median));
    stat('P99', fmt(st.p99));
    stat('対象日数', String(st.count));
    if (state.mode === 'clip' && t && t.clippedCount > 0) {
      stat('超過日数', t.clippedCount + '日 (上限 ' + fmt(t.cap) + ')', 'clipstat');
    }
  }

  // --- 表示/非表示（SPA 遷移追従） ---

  function syncVisibility() {
    var on = isAnalyticsPage(window.location);
    if (on && !ui) {
      ui = buildPanel();
      document.documentElement.appendChild(ui.host);
      ui.chart = window.XAnalyticsChart.create(ui.canvas);
      bindEvents();
      render();
    } else if (!on && ui) {
      ui.host.remove();
      ui = null;
    }
  }

  function bindEvents() {
    ui.collapseBtn.addEventListener('click', function () {
      state.collapsed = !state.collapsed;
      ui.panel.classList.toggle('minimized', state.collapsed);
      ui.collapseBtn.textContent = state.collapsed ? '＋' : '−';
      if (!state.collapsed) ui.chart.resize();
    });
    ui.btnLog.addEventListener('click', function () { state.mode = 'log'; render(); });
    ui.btnClip.addEventListener('click', function () { state.mode = 'clip'; render(); });
    ui.btnLinear.addEventListener('click', function () { state.mode = 'linear'; render(); });
    ui.btnP99.addEventListener('click', function () { state.percentile = 99; render(); });
    ui.btnP95.addEventListener('click', function () { state.percentile = 95; render(); });
    ui.seriesSelect.addEventListener('change', function () {
      state.selectedId = ui.seriesSelect.value;
      render();
    });
  }

  // --- inject.js (MAIN world) からのメッセージ受信 ---

  window.addEventListener('message', function (event) {
    // 自ページからの同一オリジンメッセージのみ受理
    if (event.source !== window) return;
    if (event.origin !== window.location.origin) return;
    var data = event.data;
    if (!data || data.source !== MESSAGE_SOURCE) return;

    if (data.type === 'ROUTE_CHANGE') {
      syncVisibility();
      return;
    }
    if (data.type !== 'API_JSON') return;
    if (!isAnalyticsPage(window.location)) return;

    var extracted;
    try {
      extracted = window.XAnalyticsSeries.extractSeriesFromPayload(data.payload, data.pathname);
    } catch (e) {
      return;
    }
    if (!extracted || !extracted.length) return;

    state.seriesList = window.XAnalyticsSeries.mergeSeriesList(state.seriesList, extracted);
    state.receivedCount++;
    if (!state.selectedId && state.seriesList.length) {
      state.selectedId = state.seriesList[0].id; // impressions 優先（priority ソート済み）
    }
    if (ui) render();
  });

  // SPA 遷移のフォールバック監視（ROUTE_CHANGE を取りこぼしても追従）
  var lastPath = window.location.pathname + window.location.hostname;
  setInterval(function () {
    var now = window.location.pathname + window.location.hostname;
    if (now !== lastPath) {
      lastPath = now;
      syncVisibility();
    }
  }, 1000);

  window.addEventListener('resize', function () {
    if (ui && ui.chart) ui.chart.resize();
  });

  syncVisibility();

  // document_start で先に傍受済みの JSON があれば再送してもらう
  try {
    window.postMessage({
      source: MESSAGE_SOURCE,
      type: 'CONTENT_READY'
    }, window.location.origin);
  } catch (e) {}
})();
