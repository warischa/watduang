// node --test — the size floor of the real word bank (gh#321). The bank's size is an output: it must be large enough
// that every setup a game can ask for has a feasible deal, in every pool. The other engine tests run on fixture banks,
// so without this file a retirement could empty a setup of the shipped bank and nothing would red. Only reviewed,
// unretired words count.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BANK_TH } from '../prize-words/bank-th.ts';
import { BANK_EN } from '../prize-words/bank-en.ts';
import { KINDS, POOL_ORDER, feasibilityReport } from './round.ts';
import { scriptInfeasible } from './scripted.ts';
import { allScriptSetups } from './scripted-fixtures.mjs';

const REAL = { th: BANK_TH, en: BANK_EN };

/** Every word and scripted setup these banks cannot deal, by name. */
function unplayableSetups(banks) {
  const word = feasibilityReport(banks).filter((r) => r.feasible.length === 0).map((r) => `game ${r.game} ${r.lang} ${r.pool} ${r.family}`);
  const script = allScriptSetups().filter((s) => scriptInfeasible(banks, s) !== null).map((s) => `game ${s.game} ${s.lang} ${s.pool}`);
  return [...word, ...script];
}

test('floor: the real bank deals every word setup and every scripted setup in every pool', () => {
  assert.equal(feasibilityReport(REAL).length, KINDS.length * POOL_ORDER.length, 'one row per word kind and pool');
  assert.ok(allScriptSetups().length > 0);
  assert.deepEqual(unplayableSetups(REAL), []);
});

test('must-red: retiring the karan words of one pool names the setup that lost its deal, and only that one', () => {
  const th = { ...BANK_TH, animal: BANK_TH.animal.map((w) => (w.karan ? { ...w, retired: true } : w)) };
  assert.ok(BANK_TH.animal.some((w) => w.karan && w.review === 'reviewed' && !w.retired), 'precondition: the pool holds playable karan words');
  assert.deepEqual(unplayableSetups({ th, en: BANK_EN }), ['game 1 th animal karan']);
});
