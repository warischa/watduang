// node --test — no framework, no dependency. gh#88 seams, pinned at the source-text level (no
// build/dist involved, same bargain as index.test.mjs / noindex.test.mjs). The invariants:
//
//   1. The page renders every manifest-held string by interpolation — category label, whenToUse,
//      intro, and each card body from that game's own tagline — and no manifest string is retyped
//      as a literal in the page. A retype is the drift gh#88 acceptance criterion 1 forbids, and
//      typecheck, build and CI are all green on it.
//   2. The accent is resolved from the manifest accent NAME (meta.accent -> "var(--accent-{name})"),
//      never from the category slug and never from a hex: the page file carries no colour value and
//      no conditional on the slug. This is the gh#85 defect shape (var(--accent-fortune) — a
//      property defined nowhere, silent at every layer), pinned so it cannot regrow.
//   3. The pills, the section labels, the card call to action and the breadcrumb ARE page copy:
//      present as literals on the page, and no manifest field is added to hold them.
//   4. Generality: one page file serves every category — getStaticPaths enumerates the manifest
//      keys and the cross-links derive from the same keys, so a third category needs no edit here.
//      Cross-link card paints come from the sibling manifest entry / toolsGroup.accentVar, not from
//      a per-category map in the page.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { categories } from '../../games/categories.ts';
import { games as allGames } from '../../games/manifest.ts';

const here = dirname(fileURLToPath(import.meta.url));
const pageSrc = readFileSync(join(here, '[category].astro'), 'utf8');
const categoriesSrc = readFileSync(join(here, '..', '..', 'games', 'categories.ts'), 'utf8');

// Comments and metadata are exempt from the literal scan: the frontmatter cites provenance in
// prose, and the <Base …> tag renders the category seo fields by interpolation.
const pageBody = pageSrc
  .replace(/^---[\s\S]*?^---$/m, '')
  .replace(/<Base[\s\S]*?>/m, '');

// positive control: a strip that ate more than the frontmatter and the <Base …> tag would make the
// retyped-literal scan below vacuously green (gh#130) — {meta.label} sits right after the tag it
// removes, so it is the first thing to disappear if the strip runs too wide.
assert.match(pageBody, /\{meta\.label\}/, 'positive control: the frontmatter/<Base> strip blanked the template');

// Comments are blanked before the colour scan: the style block's provenance cites which token maps
// to which canvas hex (the same way index.astro's does), and a citation is not a value written into
// the page's CSS.
const pageCode = pageSrc
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/(^|\n)\s*\/\/[^\n]*/g, '\n');

// positive control: the colour-hex scan below asserts ABSENCE, so a strip that ate the whole style
// block (first /* to last */, gh#130) would make it vacuously green — var(--page-accent) is a real
// declaration between the file's first and last comment, not comment text itself.
assert.match(pageCode, /var\(--page-accent\)/, 'positive control: the comment strip blanked the style block');

const manifestCopy = [
  ...Object.values(categories).flatMap((meta) => [meta.label, meta.whenToUse, meta.intro, meta.listHeading]),
  ...allGames.flatMap((game) => [game.names.th, game.tagline]),
];

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A "literal" is a standalone occurrence: not glued to neighbouring Thai letters. Manifest copy can
// appear verbatim inside other manifest copy ("เกมสุ่มคนโดน…" wraps the label "สุ่มคนโดน"), so the
// scan requires a non-Thai boundary on both sides — a real retype sits between tags like ">ชื่อ<".
const THAI = '[\\u0e00-\\u0e7f]';
const standalone = (s) => new RegExp(`(?<!${THAI})${escapeRegExp(s)}(?!${THAI})`);

test('no manifest-held category/game copy is retyped as a literal in the category page', () => {
  const offenders = [...new Set(manifestCopy)].filter((s) => standalone(s).test(pageBody));
  assert.deepEqual(offenders, [], 'labels, whenToUse, intro, game names and taglines must render from the manifests');
});

test('the page renders label, whenToUse, intro and taglines by interpolation', () => {
  assert.match(pageSrc, /from '\.\.\/\.\.\/games\/categories'/, 'must import the categories record');
  assert.match(pageSrc, /\{meta\.label\}/, 'the H1 must render label by interpolation');
  assert.match(pageSrc, /\{meta\.whenToUse\}/, 'the lead line must render whenToUse by interpolation');
  assert.match(pageSrc, /\{meta\.intro\}/, 'the intro card must render intro by interpolation');
  assert.match(pageSrc, /\{meta\.listHeading\}/, 'the games-list heading must render listHeading by interpolation');
  assert.match(pageSrc, /\{game\.names\.th\}/, 'a card title must render names.th by interpolation');
  // gh#295 A6 admits exactly one wrapper, the render-time Thai word joiner. Its argument is still the
  // manifest field, so a retyped tagline (or the wrapper around a literal) stays red.
  assert.match(pageSrc, /\{(?:game\.tagline|keepThaiWords\(game\.tagline\))\}/, 'a card body must render the tagline by interpolation');
});

test('the home picker targets the category list and seat limits belong to individual group games', () => {
  const home = readFileSync(join(here, '..', 'index.astro'), 'utf8');
  const target = home.match(/ctaHref=\{\x60\$\{partyRow\.href\}#([\w-]+)\x60\}/)?.[1];
  assert.ok(target, 'the picker must open the party list directly');
  assert.ok(home.includes('${partyRow.games.length}'), 'the count must include the featured and popular games');
  const anchor = `id="${target}"`;
  assert.equal(pageBody.split(anchor).length, 2, 'one fragment target on the category page');
  assert.ok(pageBody.indexOf(anchor) < pageBody.indexOf('class="cards-grid"'), 'the target precedes the cards');
  assert.match(pageBody, /meta\.carriesGroup && <span class="seats">\{game\.players\[0\]\}–\{game\.players\[1\]\}/,
    'only a game with a shared roster advertises its own range');
});

test('the accent resolves from the manifest accent NAME, never the slug, never a hex', () => {
  assert.match(
    pageSrc,
    /--page-accent:\s*var\(--accent-\$\{meta\.accent\}\)/,
    'the page accent must resolve var(--accent-{meta.accent}), the manifest NAME not the slug',
  );
  assert.doesNotMatch(pageCode, /#{1,2}[0-9a-fA-F]{3,8}\b/, 'no colour hex may be written in the page file, outside comments');
  assert.doesNotMatch(pageSrc, /['"]fortune['"]|['"]party['"]/, 'the page must not name a category by string literal, whose presence is what a slug-conditional colour pick needs');
  assert.doesNotMatch(pageSrc, /category\s*(?:===?|!==?)\s*['"]/, 'no conditional branches on the category to pick a colour');
});

test('the pills, cross-link section label, card call to action and breadcrumb are page copy', () => {
  // gh#303 K4 (owner pick 2026-11-11): the third pill differs per category ("มือถือเครื่องเดียว" is false of
  // the company-party event), so it moved to the manifest and renders from meta.thirdPill; the other two
  // pills, and the event card's call to action (K3), stay page copy.
  const pageCopy = ['ไม่ต้องโหลดแอป', 'ไม่ต้องสมัคร', 'ไปที่อื่นต่อ', 'เล่นเลย', 'หน้าแรก', 'เริ่มจัดงาน'];
  for (const piece of pageCopy) {
    assert.ok(pageSrc.includes(piece), `the page copy piece must sit on the page as a literal: ${piece}`);
  }
  assert.match(pageSrc, /<li>\{meta\.thirdPill\}<\/li>/, 'the third pill must render the manifest field by interpolation');
  assert.equal(categories.party.thirdPill, 'มือถือเครื่องเดียว', 'party keeps the pill it rendered, byte-identical');
  assert.equal(categories.fortune.thirdPill, 'มือถือเครื่องเดียว', 'fortune keeps the pill it rendered, byte-identical');
  assert.equal(categories['company-party'].thirdPill, 'ขึ้นจอโปรเจกเตอร์ได้', 'gh#303 K4: the picked pill, verbatim');
  // And the inverse: no manifest field is added to hold any of it (gh#88 criterion 3 — a field
  // added here is a field with one reader).
  assert.doesNotMatch(categoriesSrc, /\b(cta|breadcrumb|pill|sectionLabel|kicker)\s*[:?]/, 'CategoryMeta must not grow a field to hold page copy');
  assert.doesNotMatch(pageSrc, /meta\.(cta|breadcrumb|pill|sectionLabel|kicker)|game\.(cta|breadcrumb)/, 'the page must not read any such field');
});

test('cross-link cards paint the sibling manifest accent and the tools group accent', () => {
  assert.match(pageSrc, /from '\.\.\/\.\.\/tools\/manifest'/, 'must import the tools group for the tools cross-link');
  assert.ok(pageSrc.includes('--cross-accent: var(--accent-${link.accent})'), 'each category cross-card must resolve the sibling manifest accent NAME');
  assert.ok(pageSrc.includes('var(${toolsGroup.accentVar})'), 'the tools cross-card must resolve the tools group accent var');
  assert.ok(pageSrc.includes('{link.label}'), 'the cross-card label must render the sibling manifest label');
});

test('the games-list heading is per-category copy, not one literal shared by both pages', () => {
  assert.notEqual(categories.fortune.listHeading, categories.party.listHeading, 'fortune and party must not share one heading');
  assert.doesNotMatch(categories.fortune.listHeading, /เกม/, 'gh#104 box 5: the fortune heading must not call its pages เกม');
  assert.equal(categories.party.listHeading, 'เกมในหมวดนี้', 'party keeps the wording it renders today, byte-identical');
});

// gh#125: the PageChrome import/render pin is gone. It asserted that the page's SOURCE names the
// component, which is a mechanism; the top bar's presence in the built page is measured for real by
// scripts/page-chrome-check.mjs against dist/ (wired in `npm run ci` after the build), which since
// gh#255 derives the expected chrome per page class from the game manifest instead of a list of names.

// gh#241 / ADR-0033: the card art slot is a canvas value, so the one rule that sizes it sits in the
// artboard this page's header names and in this page byte-identical. The src derives from the
// module's cardArt field: a basename spelled in this page would hand scripts/public-orphan-check.mjs a
// second referrer and blind it to a module that drops the field. What the BUILT cards carry is
// scripts/landing-claims-check.mjs's job (it reads dist/, which this source-level test never does).
test('the card art rule is the artboard rule byte-identical, and the src derives from cardArt', () => {
  const artboard = readFileSync(join(here, '..', '..', '..', 'design', 'CatPartyPop.dc.html'), 'utf8');
  const rule = /\.game-card-art \{[^}]*\}/;
  const inBoard = artboard.match(rule);
  const inPage = pageSrc.match(rule);
  assert.ok(inBoard, 'design/CatPartyPop.dc.html must carry the .game-card-art rule');
  assert.ok(inPage, 'the page must carry the .game-card-art rule');
  assert.equal(inPage[0], inBoard[0], 'the page rule must be the artboard rule, byte-identical (ADR-0033)');
  assert.ok(pageSrc.includes('src={`/art/${game.cardArt}`}'), 'the art src must derive from the module field');
  assert.doesNotMatch(pageSrc, /\/art\/[\w.-]+\.(?:webp|png|jpe?g|avif)/, 'the page must spell no art basename');
});

// The slot is CatPartyPop's only (the page header says so), but the one page serves every category,
// so a fortune module setting cardArt would render art whose slot no fortune artboard holds. Each
// module that sets cardArt needs its OWN category's artboard to carry the rule.
test('a module sets cardArt only when its own category artboard carries the art slot', () => {
  const withArt = allGames.filter((g) => g.cardArt);
  assert.ok(withArt.length > 0, 'positive control: at least one module sets cardArt (gh#241 croc-bite)');
  for (const g of withArt) {
    const board = `Cat${g.category[0].toUpperCase()}${g.category.slice(1)}Pop.dc.html`;
    const src = readFileSync(join(here, '..', '..', '..', 'design', board), 'utf8');
    assert.match(src, /\.game-card-art \{[^}]*\}/, `${g.id} sets cardArt but design/${board} has no .game-card-art slot`);
  }
});

test('a new category builds a page with no edit to this file', () => {
  assert.match(pageSrc, /Object\.keys\(categories\)/, 'getStaticPaths must enumerate the manifest keys');
  assert.match(pageSrc, /\.filter\(\(key\) => key !== category\)/, 'the cross-links must derive from the same keys minus self');
  assert.doesNotMatch(pageSrc, /params:\s*\{\s*category:\s*['"]/, 'no route may be hardcoded with a string literal slug');
});
// gh#288 Phase 3 — the pop cards take the shared .ui-press hover lift and press from web.css (so
// they declare no hover motion of their own), and the text-link hover is --color-muted plus a 2px
// underline. Astro's attribute scoping makes `main a:hover` (0,3,2) outrank `.game-card:hover`
// (0,3,0), so the cards' ink-and-no-underline override carries the `main` prefix to win.
test('gh#288: pop cards carry .ui-press, link hover is muted plus underline, cards never underline', () => {
  const css = pageCode.slice(pageCode.indexOf('<style>'));
  assert.match(pageSrc, /class="game-card ui-press"/, '.game-card must carry .ui-press');
  const crossTags = [...pageSrc.matchAll(/class="cross-card[^"]*"/g)].map((m) => m[0]);
  // Three source anchors: the mapped sibling-category card, the tools card, and the feedback card (gh#292).
  assert.equal(crossTags.length, 3, 'positive control: all three cross-card anchors found');
  for (const tag of crossTags) assert.equal(tag, 'class="cross-card ui-press"');

  const linkHover = css.match(/main a:hover\s*\{([^}]*)\}/);
  assert.ok(linkHover, 'positive control: main a:hover still declared');
  assert.match(linkHover[1], /color:\s*var\(--color-muted\)/);
  assert.match(linkHover[1], /text-decoration:\s*underline/);
  assert.match(linkHover[1], /text-decoration-thickness:\s*2px/);
  assert.match(linkHover[1], /text-underline-offset:\s*3px/);

  const cardHover = css.match(/main \.game-card:hover,\s*main \.cross-card:hover\s*\{([^}]*)\}/);
  assert.ok(cardHover, 'the card hover override is main-prefixed');
  assert.match(cardHover[1], /color:\s*var\(--color-line-strong\)/);
  assert.match(cardHover[1], /text-decoration:\s*none/);

  for (const [, sel, body] of css.matchAll(/([^{}]*:(?:hover|active)[^{}]*)\{([^}]*)\}/g)) {
    assert.doesNotMatch(body, /transform|box-shadow/, `own hover/press motion fights .ui-press: ${sel.trim()}`);
    assert.doesNotMatch(body, /--color-primary/, `--color-primary is no longer a hover colour: ${sel.trim()}`);
  }
});

// gh#288 owner pick 2026-10-26 — on the accent band the link hover stays ink: muted on the party
// punch is 3.15:1, ink is 5.35:1. `.cat-head a:hover` scopes to (0,4,1) and outranks `main a:hover`
// (0,3,2), so the band override needs no `main` prefix; the underline still comes from `main a:hover`.
test('gh#288: a link on the accent band hovers ink, not muted', () => {
  const css = pageCode.slice(pageCode.indexOf('<style>'));
  const bandHover = css.match(/\.cat-head a:hover\s*\{([^}]*)\}/);
  assert.ok(bandHover, 'the band link hover override is declared');
  assert.match(bandHover[1], /color:\s*var\(--color-line-strong\)/);
  assert.doesNotMatch(bandHover[1], /text-decoration:\s*none/, 'the underline cue must survive on the band');
  assert.match(pageSrc, /<header class="cat-head">[\s\S]*?<p class="breadcrumb"><a href="\/">/, 'positive control: the breadcrumb link sits inside the band');
});
