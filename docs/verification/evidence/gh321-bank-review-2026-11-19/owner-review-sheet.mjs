// Builds owner-review-sheet.tsv for gh#321: disagreement rows joined to word text + a seeded, weighted sample.
import { readFileSync, writeFileSync } from 'node:fs';
// Run from anywhere: node --experimental-strip-types <this file>. Root resolves from this file's location.
const root = new URL('../../../../', import.meta.url).pathname.replace(/\/$/, '');
const dir = root + '/docs/verification/evidence/gh321-bank-review-2026-11-19/';
const { BANK_TH } = await import(root + '/src/prize-words/bank-th.ts');
const { BANK_EN } = await import(root + '/src/prize-words/bank-en.ts');

const byId = new Map();
for (const [lang, bank] of [['th', BANK_TH], ['en', BANK_EN]]) {
  for (const [pool, words] of Object.entries(bank)) {
    if (!Array.isArray(words)) continue;
    for (const w of words) byId.set(w.id, { ...w, lang, pool });
  }
}

const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ').trim();
const lines = readFileSync(dir + 'owner-disagreements.tsv', 'utf8').split('\n').filter((l) => l.length);
const head = lines[0].split('\t');
if (head.join('|') !== 'lang|id|column|stored|gpt (codex)|claude') throw new Error('unexpected header ' + head.join('|'));
const rows = lines.slice(1).map((l) => l.split('\t'));

const out = [['n', 'part', 'lang', 'id', 'word', 'pool', 'column', 'stored', 'gpt', 'claude', 'verdict', 'new_value']];
let n = 0;
const listed = new Set();
const missing = [];
for (const r of rows) {
  const w = byId.get(r[1]);
  if (!w) { missing.push(r[1]); continue; }
  listed.add(r[1]);
  out.push([++n, 'disagreement', r[0], r[1], w.text, w.pool, r[2], clean(r[3]), clean(r[4]), clean(r[5]), '', '']);
}
if (missing.length) throw new Error('ids not in bank: ' + missing.join(','));

// Seeded PRNG (mulberry32) so the sample is reproducible from the recorded seed.
const SEED = 20261121;
let s = SEED >>> 0;
const rand = () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (arr, k) => { const a = arr.slice(); const res = []; while (res.length < k && a.length) res.push(a.splice(Math.floor(rand() * a.length), 1)[0]); return res; };

// Two-reading risk strata (heuristic, stated in the README): Thai = 3+ syllables, or 2+ with a leading two-consonant run (implicit vowel or cluster);
// English = a vowel pair or an ending whose syllable count speakers split (fire, hour, flower, idea...).
const isThaiConsonant = (c) => c >= '\u0E01' && c <= '\u0E2E';
const thRisk = (w) => (w.syllables ?? 0) >= 3 || ((w.syllables ?? 0) >= 2 && isThaiConsonant(w.text[0]) && isThaiConsonant(w.text[1] ?? ''));
const enRisk = (w) => /[aeiou]{2}|(ire|ower|our|ia|ual|ism)$/.test(w.text);

const sampleRows = [];
for (const [lang, risk] of [['th', thRisk], ['en', enRisk]]) {
  const pool = [...byId.values()].filter((w) => w.lang === lang && !w.retired && !listed.has(w.id));
  const hi = pool.filter(risk), lo = pool.filter((w) => !risk(w));
  sampleRows.push(...pick(hi, 10).map((w) => [w, 'risk']), ...pick(lo, 10).map((w) => [w, 'rest']));
  console.log(lang, 'unretired-unlisted', pool.length, 'risk', hi.length, 'rest', lo.length);
}
for (const [w, stratum] of sampleRows) {
  const judged = w.lang === 'th'
    ? `syllables=${w.syllables} liveDead=${w.liveDead} vowels=${(w.vowels ?? []).join(' ')}`
    : `syllables=${w.syllables} wordType=${w.wordType}`;
  out.push([++n, 'sample-' + stratum, w.lang, w.id, w.text, w.pool, 'all judged cells', judged, '', '', '', '']);
}

writeFileSync(dir + 'owner-review-sheet.tsv', out.map((r) => r.join('\t')).join('\n') + '\n');
console.log('rows', out.length - 1, 'disagreement', rows.length, 'sample', sampleRows.length, 'seed', SEED);
