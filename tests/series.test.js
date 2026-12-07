/*
 * X Analytics Readable Graph - series.js ユニットテスト
 * 実行: node --test tests/series.test.js
 * 依存ゼロ（node:test / node:assert/strict のみ）
 */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const S = require('../extension/src/series.js');

// --- 合成データ: 364日が 8,000〜12,000 前後 + 1日だけ 20,000,000 ---
const OUTLIER_VALUE = 20000000;
const OUTLIER_INDEX = 200;

function makeBuzzPoints() {
  const points = [];
  const start = Date.UTC(2025, 0, 1);
  for (let i = 0; i < 365; i++) {
    const d = new Date(start + i * 86400000);
    const date = d.toISOString().slice(0, 10);
    const value = i === OUTLIER_INDEX ? OUTLIER_VALUE : 8000 + ((i * 37) % 4001);
    points.push({ date, timestamp: d.getTime(), value });
  }
  return points;
}

function approx(a, b, eps) {
  assert.ok(Math.abs(a - b) <= eps, `${a} ≈ ${b} (±${eps})`);
}

// --- percentile ---

test('percentile: 基本動作と線形補間', () => {
  assert.equal(S.percentile([1, 2, 3, 4, 5], 50), 3);
  assert.equal(S.percentile([1, 2, 3, 4, 5], 0), 1);
  assert.equal(S.percentile([1, 2, 3, 4, 5], 100), 5);
  approx(S.percentile([0, 10], 25), 2.5, 1e-9);
  assert.equal(S.percentile([], 99), 0);
});

// --- computeStats ---

test('computeStats: バズ日があっても中央値・P99が潰れない', () => {
  const points = makeBuzzPoints();
  const stats = S.computeStats(points);
  assert.equal(stats.count, 365);
  assert.equal(stats.max, OUTLIER_VALUE);
  assert.ok(stats.median >= 8000 && stats.median <= 12000,
    `median ${stats.median} は 8,000〜12,000 の範囲`);
  // P99 は 365点中2番目〜4番目の通常値付近に留まり、2,000万に引っ張られない
  assert.ok(stats.p99 >= 8000 && stats.p99 < 100000,
    `p99 ${stats.p99} が外れ値に潰されていない`);
  assert.ok(stats.sum > OUTLIER_VALUE);
});

// --- transformSeries: log ---

test('transformSeries log: log10(value+1) 精度と相対高さ', () => {
  const points = makeBuzzPoints();
  const r = S.transformSeries(points, 'log');
  assert.equal(r.mode, 'log');
  assert.equal(r.transformedPoints.length, 365);

  const outlier = r.transformedPoints[OUTLIER_INDEX];
  approx(outlier.displayValue, Math.log10(OUTLIER_VALUE + 1), 1e-9);

  const normal = r.transformedPoints[0];
  approx(normal.displayValue, Math.log10(normal.value + 1), 1e-9);

  // 10k 級と 20M の相対高さ: 線形では 0.05% に潰れるが対数では半分程度の高さが残る
  const ratio = normal.displayValue / outlier.displayValue;
  assert.ok(ratio > 0.5, `対数変換後の相対高さ ${ratio} > 0.5 で読める`);

  // 負値の対称変換
  const neg = S.transformSeries([{ date: '2026-01-01', timestamp: 0, value: -99 }], 'log');
  approx(neg.transformedPoints[0].displayValue, -Math.log10(100), 1e-9);
});

// --- transformSeries: clip ---

test('transformSeries clip P99: 超過点のみ clipped になる', () => {
  const points = makeBuzzPoints();
  const r = S.transformSeries(points, 'clip', { percentile: 99 });
  assert.equal(r.mode, 'clip');
  assert.equal(r.percentile, 99);
  assert.ok(r.cap > 0 && r.cap < 100000, `cap ${r.cap} は通常値レンジ`);
  assert.ok(r.clippedCount >= 1, 'バズ日は必ずクリップされる');

  let clippedSeen = 0;
  for (const p of r.transformedPoints) {
    if (p.rawValue > r.cap) {
      assert.equal(p.clipped, true, `${p.date} value=${p.rawValue} > cap=${r.cap}`);
      assert.equal(p.displayValue, r.cap);
      clippedSeen++;
    } else {
      assert.equal(p.clipped, false);
      assert.equal(p.displayValue, p.rawValue);
    }
    assert.equal(p.rawValue, p.value);
  }
  assert.equal(r.clippedCount, clippedSeen);
  assert.equal(r.transformedPoints[OUTLIER_INDEX].clipped, true);
});

test('transformSeries clip P95: P99より多くクリップされる', () => {
  const points = makeBuzzPoints();
  const r99 = S.transformSeries(points, 'clip', { percentile: 99 });
  const r95 = S.transformSeries(points, 'clip', { percentile: 95 });
  assert.ok(r95.clippedCount > r99.clippedCount,
    `P95 (${r95.clippedCount}日) > P99 (${r99.clippedCount}日)`);
  assert.ok(r95.cap <= r99.cap);
  assert.equal(r95.transformedPoints[OUTLIER_INDEX].clipped, true);
});

test('transformSeries clip: 既定は P99', () => {
  const points = makeBuzzPoints();
  const rDefault = S.transformSeries(points, 'clip');
  const r99 = S.transformSeries(points, 'clip', { percentile: 99 });
  assert.equal(rDefault.percentile, 99);
  assert.equal(rDefault.cap, r99.cap);
});

// --- transformSeries: linear ---

test('transformSeries linear: 生の値そのまま', () => {
  const points = makeBuzzPoints();
  const r = S.transformSeries(points, 'linear');
  assert.equal(r.mode, 'linear');
  for (const p of r.transformedPoints) {
    assert.equal(p.displayValue, p.value);
    assert.equal(p.clipped, false);
  }
  assert.equal(r.yMax, OUTLIER_VALUE);
});

// --- formatCompactNumber ---

test('formatCompactNumber: 実数の読みやすい表記', () => {
  assert.equal(S.formatCompactNumber(0), '0');
  assert.equal(S.formatCompactNumber(500), '500');
  assert.equal(S.formatCompactNumber(1000), '1k');
  assert.equal(S.formatCompactNumber(10000), '10k');
  assert.equal(S.formatCompactNumber(12345), '12.3k');
  assert.equal(S.formatCompactNumber(100000), '100k');
  assert.equal(S.formatCompactNumber(1000000), '1M');
  assert.equal(S.formatCompactNumber(20000000), '20M');
});

// --- buildYAxisTicks ---

test('buildYAxisTicks: 対数モードで実数ラベル（1k/10k/100k/1M 等）を返す', () => {
  const points = makeBuzzPoints();
  const stats = S.computeStats(points);
  const tr = S.transformSeries(points, 'log');
  const ticks = S.buildYAxisTicks('log', stats, tr);
  const labels = ticks.map(t => t.label);
  for (const expected of ['1k', '10k', '100k', '1M', '10M']) {
    assert.ok(labels.includes(expected), `ラベル ${expected} を含む (実際: ${labels.join(',')})`);
  }
  // yValue は変換後座標 log10(value+1)
  for (const t of ticks) {
    approx(t.yValue, Math.log10(t.value + 1), 1e-9);
  }
  // 単調増加
  for (let i = 1; i < ticks.length; i++) {
    assert.ok(ticks[i].yValue > ticks[i - 1].yValue);
  }
});

test('buildYAxisTicks: クリップモードは上限までの実数目盛', () => {
  const points = makeBuzzPoints();
  const stats = S.computeStats(points);
  const tr = S.transformSeries(points, 'clip', { percentile: 99 });
  const ticks = S.buildYAxisTicks('clip', stats, tr);
  assert.ok(ticks.length >= 3);
  assert.equal(ticks[0].value, 0);
  assert.ok(ticks[ticks.length - 1].value <= tr.cap * 1.001);
});

// --- extractSeriesFromPayload: パターン1（フラット配列型） ---

test('extract: パターン1 フラット配列型から impressions / follows を抽出', () => {
  const payload = {
    data: [
      { date: '2026-01-01', impressions: 10000, follows: 5 },
      { date: '2026-01-02', impressions: '12,345', follows: '7' },
      { date: '2026-01-03', impressions: 11000, follows: 3 },
      { date: '2026-01-04', impressions: 9000, follows: 6 }
    ]
  };
  const list = S.extractSeriesFromPayload(payload, '/i/account_analytics');
  const ids = list.map(s => s.id);
  assert.ok(ids.includes('impressions'), 'impressions を抽出');
  assert.ok(ids.includes('follows'), 'follows を抽出');
  assert.equal(ids[0], 'impressions', 'impressions が最優先');
  const imp = list.find(s => s.id === 'impressions');
  assert.equal(imp.points.length, 4);
  assert.equal(imp.points[1].value, 12345, 'カンマ付き数値文字列を数値化');
  assert.deepEqual(imp.points.map(p => p.date),
    ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']);
});

// --- extractSeriesFromPayload: パターン2（ネスト metric_values 型） ---

test('extract: パターン2 ネスト metric_values 型から抽出', () => {
  const days = ['2026-02-01', '2026-02-02', '2026-02-03', '2026-02-04'];
  const payload = {
    data: {
      analytics: days.map((d, i) => ({
        timestamp: { iso8601_time: d + 'T00:00:00.000Z' },
        metric_values: [
          { metric_type: 'Impressions', metric_value: String(10000 + i * 100) },
          { metric_type: 'Follows', metric_value: 5 + i }
        ]
      }))
    }
  };
  const list = S.extractSeriesFromPayload(payload);
  const ids = list.map(s => s.id);
  assert.deepEqual(ids.slice(0, 2), ['impressions', 'follows']);
  const imp = list.find(s => s.id === 'impressions');
  assert.equal(imp.points.length, 4);
  assert.equal(imp.points[0].date, '2026-02-01');
  assert.equal(imp.points[3].value, 10300);
  const fol = list.find(s => s.id === 'follows');
  assert.equal(fol.points[2].value, 7);
});

// --- extractSeriesFromPayload: パターン3a（系列別配列型） ---

test('extract: パターン3a 系列別配列型から抽出', () => {
  const days = ['2026-03-01', '2026-03-02', '2026-03-03'];
  const payload = {
    series: [
      {
        metric_type: 'Impressions',
        points: days.map((d, i) => ({ date: d, value: 20000 + i }))
      },
      {
        name: 'follows',
        values: days.map((d, i) => ({ timestamp: d, count: i + 1 }))
      }
    ]
  };
  const list = S.extractSeriesFromPayload(payload);
  const ids = list.map(s => s.id);
  assert.ok(ids.includes('impressions'));
  assert.ok(ids.includes('follows'));
  assert.equal(ids[0], 'impressions');
  const fol = list.find(s => s.id === 'follows');
  assert.deepEqual(fol.points.map(p => p.value), [1, 2, 3]);
});

// --- extractSeriesFromPayload: パターン3b（並列配列型） ---

test('extract: パターン3b 並列配列型から抽出', () => {
  const payload = {
    result: {
      dates: ['2026-04-01', '2026-04-02', '2026-04-03', '2026-04-04'],
      impressions: [5000, 6000, 5500, 7000],
      follows: [2, 4, 3, 5]
    }
  };
  const list = S.extractSeriesFromPayload(payload);
  const ids = list.map(s => s.id);
  assert.deepEqual(ids.slice(0, 2), ['impressions', 'follows']);
  const imp = list.find(s => s.id === 'impressions');
  assert.equal(imp.points.length, 4);
  assert.equal(imp.points[3].value, 7000);
});

// --- 抽出の堅牢性 ---

test('extract: 3点未満の配列は除外・重複日は統合・昇順ソート', () => {
  const payload = {
    short: [
      { date: '2026-01-01', impressions: 100 },
      { date: '2026-01-02', impressions: 200 }
    ],
    unsorted: [
      { date: '2026-05-03', impressions: 300 },
      { date: '2026-05-01', impressions: 100 },
      { date: '2026-05-02', impressions: 200 },
      { date: '2026-05-02', impressions: 250 }
    ]
  };
  const list = S.extractSeriesFromPayload(payload);
  assert.equal(list.length, 1, '3点未満は除外され1系列のみ');
  const imp = list[0];
  assert.deepEqual(imp.points.map(p => p.date), ['2026-05-01', '2026-05-02', '2026-05-03']);
  assert.equal(imp.points[1].value, 250, '重複日は後勝ちで統合');
});

test('extract: 循環参照・深すぎる JSON でも例外を投げない', () => {
  const cyc = { date: '2026-01-01', impressions: 1 };
  cyc.self = cyc;
  assert.doesNotThrow(() => S.extractSeriesFromPayload(cyc));
  let deep = { date: '2026-01-01', impressions: 1 };
  for (let i = 0; i < 100; i++) deep = { nest: deep };
  assert.doesNotThrow(() => S.extractSeriesFromPayload(deep));
});

// --- mergeSeriesList ---

test('mergeSeriesList: id 単位でマージ・優先度ソート・重複日統合', () => {
  const a = [{
    id: 'follows', label: 'フォロー推移', priority: 1,
    points: [
      { date: '2026-01-01', timestamp: 1, value: 5 },
      { date: '2026-01-02', timestamp: 2, value: 7 }
    ]
  }];
  const b = [
    {
      id: 'impressions', label: 'インプレッション', priority: 0,
      points: [
        { date: '2026-01-01', timestamp: 1, value: 100 },
        { date: '2026-01-02', timestamp: 2, value: 200 },
        { date: '2026-01-03', timestamp: 3, value: 300 }
      ]
    },
    {
      id: 'follows', label: 'フォロー推移', priority: 1,
      points: [
        { date: '2026-01-02', timestamp: 2, value: 9 },
        { date: '2026-01-03', timestamp: 3, value: 11 }
      ]
    }
  ];
  const merged = S.mergeSeriesList(a, b);
  assert.equal(merged.length, 2);
  assert.equal(merged[0].id, 'impressions', '優先度ソートで impressions が先頭');
  const fol = merged.find(s => s.id === 'follows');
  assert.deepEqual(fol.points.map(p => p.value), [5, 9, 11], '重複日は incoming 勝ちで統合');
});
