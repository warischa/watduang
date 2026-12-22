// gh#224 — the 2D-ink leg's verdict mapping and its leg-level judgement, pinned WITHOUT a browser.
//
// The classifier is the whole product of the probe: everything else is apparatus for producing its
// inputs. A mapping provable only by the apparatus it governs is a mapping nobody can check when the
// apparatus is the thing that broke — the shape scripts/webgl-pixels-probe.test.mjs already uses.
//
// The case that matters most is the third verdict. A leg that cannot say "I never got there" reports
// an unreached screen as a screen that painted nothing, and sends the next reader hunting a rendering
// bug that does not exist. What separates the two here is a count of the route's own paint calls.
import { test } from 'node:test';
import assert from 'node:assert/strict';

import { classify, judge, pressBody, walkRoute, RECORDED_IDLE, INK_COLOUR_FLOOR, UNLOCK_CAP_MS } from './canvas-ink-probe.mjs';

const drewRow = (id) => ({ id, verdict: 'DREW', reason: 'x', clearCalls: 9 });
const blankRow = (id) => ({ id, verdict: 'BLANK', reason: 'x', clearCalls: 9 });
const idleRow = (id, clearCalls = 9) => ({ id, verdict: 'UNMEASURED', reason: 'x', clearCalls });

test('paint calls plus ink is DREW, and coverage is a floor of zero rather than a magnitude', () => {
  assert.equal(classify({ canvasSeen: true, paintCalls: 3, coverage: 1, colours: 40 }).verdict, 'DREW');
  // wire-snip-panic's real numbers: 1156 fill() calls, 0.0027 coverage, 13 colours. A magnitude floor
  // would call that blank, and the magnitude is owned by particle count and timing, not by this repo.
  assert.equal(classify({ canvasSeen: true, paintCalls: 1156, coverage: 0.0027, colours: 13 }).verdict, 'DREW');
});

test('paint calls with nothing landing is BLANK — which is exactly the control leg', () => {
  assert.equal(classify({ canvasSeen: true, paintCalls: 1156, coverage: 0, colours: 0 }).verdict, 'BLANK');
  assert.equal(
    classify({ canvasSeen: true, paintCalls: 5, coverage: 1, colours: INK_COLOUR_FLOOR - 1 }).verdict,
    'BLANK',
    'a solid single-colour fill covers everything and still proves no palette ever ran',
  );
});

test('UNMEASURED is a third state, never collapsed into BLANK', () => {
  const unreached = classify({ canvasSeen: false });
  assert.equal(unreached.verdict, 'UNMEASURED');
  assert.match(unreached.reason, /no visible canvas/);

  // The distinction the whole leg turns on: a live loop clearing 596 times with zero paint calls did
  // not draw a blank frame, it never reached a moment it draws.
  const idle = classify({ canvasSeen: true, paintCalls: 0, coverage: 0, colours: 0 });
  assert.equal(idle.verdict, 'UNMEASURED');
  assert.match(idle.reason, /not one paint call/);

  assert.equal(classify({ canvasSeen: true, paintCalls: 2, coverage: null, colours: null }).verdict, 'UNMEASURED');
  assert.equal(classify({ canvasSeen: true, paintCalls: 2, coverage: 0, colours: 0, readbackError: 'SecurityError' }).verdict, 'UNMEASURED');

  // Three distinct verdicts from three distinct situations, and the two UNMEASURED situations do not
  // share a reason string — a leg that cannot tell them apart cannot report which one happened.
  assert.equal(new Set([
    classify({ canvasSeen: true, paintCalls: 1, coverage: 1, colours: 9 }).verdict,
    classify({ canvasSeen: true, paintCalls: 1, coverage: 0, colours: 0 }).verdict,
    classify({ canvasSeen: false }).verdict,
  ]).size, 3);
  assert.notEqual(unreached.reason, idle.reason);
});

// Fixtures are built FROM the real RECORDED_IDLE map rather than from invented ids: judge() checks
// the record against the derived list in both directions, so a fixture that named only some of the
// recorded routes would red for a reason the test is not about.
const recordedIds = [...RECORDED_IDLE.keys()];
const idleRows = () => recordedIds.map((id) => idleRow(id));
const derivedWith = (...ids) => [...ids, ...recordedIds].sort();

test('the clean leg wants DREW, the control leg wants BLANK, and a recorded idle route is UNMEASURED on both', () => {
  const derivedIds = derivedWith('a');
  assert.deepEqual(judge([drewRow('a'), ...idleRows()], { stubbed: false, derivedIds }), []);
  assert.deepEqual(judge([blankRow('a'), ...idleRows()], { stubbed: true, derivedIds }), []);
  assert.equal(judge([blankRow('a'), ...idleRows()], { stubbed: false, derivedIds }).length, 1);
  assert.equal(judge([drewRow('a'), ...idleRows()], { stubbed: true, derivedIds }).length, 1);
});

test('an unrecorded UNMEASURED reds — a route that stops drawing cannot hide in the third state', () => {
  const bad = judge([idleRow('a'), ...idleRows()], { stubbed: false, derivedIds: derivedWith('a') });
  assert.equal(bad.length, 1);
  assert.match(bad[0], /not recorded as an idle-canvas route/);
});

test('a recorded route still has to prove its render loop is alive', () => {
  const rows = idleRows();
  rows[0] = idleRow(recordedIds[0], 0);
  const bad = judge(rows, { stubbed: false, derivedIds: derivedWith() });
  assert.equal(bad.length, 1);
  assert.match(bad[0], /the loop is dead/);
});

test('the record reds when it goes stale in either direction', () => {
  // It draws now: drop the entry.
  const rows = idleRows();
  rows[0] = drewRow(recordedIds[0]);
  assert.match(judge(rows, { stubbed: false, derivedIds: derivedWith() })[0], /the record is stale/);
  // It is no longer a derived 2D route: drop the entry.
  assert.match(
    judge([drewRow('a')], { stubbed: false, derivedIds: ['a'] }).join('\n'),
    /no longer derives it as a 2D play route/,
  );
});

test('a derived route nobody walked reds, and a subset run cannot claim the set', () => {
  const derivedIds = derivedWith('a', 'b');
  assert.match(judge([drewRow('a'), ...idleRows()], { stubbed: false, derivedIds }).join('\n'), /b: derived .* never walked/);
  assert.deepEqual(judge([drewRow('a')], { stubbed: false, derivedIds, full: false }), []);
});

// ---- the walk, over a scripted page ---------------------------------------------------------------
// The press body is RUN against these fakes rather than matched as text, so what is pinned is the
// button it clicks. Time is the script's own clock: `at` is when a screen unlocks or changes.
const URL_UNDER_TEST = 'http://x/game/r/play/';
const READ_INK = { canvasSeen: true, paintCalls: 9, coverage: 1, colours: 40 };
/** screens: [{ text, unlocksAfter, opens }] -- one button each. `opens` is the screen a press leads to,
 *  after `lag` ms. `ink(screenIndex)` is what window.__ink holds while that screen is up. */
function scriptedPage(screens, ink = () => null) {
  let t = 0;
  let at = 0;
  let since = 0;
  const pending = [];
  const presses = [];
  const settleTo = () => { while (pending.length && pending[0].t <= t) { const n = pending.shift(); at = n.to; since = n.t; } };
  const evaluate = async (body) => {
    settleTo();
    if (body === 'return location.pathname;') return { value: '/game/r/play/' };
    if (body.startsWith('return window.__ink')) return { value: ink(at) };
    const screen = screens[at];
    const button = {
      textContent: screen.text, disabled: t - since < (screen.unlocksAfter ?? 0), closest: () => null,
      getBoundingClientRect: () => ({ width: 200, height: 60, top: 10 }),
      click: () => { presses.push(at); if (screen.opens !== undefined) pending.push({ t: t + (screen.lag ?? 0), to: screen.opens }); },
    };
    const root = { innerText: screen.text, querySelectorAll: () => [button] };
    const run = new Function('document', 'getComputedStyle', body);
    return { value: run({ querySelector: () => root, body: root }, () => ({ visibility: 'visible', display: 'block' })) };
  };
  return { presses, clock: () => t, walk: () => walkRoute({ evaluate, url: URL_UNDER_TEST, sleep: async (ms) => { t += ms; }, now: () => t }) };
}

test('a button that unlocks late is waited for and pressed, not read as the end of the walk', async () => {
  const onGame = (at) => (at === 2 ? READ_INK : { canvasSeen: false });
  const prompt = scriptedPage([{ text: 'setup', opens: 1 }, { text: 'hand over', unlocksAfter: 400, opens: 2 }, { text: 'game' }], onGame);
  await prompt.walk();
  assert.deepEqual(prompt.presses.slice(0, 3), [0, 1, 2], 'POSITIVE CONTROL: a page that unlocks on time reaches its game screen');
  const late = scriptedPage([{ text: 'setup', opens: 1 }, { text: 'hand over', unlocksAfter: 1600, opens: 2 }, { text: 'game' }], onGame);
  await late.walk();
  assert.deepEqual(late.presses.slice(0, 3), [0, 1, 2], 'the walk quit on a hand-over button that was only locked');
});

test('a screen that changes after the settle is not stepped past: its first button is still the one pressed', async () => {
  const page = scriptedPage([{ text: 'setup', opens: 1, lag: 1300, unlocksAfter: 0 }, { text: 'game' }], (at) => (at === 1 ? READ_INK : { canvasSeen: false }));
  await page.walk();
  assert.deepEqual(page.presses, [0, 1], 'the late screen kept the old screen\'s step count, and its only button was skipped');
});

test('a button that never unlocks still ends the walk unread, within the cap and saying what was locked', async () => {
  const page = scriptedPage([{ text: 'setup', opens: 1 }, { text: 'hand over', unlocksAfter: Infinity }], () => ({ canvasSeen: false }));
  const end = await page.walk();
  assert.deepEqual(page.presses, [0]);
  assert.match(end.walkEnd, /no button to press within 5000ms after 1 press\(es\), 1 still locked/);
  assert.ok(page.clock() >= UNLOCK_CAP_MS && page.clock() < UNLOCK_CAP_MS + 2000, `the walk ran ${page.clock()}ms`);
  assert.equal(classify({ canvasSeen: false }).verdict, 'UNMEASURED', 'and the row is still a red, never a pass');
});

test('a route already read does not spend the wait: nothing to press ends its walk at once', async () => {
  const page = scriptedPage([{ text: 'game' }], () => READ_INK);
  assert.deepEqual(await page.walk(), { walkError: null, walkEnd: 'nothing left to press' });
  assert.ok(page.clock() < 1000, `a read route waited ${page.clock()}ms for a button it does not need`);
});

test('the walk reds by throwing when the location cannot be read, and stops when a press leaves the route', async () => {
  const answers = (location) => async (body) => {
    if (body === 'return location.pathname;') return location;
    if (body.includes('/* ink-press */')) return { value: { found: true, signature: 's', skip: 0 } };
    return { value: null };
  };
  const go = (location) => walkRoute({ evaluate: answers(location), url: URL_UNDER_TEST, sleep: async () => {} });
  await assert.rejects(go({ error: 'Target closed' }), /Target closed/);
  assert.deepEqual(await go({ value: '/' }), { walkError: 'a press navigated to /', walkEnd: null });
  assert.ok(pressBody(null, 0).startsWith('/* ink-press */'), 'the scripted page above recognises the body by this mark');
});
