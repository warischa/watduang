// The question screen must fit a small phone on BOTH render paths, for every question.
//
// WHAT HAPPENED. The rule that lets the stage give up height to the three answers was written for the
// WebGL path only. Without WebGL the stage kept its fixed share of the screen, so a question or an answer
// that wraps to a second line pushed the page past the fold. Measured 2026-12-22 in headless Chrome over
// all 40 questions: 31 scrolled by 23px at 320x568 and 9 scrolled at 1280x800, against 0 with WebGL. The
// play-screen fit probe draws ONE random question per walk, so it went red on some runs and not others,
// on this build and on the live one alike.
//
// STATED CEILING: this reads CSS text, it does not measure layout. It catches the one regression above,
// the shrinking row being taken away from a render path, and says nothing about a question that grows
// longer than the stage can give up.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const css = fs
  .readFileSync(path.join(import.meta.dirname, 'overrides.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '');

/** Selectors of the rules outside every media query whose body matches `body`. */
function topLevelSelectors(text, body) {
  const out = [];
  let depth = 0;
  let start = 0;
  let head = '';
  for (let i = 0; i < text.length; i += 1) {
    if (text[i] === '{') {
      if (depth === 0) head = text.slice(start, i).trim();
      depth += 1;
      if (depth === 1) start = i + 1;
    } else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) {
        if (!head.startsWith('@') && body.test(text.slice(start, i))) out.push(head);
        start = i + 1;
      }
    }
  }
  return out;
}

const ANY_ROW = /grid-template-rows:/;
const SHRINKING_ROW = /grid-template-rows:\s*auto\s+minmax\(\s*\d+px\s*,\s*1fr\s*\)\s+auto/;
/** One rule reaches both paths, and no later question-screen rule takes the shrinking row back. */
const coversBothPaths = (text) => {
  const forQuestion = (selectors) => selectors.filter((s) => s.includes(':has(.answers)'));
  const shrinking = forQuestion(topLevelSelectors(text, SHRINKING_ROW));
  const all = forQuestion(topLevelSelectors(text, ANY_ROW));
  return shrinking.includes('#app:has(.answers)') && all.length === shrinking.length;
};

test('the question stage gives up height to the answers with and without WebGL', () => {
  assert.ok(coversBothPaths(css), `question rows declared for: ${topLevelSelectors(css, ANY_ROW).join(' | ')}`);
});

const SHARED = '#app:has(.answers) { grid-template-rows: auto minmax(154px, 1fr) auto; }';

test('must-red: the WebGL-only form of the rule is refused', () => {
  const old = SHARED.replace('#app', '#app:not(.no-webgl)');
  assert.equal(topLevelSelectors(old, SHRINKING_ROW).length, 1, 'the scan must see the rule');
  assert.equal(coversBothPaths(old), false);
});

test('must-red: a fixed row for the fallback path is refused', () => {
  const fixed = '#app.no-webgl:has(.answers) { grid-template-rows: auto 38svh auto; }';
  assert.equal(coversBothPaths(SHARED), true);
  assert.equal(coversBothPaths(`${SHARED}\n${fixed}`), false);
});
