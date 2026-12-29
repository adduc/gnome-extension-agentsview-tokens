// Pure helpers for AgentsView daily-usage data.
//
// Kept free of GI imports so the logic can be unit-tested with Node
// (see tests/usage.test.mjs) as well as imported by the shell extension.

export const SEGMENTS = [
    {key: 'input', label: 'Input', styleClass: 'av-seg-input'},
    {key: 'output', label: 'Output', styleClass: 'av-seg-output'},
    {key: 'cacheCreation', label: 'Cache write', styleClass: 'av-seg-cache-creation'},
    {key: 'cacheRead', label: 'Cache read', styleClass: 'av-seg-cache-read'},
];

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
    'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Local YYYY-MM-DD key for a Date. */
export function dateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
}

/** The last `n` calendar dates, oldest first, ending today (local time). */
export function lastNDates(n, now = new Date()) {
    const dates = [];
    for (let i = n - 1; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - i);
        dates.push(d);
    }
    return dates;
}

/** Short label like "Mon 22" for a Date. */
export function shortDateLabel(date) {
    return `${WEEKDAYS[date.getDay()]} ${date.getDate()}`;
}

/** Longer label like "Mon 22 Dec" for a Date. */
export function longDateLabel(date) {
    return `${WEEKDAYS[date.getDay()]} ${date.getDate()} ${MONTHS[date.getMonth()]}`;
}

/** Total tokens for one daily row, optionally excluding cache tokens. */
export function dayTotal(day, includeCache = true) {
    const base = (day.inputTokens ?? 0) + (day.outputTokens ?? 0);
    if (!includeCache)
        return base;
    return base + (day.cacheCreationTokens ?? 0) + (day.cacheReadTokens ?? 0);
}

/** Segment values for one daily row, in SEGMENTS order. */
export function daySegments(day, includeCache = true) {
    const values = {
        input: day.inputTokens ?? 0,
        output: day.outputTokens ?? 0,
        cacheCreation: includeCache ? (day.cacheCreationTokens ?? 0) : 0,
        cacheRead: includeCache ? (day.cacheReadTokens ?? 0) : 0,
    };
    return SEGMENTS.map(seg => ({...seg, value: values[seg.key]}));
}

/**
 * Normalise the `daily` array from `agentsview report usage daily --json`
 * into one entry per date in `dates` (oldest first), filling days with no
 * recorded usage with zeros.
 */
export function normalizeDaily(daily, dates, includeCache = true) {
    const byDate = new Map();
    for (const row of Array.isArray(daily) ? daily : []) {
        if (row && typeof row.date === 'string')
            byDate.set(row.date, row);
    }
    return dates.map(date => {
        const row = byDate.get(dateKey(date)) ?? {};
        const entry = {
            date,
            key: dateKey(date),
            inputTokens: row.inputTokens ?? 0,
            outputTokens: row.outputTokens ?? 0,
            cacheCreationTokens: row.cacheCreationTokens ?? 0,
            cacheReadTokens: row.cacheReadTokens ?? 0,
            costMicrodollars: row.totalCost?.microdollars ?? 0,
            present: byDate.has(dateKey(date)),
        };
        entry.total = dayTotal(entry, includeCache);
        return entry;
    });
}

/** Parse the stdout of `agentsview report usage daily --json`. */
export function parseDailyReport(text) {
    const report = JSON.parse(text);
    if (!report || !Array.isArray(report.daily))
        throw new Error('AgentsView report has no "daily" array');
    return report;
}

/** Compact form for the panel and bar labels: 59.6M, 1.2K, 812. */
export function formatCompact(n) {
    if (!Number.isFinite(n) || n < 0)
        return '—';
    if (n >= 1_000_000)
        return `${trimOneDecimal(n / 1_000_000)}M`;
    if (n >= 1_000)
        return `${trimOneDecimal(n / 1_000)}K`;
    return `${Math.round(n)}`;
}

function trimOneDecimal(x) {
    const rounded = Math.round(x * 10) / 10;
    return Number.isInteger(rounded) ? `${rounded}` : `${rounded.toFixed(1)}`;
}

/** Full form with thousands separators: 59,606,001. */
export function formatCount(n) {
    return Math.round(n ?? 0).toLocaleString('en-US');
}

/** Microdollars to a dollar amount: $13.93. */
export function formatCost(microdollars) {
    return `$${((microdollars ?? 0) / 1_000_000).toFixed(2)}`;
}