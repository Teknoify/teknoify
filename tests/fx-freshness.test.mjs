import test from 'node:test';
import assert from 'node:assert/strict';
import { checkRates, isBusinessDay, oldestAcceptable } from './monitoring/fx-freshness.mjs';

const day = (s) => new Date(`${s}T12:00:00Z`);
const newest = (date, usdTry = 50) => ({ rates: [{ date: '2023-09-04', usdTry: 26.7 }, { date, usdTry }] });

test('weekends and Turkish public holidays are not business days', () => {
    for (const d of ['2026-12-05', '2026-12-06', '2026-10-29', '2027-01-01', '2027-03-09', '2027-05-17']) assert.equal(isBusinessDay(day(d)), false, d);
    assert.equal(isBusinessDay(day('2026-12-07')), true);
});

test('data from the last run stays fresh until the next month\'s retries are over', () => {
    // real file: newest rate 2026-12-07
    for (const today of ['2026-12-08', '2026-12-22', '2026-12-31', '2027-01-01', '2027-01-07']) assert.deepEqual(checkRates(newest('2026-12-07'), day(today)), [], today);
});

test('a month without an update is reported on the 8th', () => {
    assert.match(checkRates(newest('2026-12-07'), day('2027-01-08'))[0], /stale/);
    assert.match(checkRates(newest('2026-11-06'), day('2026-12-08'))[0], /stale/);
});

test('a long holiday in the first week of a month is tolerated', () => {
    // Kurban Bayramı 2028: 4-8 May, after the 1 May holiday; the last rate before the 7th is 3 May.
    assert.deepEqual(checkRates(newest('2028-05-03'), day('2028-05-08')), []);
    assert.equal(oldestAcceptable(day('2028-05-08')), '2028-04-28');
});

test('years without a holiday table get extra slack instead of a false alarm', () => {
    assert.equal(oldestAcceptable(day('2031-04-08')), '2031-03-28');
});

test('empty, future or nonsensical data is reported', () => {
    assert.match(checkRates({}, day('2026-12-10'))[0], /no dated rates/);
    assert.match(checkRates(newest('2027-06-01'), day('2026-12-10'))[0], /future/);
    assert.match(checkRates(newest('2026-12-07', 0), day('2026-12-10'))[0], /positive/);
});
