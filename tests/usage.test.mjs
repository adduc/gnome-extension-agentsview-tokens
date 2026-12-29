import assert from 'node:assert/strict';
import test from 'node:test';

import {
    dateKey,
    dayTotal,
    formatCompact,
    formatCount,
    formatCost,
    lastNDates,
    modelTotal,
    normalizeDaily,
    parseDailyReport,
    rankModels,
    shortDateLabel,
} from '../usage.js';

test('dateKey uses local calendar date', () => {
    assert.equal(dateKey(new Date(2026, 11, 28, 23, 59)), '2026-12-28');
});

test('lastNDates returns 7 dates oldest first ending today', () => {
    const dates = lastNDates(7, new Date(2026, 11, 28, 12, 0));
    assert.equal(dates.length, 7);
    assert.deepEqual(dates.map(dateKey), [
        '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25',
        '2026-12-26', '2026-12-27', '2026-12-28',
    ]);
});

test('dayTotal includes cache by default and excludes it on request', () => {
    const day = {inputTokens: 10, outputTokens: 20, cacheCreationTokens: 30, cacheReadTokens: 40};
    assert.equal(dayTotal(day, true), 100);
    assert.equal(dayTotal(day, false), 30);
});

test('modelTotal follows the include-cache rule', () => {
    const mb = {inputTokens: 1, outputTokens: 2, cacheCreationTokens: 3, cacheReadTokens: 4};
    assert.equal(modelTotal(mb, true), 10);
    assert.equal(modelTotal(mb, false), 3);
});

test('normalizeDaily carries per-model totals and drops zero models', () => {
    const dates = lastNDates(2, new Date(2026, 11, 28));
    const days = normalizeDaily([{
        date: '2026-12-28', inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0,
        modelBreakdowns: [
            {modelName: 'claude-opus-5-6', inputTokens: 10, outputTokens: 20, cacheCreationTokens: 30, cacheReadTokens: 40},
            {modelName: 'muse-glimmmer-1.5', inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0},
            {modelName: 'cache-only', inputTokens: 0, outputTokens: 0, cacheCreationTokens: 5, cacheReadTokens: 6},
        ],
    }], dates);
    assert.deepEqual(days[1].models, [
        {name: 'claude-opus-5-6', value: 100},
        {name: 'cache-only', value: 11},
    ]);
    const noCache = normalizeDaily([{
        date: '2026-12-28', inputTokens: 0, outputTokens: 0, cacheCreationTokens: 0, cacheReadTokens: 0,
        modelBreakdowns: [
            {modelName: 'cache-only', inputTokens: 0, outputTokens: 0, cacheCreationTokens: 5, cacheReadTokens: 6},
        ],
    }], dates, false);
    assert.deepEqual(noCache[1].models, []);
});

test('rankModels orders by 7-day total and assigns stable distinct colors', () => {
    const days = [
        {models: [{name: 'b', value: 5}, {name: 'a', value: 10}]},
        {models: [{name: 'b', value: 20}, {name: 'c', value: 1}]},
    ];
    const ranked = rankModels(days);
    assert.deepEqual(ranked.map(m => [m.name, m.total]), [['b', 25], ['a', 10], ['c', 1]]);
    assert.equal(new Set(ranked.map(m => m.color)).size, 3);
    assert.deepEqual(rankModels([]), []);
});

test('normalizeDaily fills missing days with zeros and reads cost', () => {
    const dates = lastNDates(3, new Date(2026, 11, 28));
    const days = normalizeDaily([
        {date: '2026-12-28', inputTokens: 5, outputTokens: 6, cacheCreationTokens: 0, cacheReadTokens: 0, totalCost: {microdollars: 13934000}},
    ], dates);
    assert.deepEqual(days.map(d => d.total), [0, 0, 11]);
    assert.equal(days[2].costMicrodollars, 13934000);
    assert.equal(days[0].present, false);
    assert.equal(days[2].present, true);
});

test('parseDailyReport rejects reports without a daily array', () => {
    assert.throws(() => parseDailyReport('{"schema_version": 6}'));
    assert.equal(parseDailyReport('{"daily": []}').daily.length, 0);
});

test('formatCompact scales to K/M', () => {
    assert.equal(formatCompact(0), '0');
    assert.equal(formatCompact(812), '812');
    assert.equal(formatCompact(1240), '1.2K');
    assert.equal(formatCompact(59606001), '59.6M');
    assert.equal(formatCompact(1000000), '1M');
});

test('formatCount and formatCost', () => {
    assert.equal(formatCount(59606001), '59,606,001');
    assert.equal(formatCost(13934000), '$13.93');
    assert.equal(formatCost(0), '$0.00');
});

test('date labels', () => {
    const d = new Date(2026, 11, 28); // Monday
    assert.equal(shortDateLabel(d), 'Mon 28');
});