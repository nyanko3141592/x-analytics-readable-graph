/*
 * X Analytics Readable Graph - series.js
 * 系列抽出・変換の純粋関数モジュール（Node / ブラウザ両用 UMD）。
 * 外部通信・外部ライブラリ依存なし。
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.XAnalyticsSeries = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var MAX_DEPTH = 14;
  var MIN_POINTS = 3;

  // 既知メトリクス定義（priority が小さいほど優先。impressions 最優先）
  var METRICS = [
    { id: 'impressions', label: 'インプレッション', priority: 0,
      aliases: ['impressions', 'impression', 'impressioncount', 'views', 'viewcount', 'view', 'reach'] },
    { id: 'follows', label: 'フォロー推移', priority: 1,
      aliases: ['follows', 'newfollows', 'followers', 'followersgained', 'netfollows', 'followercount', 'followerscount'] },
    { id: 'engagements', label: 'エンゲージメント', priority: 2,
      aliases: ['engagements', 'engagement', 'totalengagements', 'engagementcount'] },
    { id: 'profile_visits', label: 'プロフィール訪問', priority: 3,
      aliases: ['profilevisits', 'profilevisit', 'profileviews', 'profileview'] },
    { id: 'likes', label: 'いいね', priority: 4,
      aliases: ['likes', 'like', 'likecount', 'favorites', 'favoritecount'] },
    { id: 'replies', label: '返信', priority: 5,
      aliases: ['replies', 'reply', 'replycount', 'comments'] },
    { id: 'retweets', label: 'リポスト', priority: 6,
      aliases: ['retweets', 'retweet', 'retweetcount', 'reposts', 'repost', 'repostcount', 'shares'] },
    { id: 'bookmarks', label: 'ブックマーク', priority: 7,
      aliases: ['bookmarks', 'bookmark', 'bookmarkcount', 'saves'] },
    { id: 'video_views', label: '動画再生', priority: 8,
      aliases: ['videoviews', 'videoview', 'videoplaybackcount'] },
    { id: 'url_clicks', label: 'リンククリック', priority: 9,
      aliases: ['urlclicks', 'linkclicks', 'linkclickcount', 'clicks'] }
  ];

  // 系列名として採用しないキー（id 類・メタ情報）
  var KEY_DENYLIST = {
    id: 1, userid: 1, accountid: 1, tweetid: 1, postid: 1, restid: 1,
    index: 1, idx: 1, rank: 1, position: 1, version: 1, status: 1,
    code: 1, year: 1, month: 1, dayofweek: 1, hour: 1, timezone: 1
  };

  // 日付キー候補（正規化後のキー名）
  var DATE_KEYS = ['timestamp', 'timestamps', 'date', 'dates', 'iso8601time', 'day',
    'timebucket', 'datetime', 'time', 'dateutc', 'bucket', 'label', 'labels', 'period'];

  var ALIAS_TO_METRIC = {};
  METRICS.forEach(function (m) {
    ALIAS_TO_METRIC[m.id] = m;
    m.aliases.forEach(function (a) { ALIAS_TO_METRIC[a] = m; });
  });

  function normalizeKey(key) {
    return String(key).toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function isPlainObject(v) {
    return v !== null && typeof v === 'object' && !Array.isArray(v);
  }

  // "12345" / "12,345" / 数値 を安全に数値化。駄目なら null
  function toNumber(v) {
    if (typeof v === 'number') {
      return isFinite(v) ? v : null;
    }
    if (typeof v === 'string') {
      var s = v.trim().replace(/,/g, '');
      if (s === '' || !/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(s)) return null;
      var n = Number(s);
      return isFinite(n) ? n : null;
    }
    return null;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  // 日付らしき値を { date: 'YYYY-MM-DD', timestamp: ms } に正規化（UTC 基準）
  function normalizeDate(v) {
    if (v === null || v === undefined) return null;
    // { iso8601_time: "..." } 等のネスト
    if (isPlainObject(v)) {
      var keys = Object.keys(v);
      for (var i = 0; i < keys.length; i++) {
        if (DATE_KEYS.indexOf(normalizeKey(keys[i])) !== -1) {
          var r = normalizeDate(v[keys[i]]);
          if (r) return r;
        }
      }
      return null;
    }
    var ms = null;
    if (typeof v === 'number' && isFinite(v)) {
      // epoch 秒 / ミリ秒の推定
      ms = Math.abs(v) >= 1e12 ? v : (Math.abs(v) >= 1e9 ? v * 1000 : null);
    } else if (typeof v === 'string') {
      var s = v.trim();
      if (s === '') return null;
      if (/^-?\d+(\.\d+)?$/.test(s)) {
        var n = Number(s);
        ms = Math.abs(n) >= 1e12 ? n : (Math.abs(n) >= 1e9 ? n * 1000 : null);
      } else {
        var parsed = Date.parse(s);
        if (!isNaN(parsed)) ms = parsed;
      }
    }
    if (ms === null) return null;
    var d = new Date(ms);
    if (isNaN(d.getTime())) return null;
    // 2000-01-01 〜 2100-01-01 の範囲外は日付とみなさない
    if (ms < 946684800000 || ms > 4102444800000) return null;
    var date = d.getUTCFullYear() + '-' + pad2(d.getUTCMonth() + 1) + '-' + pad2(d.getUTCDate());
    return { date: date, timestamp: ms };
  }

  // オブジェクトから日付フィールドを探す
  function findDateField(obj) {
    if (!isPlainObject(obj)) return null;
    var keys = Object.keys(obj);
    // 優先順: 正規化キーが日付候補に完全一致
    for (var i = 0; i < keys.length; i++) {
      if (DATE_KEYS.indexOf(normalizeKey(keys[i])) !== -1) {
        var r = normalizeDate(obj[keys[i]]);
        if (r) return r;
      }
    }
    return null;
  }

  function metricForKey(key) {
    var nk = normalizeKey(key);
    if (ALIAS_TO_METRIC[nk]) return ALIAS_TO_METRIC[nk];
    return null;
  }

  function unknownMetric(key) {
    var nk = normalizeKey(key);
    if (!nk || KEY_DENYLIST[nk]) return null;
    return { id: nk, label: key, priority: 100, aliases: [nk] };
  }

  // points 配列を日付で統合（後勝ち）・昇順ソート
  function dedupeSortPoints(points) {
    var byDate = {};
    points.forEach(function (p) {
      if (!p || !p.date || typeof p.value !== 'number' || !isFinite(p.value)) return;
      byDate[p.date] = { date: p.date, timestamp: p.timestamp, value: p.value };
    });
    return Object.keys(byDate).sort().map(function (d) { return byDate[d]; });
  }

  function seriesMapToList(map) {
    var list = [];
    Object.keys(map).forEach(function (id) {
      var s = map[id];
      var points = dedupeSortPoints(s.points);
      if (points.length < MIN_POINTS) return;
      list.push({ id: s.id, label: s.label, priority: s.priority, points: points });
    });
    list.sort(function (a, b) {
      if (a.priority !== b.priority) return a.priority - b.priority;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    });
    return list;
  }

  function addPoint(map, metric, dateInfo, value) {
    if (!metric || !dateInfo || value === null) return;
    if (!map[metric.id]) {
      map[metric.id] = { id: metric.id, label: metric.label, priority: metric.priority, points: [] };
    }
    map[metric.id].points.push({ date: dateInfo.date, timestamp: dateInfo.timestamp, value: value });
  }

  // --- パターン検出 ---

  // パターン1: フラット配列 [{ date, impressions: 10000, follows: 5 }, ...]
  function tryFlatArray(arr, map) {
    if (!Array.isArray(arr) || arr.length < MIN_POINTS) return false;
    var withDate = 0;
    var i, dateInfo;
    for (i = 0; i < arr.length; i++) {
      if (isPlainObject(arr[i]) && findDateField(arr[i])) withDate++;
    }
    if (withDate < Math.max(MIN_POINTS, Math.floor(arr.length / 2))) return false;

    var used = false;
    for (i = 0; i < arr.length; i++) {
      var rec = arr[i];
      if (!isPlainObject(rec)) continue;
      dateInfo = findDateField(rec);
      if (!dateInfo) continue;
      var keys = Object.keys(rec);
      for (var k = 0; k < keys.length; k++) {
        var key = keys[k];
        if (DATE_KEYS.indexOf(normalizeKey(key)) !== -1) continue;
        var nk = normalizeKey(key);
        if (DATE_KEYS.indexOf(nk) !== -1) continue;
        var v = toNumber(rec[key]);
        if (v === null) continue;
        var metric = metricForKey(key) || unknownMetric(key);
        if (!metric) continue;
        addPoint(map, metric, dateInfo, v);
        used = true;
      }
    }
    return used;
  }

  // パターン2: ネスト metric_values 型
  // [{ timestamp: { iso8601_time }, metric_values: [{ metric_type, metric_value }] }, ...]
  function extractMetricValuesRecord(rec, map) {
    if (!isPlainObject(rec) || !Array.isArray(rec.metric_values)) return false;
    var dateInfo = findDateField(rec);
    if (!dateInfo) return false;
    var used = false;
    rec.metric_values.forEach(function (mv) {
      if (!isPlainObject(mv)) return;
      var typeKey = mv.metric_type !== undefined ? mv.metric_type
        : (mv.metricType !== undefined ? mv.metricType
        : (mv.name !== undefined ? mv.name : mv.type));
      var val = mv.metric_value !== undefined ? mv.metric_value
        : (mv.metricValue !== undefined ? mv.metricValue
        : (mv.value !== undefined ? mv.value : mv.count));
      var v = toNumber(val);
      if (v === null || typeKey === undefined || typeKey === null) return;
      var metric = metricForKey(typeKey) || unknownMetric(typeKey);
      if (!metric) return;
      addPoint(map, metric, dateInfo, v);
      used = true;
    });
    return used;
  }

  function tryMetricValuesArray(arr, map) {
    if (!Array.isArray(arr) || arr.length < MIN_POINTS) return false;
    var hits = 0;
    arr.forEach(function (rec) {
      if (extractMetricValuesRecord(rec, map)) hits++;
    });
    return hits >= MIN_POINTS;
  }

  // パターン3a: 系列別配列 [{ metric_type/name/label, points/values/data/series: [{date, value}] }]
  var POINTS_KEYS = ['points', 'values', 'data', 'series'];
  var NAME_KEYS = ['metrictype', 'metric', 'name', 'label', 'id', 'key', 'type'];

  function trySeriesArray(arr, map) {
    if (!Array.isArray(arr) || arr.length === 0) return false;
    var used = false;
    arr.forEach(function (item) {
      if (!isPlainObject(item)) return;
      var nameKey = null;
      var keys = Object.keys(item);
      for (var i = 0; i < keys.length; i++) {
        if (NAME_KEYS.indexOf(normalizeKey(keys[i])) !== -1 && typeof item[keys[i]] === 'string') {
          nameKey = keys[i];
          break;
        }
      }
      if (!nameKey) return;
      var pointsArr = null;
      for (var j = 0; j < keys.length; j++) {
        if (POINTS_KEYS.indexOf(normalizeKey(keys[j])) !== -1 && Array.isArray(item[keys[j]])) {
          pointsArr = item[keys[j]];
          break;
        }
      }
      if (!pointsArr || pointsArr.length < MIN_POINTS) return;
      var metric = metricForKey(item[nameKey]) || unknownMetric(item[nameKey]);
      if (!metric) return;
      var added = 0;
      pointsArr.forEach(function (pt) {
        if (!isPlainObject(pt)) return;
        var dateInfo = findDateField(pt);
        if (!dateInfo) return;
        var v = null;
        var ptKeys = Object.keys(pt);
        // value/count 系を優先
        for (var m = 0; m < ptKeys.length; m++) {
          var nk = normalizeKey(ptKeys[m]);
          if (nk === 'value' || nk === 'count' || nk === 'metricvalue' || nk === 'val') {
            v = toNumber(pt[ptKeys[m]]);
            if (v !== null) break;
          }
        }
        if (v === null) {
          for (var n = 0; n < ptKeys.length; n++) {
            if (DATE_KEYS.indexOf(normalizeKey(ptKeys[n])) !== -1) continue;
            v = toNumber(pt[ptKeys[n]]);
            if (v !== null) break;
          }
        }
        if (v === null) return;
        addPoint(map, metric, dateInfo, v);
        added++;
      });
      if (added >= MIN_POINTS) used = true;
    });
    return used;
  }

  // パターン3b: 並列配列 { dates/timestamps/labels: [...], impressions: [...], follows: [...] }
  function tryParallelArrays(obj, map) {
    if (!isPlainObject(obj)) return false;
    var keys = Object.keys(obj);
    var dateKey = null;
    for (var i = 0; i < keys.length; i++) {
      if (DATE_KEYS.indexOf(normalizeKey(keys[i])) !== -1 && Array.isArray(obj[keys[i]]) && obj[keys[i]].length >= MIN_POINTS) {
        dateKey = keys[i];
        break;
      }
    }
    if (!dateKey) return false;
    var dates = obj[dateKey];
    var used = false;
    keys.forEach(function (key) {
      if (key === dateKey) return;
      var arr = obj[key];
      if (!Array.isArray(arr) || arr.length !== dates.length || arr.length < MIN_POINTS) return;
      var metric = metricForKey(key) || unknownMetric(key);
      if (!metric) return;
      var added = 0;
      for (var i = 0; i < arr.length; i++) {
        var dateInfo = normalizeDate(dates[i]);
        var v = toNumber(arr[i]);
        if (!dateInfo || v === null) continue;
        addPoint(map, metric, dateInfo, v);
        added++;
      }
      if (added >= MIN_POINTS) used = true;
    });
    return used;
  }

  /**
   * JSON ペイロードを再帰探索し、日次系列を汎用抽出する。
   * @param {*} payload パース済み JSON
   * @param {string} [sourceHint] 由来ヒント（pathname 等。現状は診断用に予約）
   * @returns {Array<{id:string,label:string,priority:number,points:Array<{date:string,timestamp:number,value:number}>}>}
   */
  function extractSeriesFromPayload(payload, sourceHint) {
    var map = {};
    var visited = typeof WeakSet !== 'undefined' ? new WeakSet() : null;

    function walk(node, depth) {
      if (depth > MAX_DEPTH || node === null || typeof node !== 'object') return;
      if (visited) {
        if (visited.has(node)) return;
        visited.add(node);
      }
      if (Array.isArray(node)) {
        // 配列全体としてのパターン判定（どれか1つでも成立したら子への深掘りは継続しない）
        var matched = tryMetricValuesArray(node, map) |
          trySeriesArray(node, map) |
          tryFlatArray(node, map);
        if (!matched) {
          for (var i = 0; i < node.length; i++) walk(node[i], depth + 1);
        }
      } else {
        // 単体レコードの metric_values 型
        extractMetricValuesRecord(node, map);
        // 並列配列型
        if (!tryParallelArrays(node, map)) {
          var keys = Object.keys(node);
          for (var i = 0; i < keys.length; i++) walk(node[keys[i]], depth + 1);
        }
      }
    }

    walk(payload, 0);
    return seriesMapToList(map);
  }

  /**
   * 系列リストを id 単位でマージし、優先度ソートして返す。
   */
  function mergeSeriesList(existingList, incomingList) {
    var map = {};
    function absorb(list) {
      (list || []).forEach(function (s) {
        if (!s || !s.id) return;
        if (!map[s.id]) {
          map[s.id] = { id: s.id, label: s.label, priority: s.priority, points: [] };
        }
        var cur = map[s.id];
        if (s.priority < cur.priority) { cur.priority = s.priority; cur.label = s.label; }
        cur.points = cur.points.concat(s.points || []);
      });
    }
    absorb(existingList);
    absorb(incomingList);
    return seriesMapToList(map);
  }

  /**
   * パーセンタイル（0〜100、線形補間）。
   */
  function percentile(values, p) {
    if (!values || values.length === 0) return 0;
    var sorted = values.slice().sort(function (a, b) { return a - b; });
    if (sorted.length === 1) return sorted[0];
    var rank = (Math.min(100, Math.max(0, p)) / 100) * (sorted.length - 1);
    var lo = Math.floor(rank);
    var hi = Math.ceil(rank);
    if (lo === hi) return sorted[lo];
    var frac = rank - lo;
    return sorted[lo] + (sorted[hi] - sorted[lo]) * frac;
  }

  /**
   * 統計: { count, min, max, median, p95, p99, sum }
   */
  function computeStats(points) {
    var values = (points || []).map(function (p) { return p.value; })
      .filter(function (v) { return typeof v === 'number' && isFinite(v); });
    if (values.length === 0) {
      return { count: 0, min: 0, max: 0, median: 0, p95: 0, p99: 0, sum: 0 };
    }
    var sum = 0;
    var min = Infinity;
    var max = -Infinity;
    values.forEach(function (v) {
      sum += v;
      if (v < min) min = v;
      if (v > max) max = v;
    });
    return {
      count: values.length,
      min: min,
      max: max,
      median: percentile(values, 50),
      p95: percentile(values, 95),
      p99: percentile(values, 99),
      sum: sum
    };
  }

  function logTransform(v) {
    return v >= 0 ? Math.log10(v + 1) : -Math.log10(Math.abs(v) + 1);
  }

  /**
   * 系列変換: mode = 'log' | 'clip' | 'linear'
   * @returns {{mode:string, transformedPoints:Array, yMin:number, yMax:number, cap?:number, clippedCount?:number, percentile?:number}}
   */
  function transformSeries(points, mode, options) {
    options = options || {};
    var pts = points || [];
    var values = pts.map(function (p) { return p.value; });

    if (mode === 'log') {
      var tps = pts.map(function (p) {
        return {
          date: p.date, timestamp: p.timestamp, value: p.value,
          rawValue: p.value, displayValue: logTransform(p.value), clipped: false
        };
      });
      var ys = tps.map(function (p) { return p.displayValue; });
      var yMin = ys.length ? Math.min.apply(null, ys) : 0;
      var yMax = ys.length ? Math.max.apply(null, ys) : 0;
      if (yMax <= yMin) yMax = yMin + 1;
      return { mode: 'log', transformedPoints: tps, yMin: Math.min(0, yMin), yMax: yMax };
    }

    if (mode === 'clip') {
      var p = options.percentile === undefined ? 99 : options.percentile;
      var cap = percentile(values, p);
      var max = values.length ? Math.max.apply(null, values) : 0;
      if (!(cap > 0)) cap = max;
      var clippedCount = 0;
      var cps = pts.map(function (pt) {
        var clipped = pt.value > cap;
        if (clipped) clippedCount++;
        return {
          date: pt.date, timestamp: pt.timestamp, value: pt.value,
          rawValue: pt.value,
          displayValue: clipped ? cap : pt.value,
          clipped: clipped
        };
      });
      var minV = values.length ? Math.min.apply(null, values) : 0;
      return {
        mode: 'clip', cap: cap, clippedCount: clippedCount, percentile: p,
        transformedPoints: cps, yMin: Math.min(0, minV), yMax: cap > 0 ? cap : 1
      };
    }

    // linear
    var lps = pts.map(function (pt) {
      return {
        date: pt.date, timestamp: pt.timestamp, value: pt.value,
        rawValue: pt.value, displayValue: pt.value, clipped: false
      };
    });
    var lMin = values.length ? Math.min.apply(null, values) : 0;
    var lMax = values.length ? Math.max.apply(null, values) : 0;
    if (lMax <= lMin) lMax = lMin + 1;
    return { mode: 'linear', transformedPoints: lps, yMin: Math.min(0, lMin), yMax: lMax };
  }

  /**
   * 読みやすい実数表記: 0, 500, 1k, 10k, 12.3k, 100k, 1M, 20M 等
   */
  function formatCompactNumber(n) {
    if (n === null || n === undefined || !isFinite(n)) return '-';
    var neg = n < 0;
    var abs = Math.abs(n);
    var out;
    if (abs >= 1e6) {
      out = trimNumber(abs / 1e6) + 'M';
    } else if (abs >= 1e3) {
      out = trimNumber(abs / 1e3) + 'k';
    } else {
      out = trimNumber(abs);
    }
    return (neg ? '-' : '') + out;
  }

  function trimNumber(v) {
    if (v >= 100) return String(Math.round(v));
    var r = Math.round(v * 10) / 10;
    return String(r).replace(/\.0$/, '');
  }

  function niceStep(range, targetCount) {
    var raw = range / Math.max(1, targetCount);
    if (!(raw > 0) || !isFinite(raw)) return 1;
    var mag = Math.pow(10, Math.floor(Math.log10(raw)));
    var norm = raw / mag;
    var step;
    if (norm >= 5) step = 10;
    else if (norm >= 2) step = 5;
    else if (norm >= 1) step = 2;
    else step = 1;
    return step * mag;
  }

  /**
   * Y 軸目盛: [{ value: 実数, label: '10k' 等, yValue: 変換後座標 }]
   * 対数モードでもラベルは実数表記。
   */
  function buildYAxisTicks(mode, stats, transformResult) {
    var ticks = [];
    var yMax = transformResult && typeof transformResult.yMax === 'number' ? transformResult.yMax : 0;

    if (mode === 'log') {
      var candidates = [0, 1, 10, 100, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9];
      var maxVal = stats && typeof stats.max === 'number' ? stats.max : 0;
      candidates.forEach(function (v) {
        if (v > maxVal) return;
        var yv = logTransform(v);
        if (yv > yMax + 1e-9) return;
        ticks.push({ value: v, label: formatCompactNumber(v), yValue: yv });
      });
      if (ticks.length === 0) ticks.push({ value: 0, label: '0', yValue: 0 });
      return ticks;
    }

    // clip / linear: 0 から上限までの実数等間隔目盛
    var top = transformResult && typeof transformResult.yMax === 'number'
      ? transformResult.yMax
      : (stats ? stats.max : 0);
    if (!(top > 0)) top = 1;
    var step = niceStep(top, 4);
    for (var v2 = 0; v2 <= top + step * 1e-9; v2 += step) {
      ticks.push({ value: v2, label: formatCompactNumber(v2), yValue: v2 });
    }
    return ticks;
  }

  return {
    METRICS: METRICS,
    extractSeriesFromPayload: extractSeriesFromPayload,
    mergeSeriesList: mergeSeriesList,
    percentile: percentile,
    computeStats: computeStats,
    transformSeries: transformSeries,
    formatCompactNumber: formatCompactNumber,
    buildYAxisTicks: buildYAxisTicks
  };
});
