// Is data/currency/usd_try_rates.json as fresh as its schedule promises?
//
// .github/workflows/update-usd-try-rates.yml runs on days 1-7 of each month, so the file is refreshed until the 7th and
// then stands still for up to a month. That is by design, and a plain "older than N days" limit would either cry wolf
// or notice a broken job weeks late. Instead: once the month's retries are over (from the 8th), the newest rate must
// reach the last business day before the 7th; until then, the same date in the previous month.
//
// TCMB publishes no rate at weekends and on public holidays. Religious holidays follow the lunar calendar and are listed
// per year (Diyanet; the eve is included). Two business days of slack cover late publication and bridge-day leave; for a
// year missing from the table five more calendar days are allowed, so the check gets looser, never falsely red.
const FIXED = new Set(['01-01', '04-23', '05-01', '05-19', '07-15', '08-30', '10-28', '10-29']);
const RELIGIOUS = {
    2026: [['03-19', '03-22'], ['05-26', '05-30']],
    2027: [['03-08', '03-11'], ['05-15', '05-19']],
    2028: [['02-25', '02-28'], ['05-04', '05-08']],
    2029: [['02-13', '02-16'], ['04-23', '04-27']],
    2030: [['02-03', '02-06'], ['04-12', '04-16']]
};
const LAST_RUN_DAY = 7;
const SLACK_BUSINESS_DAYS = 2;
const SLACK_UNKNOWN_YEAR = 5;

const iso = (d) => d.toISOString().slice(0, 10);
const addDays = (d, n) => new Date(d.getTime() + n * 86400000);

export function isBusinessDay(date) {
    const day = date.getUTCDay();
    const monthDay = iso(date).slice(5);
    if (day === 0 || day === 6 || FIXED.has(monthDay)) return false;
    return !(RELIGIOUS[date.getUTCFullYear()] || []).some(([from, to]) => monthDay >= from && monthDay <= to);
}

/** The oldest acceptable date (YYYY-MM-DD) of the newest rate, on the day `today`. */
export function oldestAcceptable(today) {
    const monthOffset = today.getUTCDate() > LAST_RUN_DAY ? 0 : -1;
    let d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + monthOffset, LAST_RUN_DAY));
    for (let left = 1 + SLACK_BUSINESS_DAYS; left > 0;) {
        d = addDays(d, -1);
        if (isBusinessDay(d)) left--;
    }
    if (!RELIGIOUS[d.getUTCFullYear()]) d = addDays(d, -SLACK_UNKNOWN_YEAR);
    return iso(d);
}

/** Returns a list of problems (empty when the data is fresh and plausible). */
export function checkRates(data, today = new Date()) {
    const rates = Array.isArray(data?.rates) ? data.rates : [];
    const newest = rates.map((r) => r?.date).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort().at(-1);
    if (!newest) return ['the USD/TRY file contains no dated rates'];
    const problems = [];
    if (newest > iso(addDays(today, 1))) problems.push(`the newest USD/TRY rate is dated in the future (${newest})`);
    const limit = oldestAcceptable(today);
    if (newest < limit) problems.push(`USD/TRY data is stale: newest rate ${newest}, expected ${limit} or later. Check the "Update USD/TRY rates" workflow.`);
    const value = rates.find((r) => r?.date === newest).usdTry;
    if (!(Number.isFinite(value) && value > 0)) problems.push(`the newest USD/TRY rate is not a positive number (${newest})`);
    return problems;
}
