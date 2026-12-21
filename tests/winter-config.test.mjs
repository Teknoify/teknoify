// node --test tests/ — season end of the winter theme (js/experience/winter/config.js), with mocked dates.
import test from 'node:test';
import assert from 'node:assert/strict';
import { WINTER_CONFIG, istanbulDate, isWinterExpired, isWinterEnabled } from '../js/experience/winter/config.js';

const at = (iso) => new Date(iso);
const cfg = { ...WINTER_CONFIG, enabled: true, activeUntil: '2027-03-01' };

test('the shipped config ends the season on 2027-03-01 (Europe/Istanbul)', () => {
    assert.equal(WINTER_CONFIG.activeUntil, '2027-03-01');
});

test('istanbulDate uses the Istanbul calendar day (UTC+3, no DST)', () => {
    assert.equal(istanbulDate(at('2027-03-01T20:59:59Z')), '2027-03-01'); // 23:59:59 TRT
    assert.equal(istanbulDate(at('2027-03-01T21:00:00Z')), '2027-03-02'); // 00:00 TRT next day
    assert.equal(istanbulDate(at('2026-07-15T21:30:00Z')), '2026-07-16'); // summer: still +3
});

test('on through the last day, off from the next Istanbul midnight', () => {
    assert.equal(isWinterEnabled(cfg, at('2026-12-21T12:00:00Z'), ''), true);
    assert.equal(isWinterEnabled(cfg, at('2027-03-01T20:59:59Z'), ''), true); // last second of 1 March TRT
    assert.equal(isWinterEnabled(cfg, at('2027-03-01T21:00:00Z'), ''), false); // 2 March 00:00 TRT
    assert.equal(isWinterEnabled(cfg, at('2027-06-01T09:00:00Z'), ''), false);
    assert.equal(isWinterExpired(cfg, at('2027-03-01T21:00:00Z')), true);
});

test('after the season it behaves like enabled:false; ?winter=on still forces it on, ?winter=off forces it off', () => {
    const later = at('2027-04-01T10:00:00Z');
    assert.equal(isWinterEnabled(cfg, later, ''), isWinterEnabled({ ...cfg, enabled: false }, later, ''));
    assert.equal(isWinterEnabled(cfg, later, '?winter=on'), true);
    assert.equal(isWinterEnabled(cfg, at('2026-12-21T12:00:00Z'), '?winter=off'), false);
});

test('enabled:false stays off in season; no activeUntil means no end', () => {
    assert.equal(isWinterEnabled({ ...cfg, enabled: false }, at('2026-12-21T12:00:00Z'), ''), false);
    const { activeUntil, ...noEnd } = cfg; // eslint-disable-line no-unused-vars
    assert.equal(isWinterEnabled(noEnd, at('2030-01-01T00:00:00Z'), ''), true);
});
