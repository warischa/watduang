#!/usr/bin/env node
// gh#127 — three page-level claims on the landing pages that no gate covered before this one:
// the category route's own filter can widen past the manifest, two category pages can ship identical
// copy, and the home page's category links can be a marker with no resolvable target. All three are
// read straight off dist/ (read-only, never rebuilt here) — the artifact the site actually ships.
// Two more claims joined later, both scanned the same way: a declared playRoute must be built
// (scanPlayRoutes), and every category card carries exactly the art its module declares (scanCardArt,
// gh#241). The home hero's art is the page's LCP image: it alone carries fetchpriority (scanHeroPriority,
// gh#249), and the hero and popular-row art images carry the density srcset their module's two art
// fields declare (scanHomeArtSrcset, gh#250).
//
//   node scripts/landing-claims-check.mjs                 -> scan dist/, exit non-zero on violation
//   node scripts/landing-claims-check.mjs --dist DIR       -> scan DIR instead (calibration hook)
//   node scripts/landing-claims-check.mjs --selftest       -> in-memory fixtures, no build, dist/ untouched
//
// Owned sets, read the same way scripts/validate-games.mjs and scripts/crawl-check-gamenav.mjs
// already read them: plain node dynamic-imports these .ts files directly (Node >=22.18 strips
// types), so "which games are in which category" can never drift from what [category].astro's own
// getStaticPaths() reads. categorySlugs is Object.keys(categories) — the same union src/pages/c/
// builds a static path for, so this gate walks exactly the pages that route builds, not a hand list.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const { games, featuredGame, popularGames } = await import(path.join(repoRoot, 'src/games/manifest.ts'));
const { categories } = await import(path.join(repoRoot, 'src/games/categories.ts'));
const { ADS_LIVE } = await import(path.join(repoRoot, 'src/ads.ts'));
const categorySlugs = Object.keys(categories);

const normalizeText = (s) => s.replace(/\s+/g, ' ').trim();

// ---- 1. category route filter widened -----------------------------------------------------------
// Owned expectation: exactly the game ids the manifest assigns to this category
// (games.filter((g) => g.category === slug)) — the same field [category].astro's own
// getStaticPaths() filters on. A widened route filter ships an id this set does not contain; a
// narrowed one drops an id this set does contain. Scoped to the game-listing <section>'s
// cards-grid so cross-links to sibling categories (which legitimately name other games' hub) are
// never read as this page's own games.
function scanCategoryFilter(distDir) {
  const problems = [];
  for (const slug of categorySlugs) {
    const htmlPath = path.join(distDir, 'c', slug, 'index.html');
    if (!fs.existsSync(htmlPath)) {
      problems.push({ page: slug, kind: 'missing-page', text: `dist/c/${slug}/: no index.html built (filter check)` });
      continue;
    }
    const html = fs.readFileSync(htmlPath, 'utf8');
    const grid = html.match(/<div class="cards-grid"[^>]*>([\s\S]*?)<\/div>\s*<\/section>/);
    if (!grid) {
      problems.push({ page: slug, kind: 'missing-grid', text: `dist/c/${slug}/: no <div class="cards-grid"> game listing found` });
      continue;
    }
    // A card may point at the landing (/game/<id>/) or, since the card-to-play flip (owner ruling
    // 2026-08-29, ADR-0050 ruling 2), straight at the play route (/game/<id>/play/). Either one
    // counts as the category listing the game; the capture stays the game id in both shapes.
    // A card is an <a> whose class list holds the token `game-card` (gh#288 added a second token);
    // `game-card-art` is a different token, so the split keeps the art image out of the set.
    const shipped = new Set(
      [...grid[1].matchAll(/<a\b([^>]*)>/g)]
        .map((m) => ` ${m[1]}`)
        .filter((attrs) => (attrOf(attrs, 'class') || '').split(/\s+/).includes('game-card'))
        .map((attrs) => (attrOf(attrs, 'href') || '').match(/^\/game\/([^"/]+)\/(?:play\/)?$/)?.[1])
        .filter(Boolean),
    );
    const expected = new Set(games.filter((g) => g.category === slug).map((g) => g.id));
    const extra = [...shipped].filter((id) => !expected.has(id));
    const missing = [...expected].filter((id) => !shipped.has(id));
    if (extra.length > 0) {
      problems.push({
        page: slug,
        kind: 'filter-widened',
        text: `dist/c/${slug}/: lists game(s) [${extra.join(', ')}] the manifest assigns to a different category — the route filter widened`,
      });
    }
    if (missing.length > 0) {
      problems.push({
        page: slug,
        kind: 'filter-narrowed',
        text: `dist/c/${slug}/: missing manifest game(s) [${missing.join(', ')}] that src/games/manifest.ts assigns to this category`,
      });
    }
  }
  return problems;
}

// ---- 2. two category pages ship the same copy --------------------------------------------------------
// Owned set: categorySlugs itself. Compared field is exactly the category-specific copy — the H1
// label, the lead line, and the intro card — never the pills/breadcrumb/CTA text, which is the same
// PAGE COPY on every category page by design (see [category].astro's own provenance comment) and
// would make every pair "identical" for a reason this gate is not about.
function scanCopy(distDir) {
  const problems = [];
  const sigs = new Map();
  for (const slug of categorySlugs) {
    const htmlPath = path.join(distDir, 'c', slug, 'index.html');
    if (!fs.existsSync(htmlPath)) {
      problems.push({ page: slug, kind: 'missing-page', text: `dist/c/${slug}/: no index.html built (copy check)` });
      continue;
    }
    const html = fs.readFileSync(htmlPath, 'utf8');
    const h1 = html.match(/<h1[^>]*>([\s\S]*?)<\/h1>/);
    const lead = html.match(/<p class="lead"[^>]*>([\s\S]*?)<\/p>/);
    const intro = html.match(/<p class="intro-card"[^>]*>([\s\S]*?)<\/p>/);
    if (!h1 || !lead || !intro) {
      problems.push({ page: slug, kind: 'missing-copy-region', text: `dist/c/${slug}/: missing <h1> / .lead / .intro-card — cannot compare copy` });
      continue;
    }
    sigs.set(slug, [h1[1], lead[1], intro[1]].map(normalizeText).join(' | '));
  }
  const entries = [...sigs.entries()];
  for (let i = 0; i < entries.length; i += 1) {
    for (let j = i + 1; j < entries.length; j += 1) {
      const [slugA, sigA] = entries[i];
      const [slugB, sigB] = entries[j];
      if (sigA === sigB) {
        problems.push({
          page: `${slugA}+${slugB}`,
          kind: 'duplicate-copy',
          text: `dist/c/${slugA}/ and dist/c/${slugB}/: identical h1+lead+intro copy — "${sigA}"`,
        });
      }
    }
  }
  return problems;
}

// ---- 3. home page carries a RESOLVABLE built link to every category page ------------------------
// Owned set: categorySlugs. Two-part, on purpose: a <a href="/c/<slug>/"> literally present in the
// built dist/index.html (not a source-level marker attribute), AND the target it points at actually
// exists in dist/ — a link to a page that was never built is exactly a marker with no link behind
// it, which is the failure gh#127 names.
function scanHomeLinks(distDir) {
  const homePath = path.join(distDir, 'index.html');
  if (!fs.existsSync(homePath)) {
    return [{ page: '(home)', kind: 'missing-home', text: 'dist/index.html: not built' }];
  }
  const html = fs.readFileSync(homePath, 'utf8');
  const problems = [];
  for (const slug of categorySlugs) {
    const linked = new RegExp(`<a\\b[^>]*href="/c/${slug}/"`).test(html);
    if (!linked) {
      problems.push({ page: slug, kind: 'unlinked', text: `dist/index.html: no built <a href="/c/${slug}/"> to the ${slug} category page` });
      continue;
    }
    if (!fs.existsSync(path.join(distDir, 'c', slug, 'index.html'))) {
      problems.push({
        page: slug,
        kind: 'unresolvable',
        text: `dist/index.html links to /c/${slug}/ but dist/c/${slug}/index.html was never built — the link resolves nowhere`,
      });
    }
  }
  return problems;
}

// ---- 4. a declared play route must exist in the artifact ----------------------------------------
// Owned expectation: every manifest game carrying `playRoute` has dist/game/<id>/play/index.html.
// The card-to-play flip (ADR-0050 ruling 2) makes home + category cards link this route directly,
// and nothing else proved the page was built: deleting src/pages/game/<id>/play.astro while the
// module keeps its route shipped 404 cards on an otherwise green build (REFUTE finding 2026-08-29).
// The shape check guards the same failure on the home page, which has no href scan of its own.
// The built <title> must be the module's seo.title. Since ADR-0050 ruling 2 deleted the party landings
// the play route is the game's only URL, so its title is the line a search result and a share card
// show; 14 routes kept an app-view title written to tell them apart from landings that no longer exist.
// A game with a setupRoute is exempt: its setup page carries seo.title and the play route is its screen.
const unescapeHtml = (s) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
function scanPlayRoutes(distDir) {
  const problems = [];
  for (const g of games) {
    if (!g.playRoute) continue;
    if (g.playRoute !== `/game/${g.id}/play/`) {
      problems.push({
        page: g.id,
        kind: 'play-route-shape',
        text: `${g.id}: playRoute "${g.playRoute}" is not /game/${g.id}/play/ — cards would ship a link this gate cannot follow`,
      });
      continue;
    }
    const file = path.join(distDir, 'game', g.id, 'play', 'index.html');
    if (!fs.existsSync(file)) {
      problems.push({
        page: g.id,
        kind: 'play-route-missing',
        text: `dist/game/${g.id}/play/index.html missing while the module declares playRoute — home and category cards 404`,
      });
      continue;
    }
    if (g.setupRoute) continue;
    const title = fs.readFileSync(file, 'utf8').match(/<title>([\s\S]*?)<\/title>/)?.[1];
    if (title === undefined || unescapeHtml(title) !== g.seo.title) {
      problems.push({
        page: g.id,
        kind: 'play-route-title',
        text: `dist/game/${g.id}/play/: <title> is "${title ?? '(none)'}", must be the module's seo.title "${g.seo.title}"`,
      });
    }
  }
  return problems;
}

// ---- 5. card art matches the manifest's cardArt field, in both directions (gh#241) --------------
// Owned expectation: the manifest's own cardArt field, per game. On every category page, a card whose
// game declares cardArt carries exactly ONE <img class="game-card-art">, as the card's first child
// (above the h3, the artboard's slot), with src "/art/<cardArt>" and loading="lazy" (owner ruling
// 2026-10-01 in gh#241's body), and dist/art/<cardArt> exists; a card whose game declares none
// carries no such img. The expected src is DERIVED from the field, never spelled here:
// scripts/public-orphan-check.mjs treats a basename spelled anywhere under src/ as a referrer, and the
// field must stay the only one. `gameList` is a parameter so the selftest can calibrate this scan
// whether or not the real manifest declares any art today.
const attrOf = (tag, name) => {
  const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
  return m ? m[1] : null;
};

function scanCardArt(distDir, gameList = games, stats = { withArt: 0, withoutArt: 0 }) {
  const problems = [];
  const byId = new Map(gameList.map((g) => [g.id, g]));
  for (const slug of categorySlugs) {
    const htmlPath = path.join(distDir, 'c', slug, 'index.html');
    if (!fs.existsSync(htmlPath)) {
      problems.push({ page: slug, kind: 'missing-page', text: `dist/c/${slug}/: no index.html built (card art check)` });
      continue;
    }
    const html = fs.readFileSync(htmlPath, 'utf8');
    const grid = html.match(/<div class="cards-grid"[^>]*>([\s\S]*?)<\/div>\s*<\/section>/);
    if (!grid) {
      problems.push({ page: slug, kind: 'missing-grid', text: `dist/c/${slug}/: no <div class="cards-grid"> game listing found (card art check)` });
      continue;
    }
    // A card holds no nested <a> (its children are the art, h3, p and the CTA span), so the first
    // closing tag after a card's opening tag ends that card.
    const cards = [...grid[1].matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)].filter((m) =>
      (attrOf(` ${m[1]}`, 'class') || '').split(/\s+/).includes('game-card'),
    );
    for (const card of cards) {
      const id = (attrOf(` ${card[1]}`, 'href') || '').match(/^\/game\/([^"/]+)\/(?:play\/)?$/)?.[1];
      const game = id ? byId.get(id) : undefined;
      if (!game) continue; // a card for no manifest game is scanCategoryFilter's finding, not this one's
      const arts = [...card[2].matchAll(/<img\b[^>]*>/g)]
        .map((m) => m[0])
        .filter((tag) => (attrOf(tag, 'class') || '').split(/\s+/).includes('game-card-art'));
      const where = `dist/c/${slug}/ card ${id}`;
      if (!game.cardArt) {
        stats.withoutArt += 1;
        if (arts.length > 0) {
          problems.push({ page: slug, kind: 'card-art-unexpected', text: `${where}: carries ${arts.length} img.game-card-art but the module declares no cardArt` });
        }
        continue;
      }
      if (arts.length !== 1) {
        problems.push({
          page: slug,
          kind: arts.length === 0 ? 'card-art-missing' : 'card-art-duplicated',
          text: `${where}: the module declares cardArt "${game.cardArt}" and the card carries ${arts.length} img.game-card-art (exactly 1 required)`,
        });
        continue;
      }
      stats.withArt += 1;
      const tag = arts[0];
      const wantSrc = `/art/${game.cardArt}`;
      if (attrOf(tag, 'src') !== wantSrc) {
        problems.push({ page: slug, kind: 'card-art-src', text: `${where}: img.game-card-art src is ${JSON.stringify(attrOf(tag, 'src'))}, the module declares ${wantSrc}` });
      }
      if (attrOf(tag, 'loading') !== 'lazy') {
        problems.push({ page: slug, kind: 'card-art-eager', text: `${where}: img.game-card-art loading is ${JSON.stringify(attrOf(tag, 'loading'))}, must be "lazy" (gh#241 owner ruling)` });
      }
      if (!card[2].trimStart().startsWith(tag)) {
        problems.push({ page: slug, kind: 'card-art-position', text: `${where}: img.game-card-art is not the card's first child, above the h3 (the artboard's slot)` });
      }
      if (!fs.existsSync(path.join(distDir, 'art', game.cardArt))) {
        problems.push({ page: slug, kind: 'card-art-file-missing', text: `${where}: dist/art/${game.cardArt} does not exist — the card ships a broken image` });
      }
    }
  }
  return problems;
}

// The hero card (a.featured) and every popular-row tile (a.tile with data-variant="popular") on the home
// page, each with its href and its first <img> tag (undefined when the card holds none). Which cards the
// page MUST hold is not read off these selectors: the manifest owns it (featuredGame, popularGames), so a
// renamed attribute, a deleted tile or a second hero cannot shrink the set the scans judge.
function homeArtCards(html) {
  const cards = [];
  // A tile holds no nested <a>, so the first closing tag after an opening one ends it.
  for (const card of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/g)) {
    const attrs = ` ${card[1]}`;
    const hero = (attrOf(attrs, 'class') || '').split(/\s+/).includes('featured');
    const slot = hero ? 'hero' : attrOf(attrs, 'data-variant') === 'popular' ? 'popular' : null;
    if (slot) cards.push({ slot, href: attrOf(attrs, 'href'), tag: card[2].match(/<img\b[^>]*>/)?.[0] });
  }
  return cards;
}

// ---- 6. the home page's LCP art carries fetchpriority, exactly once (gh#249) ----------------------
// The hero's featured-game art is the LCP element. Owned expectation: across every tag in
// dist/index.html exactly ONE carries a fetchpriority attribute, it reads "high", and that tag is an
// <img> whose src starts with /art/. The attribute is matched on its own, so a srcset on the same tag
// (gh#250) can never hide or fake it, and a second marked tag of any kind (a preload link, another
// card) is a finding: priority hints only mean something while they stay scarce. The one marked tag must
// also BE the hero: the first <img> inside a.featured. Count, /art/ src and value alone would stay green
// with the hint moved onto a lazy popular tile, leaving the LCP image unhinted; with no a.featured img
// there is no hero to bind it to, which is a finding of its own.
function scanHeroPriority(distDir) {
  const homePath = path.join(distDir, 'index.html');
  if (!fs.existsSync(homePath)) {
    return [{ page: '(home)', kind: 'missing-home', text: 'dist/index.html: not built (hero priority check)' }];
  }
  const html = fs.readFileSync(homePath, 'utf8');
  const marked = [...html.matchAll(/<[a-zA-Z][^>]*>/g)].map((m) => m[0]).filter((tag) => /\sfetchpriority\b/i.test(tag));
  if (marked.length !== 1) {
    return [{
      page: '(home)',
      kind: 'hero-priority-count',
      text: `dist/index.html: ${marked.length} tag(s) carry a fetchpriority attribute, exactly 1 required (the hero art, the page's LCP image)`,
    }];
  }
  const heroCards = homeArtCards(html).filter((c) => c.slot === 'hero');
  if (heroCards.length > 1) {
    return [{
      page: '(home)',
      kind: 'hero-priority-multi-hero',
      text: `dist/index.html: ${heroCards.length} a.featured cards on the page, exactly 1 required — the hint cannot be bound to a hero that is not unique`,
    }];
  }
  const hero = heroCards[0]?.tag;
  if (!hero) {
    return [{
      page: '(home)',
      kind: 'hero-priority-no-hero',
      text: 'dist/index.html: no <img> inside a.featured — the hero art the fetchpriority must sit on is not on the page',
    }];
  }
  const problems = [];
  const tag = marked[0];
  if (!/\sfetchpriority\b/i.test(hero)) {
    problems.push({
      page: '(home)',
      kind: 'hero-priority-target',
      text: `dist/index.html: the one fetchpriority tag is not the hero img inside a.featured — it sits on ${tag.slice(0, 80)}`,
    });
  } else if (!/^<img\b/i.test(tag) || !(attrOf(tag, 'src') || '').startsWith('/art/')) {
    problems.push({
      page: '(home)',
      kind: 'hero-priority-target',
      text: `dist/index.html: the one fetchpriority tag is not an <img> with a /art/ src — ${tag.slice(0, 80)}`,
    });
  }
  if (attrOf(tag, 'fetchpriority') !== 'high') {
    problems.push({
      page: '(home)',
      kind: 'hero-priority-value',
      text: `dist/index.html: the fetchpriority tag reads ${JSON.stringify(attrOf(tag, 'fetchpriority'))}, must be "high"`,
    });
  }
  return problems;
}

// ---- 7. hero and popular-row art carry the density srcset their module declares (gh#250) ----------
// Owned expectation: the manifest's own cardArt and cardArt2x fields. The hero card (a.featured) and
// every popular-row tile (a.tile with data-variant="popular") hold one <img> whose src is /art/<cardArt> of the game its href names;
// it carries srcset "/art/<cardArt> 1x, /art/<cardArt2x> 2x" and both files exist in dist/art/. The
// party shelf (data-variant="shelf") is left out on purpose: its 1x files measured >= 2.70 of their
// painted size at DPR 2, so a 2x candidate there only adds bytes (see docs/verification/evidence/gh250/).
// The expected value is DERIVED from the two fields, never spelled here, so scripts/public-orphan-check.mjs
// keeps the module fields as the only referrers. Density descriptors only: no file width is stored
// anywhere, so a w descriptor or a sizes attribute would be invented. `stats.homeArt` counts the images
// judged, so a markup change that drops them reads as a zero, not a pass. A hero or popular img whose src
// is not its own game's cardArt is a finding, never a skip, and the cards judged are the ones the manifest
// names (featuredGame once, popularGames in order), not the ones the page's selectors happen to find.
function scanHomeArtSrcset(distDir, gameList = games, stats = { homeArt: 0 }) {
  const homePath = path.join(distDir, 'index.html');
  if (!fs.existsSync(homePath)) {
    return [{ page: '(home)', kind: 'missing-home', text: 'dist/index.html: not built (home art srcset check)' }];
  }
  const html = fs.readFileSync(homePath, 'utf8');
  // A card is the game its anchor href names (entryHref in manifest.ts: setup page, else play route, else
  // landing — gh#304), never the game its
  // img src happens to match: an img from another game under this card's anchor must not pass.
  const byHref = new Map(gameList.map((g) => [g.setupRoute ?? g.playRoute ?? `/game/${g.id}/`, g]));
  const problems = [];
  const cards = homeArtCards(html).map((c) => ({ ...c, game: byHref.get(c.href) }));
  const idsOf = (list) => JSON.stringify(list.map((c) => c.game?.id ?? `(href ${c.href})`));
  const heroes = cards.filter((c) => c.slot === 'hero');
  const populars = cards.filter((c) => c.slot === 'popular');
  // The manifest owns which games the hero and the popular row show, and how many.
  if (heroes.length !== 1 || heroes[0].game?.id !== featuredGame.id) {
    problems.push({
      page: '(home)',
      kind: 'home-art-hero-set',
      text: `dist/index.html: the page holds ${heroes.length} a.featured card(s) naming ${idsOf(heroes)}, the manifest's featuredGame is exactly one: ${featuredGame.id}`,
    });
  }
  const wantPopular = popularGames.map((g) => g.id);
  if (JSON.stringify(populars.map((c) => c.game?.id)) !== JSON.stringify(wantPopular)) {
    problems.push({
      page: '(home)',
      kind: 'home-art-popular-set',
      text: `dist/index.html: the page holds ${populars.length} popular tile(s) naming ${idsOf(populars)}, the manifest's popularGames are ${JSON.stringify(wantPopular)}`,
    });
  }
  for (const { slot, tag, game } of cards) {
    if (!game) continue; // an unresolvable href is already a hero-set or popular-set finding above
    const src = tag ? attrOf(tag, 'src') : null;
    const wantSrc = game.cardArt ? `/art/${game.cardArt}` : null;
    if (!wantSrc || src !== wantSrc) {
      problems.push({
        page: '(home)',
        kind: 'home-art-src',
        text: `dist/index.html: ${slot} card for ${game.id} holds an img with src ${JSON.stringify(src)}, the module's cardArt gives ${JSON.stringify(wantSrc)}`,
      });
      continue;
    }
    stats.homeArt += 1;
    const want = `/art/${game.cardArt} 1x, /art/${game.cardArt2x} 2x`;
    if (!game.cardArt2x) {
      problems.push({ page: '(home)', kind: 'home-art-no-2x', text: `dist/index.html: ${slot} ${game.id} declares cardArt but no cardArt2x` });
    } else if (attrOf(tag, 'srcset') !== want) {
      problems.push({
        page: '(home)',
        kind: 'home-art-srcset',
        text: `dist/index.html: ${slot} img ${src} srcset is ${JSON.stringify(attrOf(tag, 'srcset'))}, the module's fields give ${JSON.stringify(want)}`,
      });
    } else if (!fs.existsSync(path.join(distDir, 'art', game.cardArt2x))) {
      problems.push({ page: '(home)', kind: 'home-art-2x-missing', text: `dist/index.html: dist/art/${game.cardArt2x} does not exist — the ${slot} 2x candidate 404s` });
    }
  }
  return problems;
}

// ---- ads: never on a play route; on a game's setup page when the game says ads (gh#304) ----------
// Owned set: the manifest's playRoute and setupRoute values. Issue #13 (amendment 8) puts no ad on the
// play screen, and gh#299 decision 10 puts the event's ads on its setup page only, never on the projected
// screen. An ad slot is any of the markers the site's slots carry today (the .ad-slot / .ad-label class,
// the "ช่องโฆษณา" placeholder) or an AdSense request (adsbygoogle, pagead2), so a real unit that replaces
// the placeholder (gh#29) is still seen. The setup page is the positive control: a marker set that stopped
// matching the site's own slot would leave the play-route half green over nothing, so it reds there.
const AD_MARK = /class="[^"]*\bad-(?:slot|label)\b|ช่องโฆษณา|adsbygoogle|pagead2/;
const pageOf = (route) => `${route.replace(/^\/+|\/+$/g, '')}/index.html`;
function scanAds(distDir, gameList = games) {
  const problems = [];
  for (const g of gameList) {
    if (g.playRoute) {
      const file = path.join(distDir, pageOf(g.playRoute));
      if (fs.existsSync(file) && AD_MARK.test(fs.readFileSync(file, 'utf8'))) {
        problems.push({ page: g.id, kind: 'ad-on-play-route', text: `dist/${pageOf(g.playRoute)}: carries an ad slot — a play route never does (issue #13, gh#299 decision 10)` });
      }
    }
    if (g.setupRoute && g.ads) {
      const file = path.join(distDir, pageOf(g.setupRoute));
      if (!fs.existsSync(file)) {
        problems.push({ page: g.id, kind: 'setup-missing', text: `dist/${pageOf(g.setupRoute)}: not built while the module declares setupRoute` });
      } else if (!AD_MARK.test(fs.readFileSync(file, 'utf8'))) {
        problems.push({ page: g.id, kind: 'setup-ad-missing', text: `dist/${pageOf(g.setupRoute)}: no ad slot while the module declares ads: true — the setup page is where its ads render` });
      }
    }
  }
  return problems;
}

// ---- no empty ad box while ads are off (ADR-0081) ------------------------------------------------
// Off, the only ad markup a built page may carry is AdMarker.astro's bare element, byte for byte: any
// other attribute (a page's scoped-style hash, an inline min-height, a second class) is a box that
// takes space, and the label is the placeholder's text. On, the pages own their slots and this passes.
const AD_MARKER = '<div class="ad-slot" aria-hidden="true"></div>';
function scanEmptyAdBoxes(distDir, adsLive = ADS_LIVE) {
  if (adsLive) return [];
  const problems = [];
  for (const rel of fs.readdirSync(distDir, { recursive: true }).filter((f) => f.endsWith('.html')).sort()) {
    const html = fs.readFileSync(path.join(distDir, rel), 'utf8').replaceAll(AD_MARKER, '');
    if (/class="[^"]*\bad-(?:slot|label|band|rail|billboard)\b|ช่องโฆษณา/.test(html)) {
      problems.push({ page: rel, kind: 'empty-ad-box', text: `dist/${rel}: renders an ad box while ADS_LIVE is off (src/ads.ts, ADR-0081)` });
    }
  }
  return problems;
}

function scanAll(distDir, stats) {
  return [
    ...scanAds(distDir),
    ...scanEmptyAdBoxes(distDir),
    ...scanCategoryFilter(distDir),
    ...scanCopy(distDir),
    ...scanHomeLinks(distDir),
    ...scanPlayRoutes(distDir),
    ...scanCardArt(distDir, games, stats),
    ...scanHeroPriority(distDir),
    ...scanHomeArtSrcset(distDir, games, stats),
  ];
}

// ---------------------------------------------------------------------------------------------
// Selftest: synthetic dist/ trees only, built under os.tmpdir() and torn down after — never a real
// build (this script is read-only against dist/, gh#127's own brief), and never a write into the
// real dist/. Category copy/games come off the real, owned manifest/categories data imported above,
// so "known-good" is checked against the shape those files actually declare today.
// The art tag a correct build renders for a game that declares cardArt (the scan reads attributes in
// any order), and what a correct card holds: that tag first when the game declares art, then the h3.
const artOf = (gameList, id) => gameList.find((g) => g.id === id)?.cardArt;
const artTag = (file, { loading = 'lazy', src = `/art/${file}` } = {}) =>
  `<img class="game-card-art" src="${src}" alt="" loading="${loading}" decoding="async" data-x>`;
const goodCardInner = (gameList) => (id) => (artOf(gameList, id) ? artTag(artOf(gameList, id)) : '') + '<h3 data-x>t</h3>';

function categoryPageHtml({ gameIds, h1, lead, intro }, cardInner) {
  // The card carries a second class token (gh#288's .ui-press), as the built page does: a matcher keyed
  // on the whole attribute value reads every real card as absent.
  const cards = gameIds.map((id) => `<a class="game-card ui-press" href="/game/${id}/" data-x>${cardInner(id)}</a>`).join('');
  return (
    `<html><body><main><header class="cat-head"><div class="cat-head-inner"><div class="cat-head-copy">` +
    `<h1 data-x>${h1}</h1><p class="lead" data-x>${lead}</p></div>` +
    `<p class="intro-card" data-x>${intro}</p></div></header>` +
    `<div class="body-grid"><div class="col"><section><h2 class="kicker">games</h2>` +
    `<div class="cards-grid">${cards}</div></section>` +
    `<section><h2 class="kicker">cross</h2><div class="cross-grid"></div></section>` +
    `</div></div></main></body></html>`
  );
}

// The home page a correct build renders: the category links, the hero art (eager, the one tag carrying
// fetchpriority, with its density srcset) for the manifest's featuredGame, a popular tile with theirs for
// each of popularGames, and a plain lazy shelf tile with no srcset for every other art game.
const srcsetOf = (g) => `/art/${g.cardArt} 1x, /art/${g.cardArt2x} 2x`;
function homePageHtml(slugs, gameList = games) {
  const links = slugs.map((s) => `<a href="/c/${s}/" class="chrome-pill">x</a>`).join('');
  const hrefOf = (g) => g.setupRoute ?? g.playRoute ?? `/game/${g.id}/`;
  const art = (g, extra = '') => `<img src="/art/${g.cardArt}" srcset="${srcsetOf(g)}" alt=""${extra}>`;
  const hero = `<a class="featured" href="${hrefOf(featuredGame)}">${art(featuredGame, ' width="361" height="320" fetchpriority="high"')}</a>`;
  const popular = popularGames
    .map((g) => `<a class="tile" data-variant="popular" href="${hrefOf(g)}">${art(g, ' loading="lazy"')}</a>`)
    .join('');
  const taken = new Set([featuredGame.id, ...popularGames.map((g) => g.id)]);
  const shelf = gameList
    .filter((g) => g.cardArt && !taken.has(g.id))
    .map((g) => `<a class="tile" data-variant="shelf" href="${hrefOf(g)}"><img src="/art/${g.cardArt}" alt="" loading="lazy"></a>`)
    .join('');
  return `<html><body>${links}${hero}${popular}${shelf}</body></html>`;
}

function buildFixtureDist(
  root,
  categoryData,
  homeSlugs = categorySlugs,
  { gameList = games, cardInner = goodCardInner(gameList), home = (slugs) => homePageHtml(slugs, gameList) } = {},
) {
  for (const [slug, data] of Object.entries(categoryData)) {
    const dir = path.join(root, 'c', slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), categoryPageHtml(data, cardInner));
  }
  // gh#304: the legs vary the first two categories only; every later one gets its known-good page, so a
  // third category does not red every leg for a page the leg never meant to omit.
  for (const slug of categorySlugs.slice(2).filter((s) => !(s in categoryData))) {
    const dir = path.join(root, 'c', slug);
    fs.mkdirSync(dir, { recursive: true });
    const gameIds = gameList.filter((g) => g.category === slug).map((g) => g.id);
    fs.writeFileSync(path.join(dir, 'index.html'), categoryPageHtml({ gameIds, h1: categories[slug].label, lead: categories[slug].whenToUse, intro: categories[slug].intro }, cardInner));
  }
  // Every declared card art gets a stub file, so the known-good fixture stays green under
  // scanCardArt — the calibrated file-missing red deletes one of these.
  for (const g of gameList) {
    if (!g.cardArt) continue;
    fs.mkdirSync(path.join(root, 'art'), { recursive: true });
    fs.writeFileSync(path.join(root, 'art', g.cardArt), '');
    if (g.cardArt2x) fs.writeFileSync(path.join(root, 'art', g.cardArt2x), '');
  }
  fs.writeFileSync(path.join(root, 'index.html'), home(homeSlugs));
  // Every declared play route gets a stub page, so the known-good fixture stays green under
  // scanPlayRoutes with the REAL manifest — the calibrated red deletes one of these.
  for (const g of games) {
    if (!g.playRoute) continue;
    const dir = path.join(root, 'game', g.id, 'play');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), `<html><title>${g.seo.title}</title></html>`);
  }
  // gh#304: every setup page, with the site's ad slot when its game says ads.
  for (const g of games) {
    if (!g.setupRoute) continue;
    fs.mkdirSync(path.join(root, pageOf(g.setupRoute), '..'), { recursive: true });
    fs.writeFileSync(path.join(root, pageOf(g.setupRoute)), g.ads ? `<html>${AD_MARKER}</html>` : '<html></html>');
  }
}

function selftest() {
  if (categorySlugs.length < 2) {
    throw new Error('selftest needs >=2 categories in src/games/categories.ts to exercise the cross-page checks');
  }
  const [slugA, slugB] = categorySlugs;
  const gamesA = games.filter((g) => g.category === slugA).map((g) => g.id);
  const gamesB = games.filter((g) => g.category === slugB).map((g) => g.id);
  if (gamesA.length === 0 || gamesB.length === 0) {
    throw new Error('selftest needs at least one manifest game in each of the first two categories');
  }
  const copyOf = (slug, gameIds) => ({ gameIds, h1: categories[slug].label, lead: categories[slug].whenToUse, intro: categories[slug].intro });

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'landing-claims-'));
  const reset = () => {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
  };
  try {
    // known-good: guards against a selftest that always fails.
    buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) });
    const good = scanAll(tmp);
    assert.deepEqual(good, [], `known-good fixture must report zero problems, got:\n${good.map((p) => p.text).join('\n')}`);
    console.log('PASS known-good: two distinct category pages, own manifest games, all home links resolve');
    reset();

    // calibration 1: the route filter widens — slugA's page also lists one of slugB's games.
    buildFixtureDist(tmp, { [slugA]: copyOf(slugA, [...gamesA, gamesB[0]]), [slugB]: copyOf(slugB, gamesB) });
    const widened = scanAll(tmp).filter((p) => p.kind === 'filter-widened');
    assert.equal(widened.length, 1, `expected exactly one filter-widened problem, got ${widened.length}`);
    console.log(`PASS calibrated red — category filter widened: ${widened[0].text}`);
    reset();

    // calibration 2: two category pages ship the same copy.
    buildFixtureDist(tmp, {
      [slugA]: { gameIds: gamesA, h1: 'เหมือนกัน', lead: 'เหมือนกัน', intro: 'เหมือนกัน' },
      [slugB]: { gameIds: gamesB, h1: 'เหมือนกัน', lead: 'เหมือนกัน', intro: 'เหมือนกัน' },
    });
    const duped = scanAll(tmp).filter((p) => p.kind === 'duplicate-copy');
    assert.equal(duped.length, 1, `expected exactly one duplicate-copy problem, got ${duped.length}`);
    console.log(`PASS calibrated red — duplicate copy: ${duped[0].text}`);
    reset();

    // calibration 3: home page carries no link at all to slugB (a marker never even shipped).
    // Every other category stays linked (gh#304: a third category is not part of this leg's question).
    buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) }, categorySlugs.filter((s) => s !== slugB));
    const unlinked = scanAll(tmp).filter((p) => p.kind === 'unlinked');
    assert.equal(unlinked.length, 1, `expected exactly one unlinked problem, got ${unlinked.length}`);
    console.log(`PASS calibrated red — home page missing a category link: ${unlinked[0].text}`);
    reset();

    // calibration 4: home links to slugB, but slugB's page was never built — a link with no
    // resolvable target, the exact "marker with no link behind it" failure gh#127 names.
    buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA) }, categorySlugs);
    const unresolvable = scanAll(tmp).filter((p) => p.kind === 'unresolvable');
    assert.equal(unresolvable.length, 1, `expected exactly one unresolvable problem, got ${unresolvable.length}`);
    console.log(`PASS calibrated red — home links to an unbuilt category page: ${unresolvable[0].text}`);
    reset();

    // calibration 5: a module declares playRoute but the play page was never built — the exact
    // green-build-404-cards hole the REFUTE named; skipped only while no manifest game has one.
    const withRoute = games.find((g) => g.playRoute);
    if (withRoute) {
      buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) });
      fs.rmSync(path.join(tmp, 'game', withRoute.id, 'play', 'index.html'));
      const missing = scanAll(tmp).filter((p) => p.kind === 'play-route-missing');
      assert.equal(missing.length, 1, `expected exactly one play-route-missing problem, got ${missing.length}`);
      console.log(`PASS calibrated red — declared playRoute with no built page: ${missing[0].text}`);
      reset();
    }

    // calibration 5a: a play route that is the game's only URL ships a title other than seo.title, or
    // ships none. The setup-page game beside it carries its own title and must stay out of the problems.
    {
      const only = games.find((g) => g.playRoute && !g.setupRoute);
      const staged = games.find((g) => g.playRoute && g.setupRoute);
      for (const head of [`<title>${only.names.th}</title>`, '']) {
        buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) });
        fs.writeFileSync(path.join(tmp, pageOf(only.playRoute)), `<html>${head}</html>`);
        if (staged) fs.writeFileSync(path.join(tmp, pageOf(staged.playRoute)), '<html><title>stage</title></html>');
        const wrong = scanAll(tmp);
        assert.deepEqual(wrong.map((p) => [p.page, p.kind]), [[only.id, 'play-route-title']], `a wrong play-route title must be the one problem, got ${JSON.stringify(wrong)}`);
        console.log(`PASS calibrated red — play-route title: ${wrong[0].text}`);
        reset();
      }
    }

    // calibration 5c (ADR-0081): each way a box can come back while ads are off, one per attribute that
    // gives it space or text, beside the bare marker that must stay green; and none of them reds when on.
    {
      buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) });
      const page = path.join(tmp, 'tool', 'x', 'index.html');
      fs.mkdirSync(path.dirname(page), { recursive: true });
      fs.writeFileSync(page, `<html>${AD_MARKER}</html>`);
      assert.deepEqual(scanEmptyAdBoxes(tmp, false), [], 'the bare marker must stay green while ads are off');
      const boxes = [
        '<div class="ad-slot" aria-hidden="true" data-astro-cid-x></div>',
        '<div class="ad-slot" aria-hidden="true" style="min-height: 250px;"></div>',
        '<div class="ad-band" data-astro-cid-x></div>',
        '<p>ช่องโฆษณา</p>',
      ];
      for (const box of boxes) {
        fs.writeFileSync(page, `<html>${AD_MARKER}${box}</html>`);
        assert.deepEqual(scanEmptyAdBoxes(tmp, false).map((p) => p.kind), ['empty-ad-box'], `must red while ads are off: ${box}`);
        assert.deepEqual(scanEmptyAdBoxes(tmp, true), [], `must pass while ads are on: ${box}`);
      }
      console.log(`PASS calibrated red — ${boxes.length} forms of an empty ad box while ads are off, bare marker green`);
      reset();
    }

    // calibration 5b (gh#304): an ad slot on a play route, and a setup page that lost its ad slot.
    {
      const routed = games.find((g) => g.setupRoute && g.ads) ?? games.find((g) => g.playRoute);
      buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) });
      fs.writeFileSync(path.join(tmp, pageOf(routed.playRoute)), `<html><title>${routed.seo.title}</title>${AD_MARKER}</html>`);
      const onPlay = scanAll(tmp);
      assert.deepEqual(onPlay.map((p) => p.kind), ['ad-on-play-route'], `an ad on a play route must be the one problem, got ${JSON.stringify(onPlay)}`);
      console.log(`PASS calibrated red — ad slot on a play route: ${onPlay[0].text}`);
      reset();
      const setup = games.find((g) => g.setupRoute && g.ads);
      if (setup) {
        buildFixtureDist(tmp, { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) });
        fs.writeFileSync(path.join(tmp, pageOf(setup.setupRoute)), '<html><main>no slot</main></html>');
        const noAd = scanAll(tmp);
        assert.deepEqual(noAd.map((p) => p.kind), ['setup-ad-missing'], `a setup page without its slot must be the one problem, got ${JSON.stringify(noAd)}`);
        console.log(`PASS calibrated red — setup page lost its ad slot: ${noAd[0].text}`);
        reset();
      } else {
        console.log('SKIP calibration 5b second half — no game declares a setupRoute with ads');
      }
    }

    // calibrations 6-12: card art (gh#241). Run on a game list that declares art on exactly one
    // game — the first real declaring game if the manifest has one, else a stand-in — and strips it
    // from every other game, so this scan is calibrated whatever the manifest holds today (gh#242
    // gave every party game art, which left no bare card to calibrate against). Each red must be the
    // ONLY problem the scan reports, so none can pass by reddening for a different reason.
    const artPick = games.find((g) => g.cardArt) ?? games.find((g) => g.category === slugA);
    const artList = games.map((g) =>
      g.id === artPick.id ? { ...g, cardArt: g.cardArt ?? 'selftest-card-art.webp' } : { ...g, cardArt: undefined },
    );
    const artFile = artList.find((g) => g.id === artPick.id).cardArt;
    const bare = artList.find((g) => !g.cardArt && (g.category === slugA || g.category === slugB));
    if (artList.filter((g) => g.cardArt).length !== 1 || !bare) {
      throw new Error('selftest needs a game list with exactly one cardArt game and one game without, across the first two categories');
    }
    const both = { [slugA]: copyOf(slugA, gamesA), [slugB]: copyOf(slugB, gamesB) };
    const goodArt = goodCardInner(artList);
    const artStats = { withArt: 0, withoutArt: 0 };
    buildFixtureDist(tmp, both, categorySlugs, { gameList: artList });
    const artGood = scanCardArt(tmp, artList, artStats);
    assert.deepEqual(artGood, [], `known-good card art must report zero problems, got:\n${artGood.map((p) => p.text).join('\n')}`);
    assert.equal(artStats.withArt, 1, `known-good card art: the scan must COUNT the one art card it saw, got ${artStats.withArt}`);
    // Every category page is built (the first two by the leg, the rest by buildFixtureDist, gh#304), so
    // every manifest game's card is counted.
    const cardsBuilt = categorySlugs.reduce((n, slug) => n + games.filter((g) => g.category === slug).length, 0);
    assert.equal(artStats.withoutArt, cardsBuilt - 1, 'known-good card art: every other card must be counted as carrying none');
    console.log(`PASS known-good card art: ${artPick.id} carries its one declared img, ${artStats.withoutArt} other card(s) carry none`);
    reset();

    const artReds = [
      ['card-art-missing', (id) => (id === artPick.id ? '<h3 data-x>t</h3>' : goodArt(id))],
      ['card-art-duplicated', (id) => (id === artPick.id ? artTag(artFile) + goodArt(id) : goodArt(id))],
      ['card-art-unexpected', (id) => (id === bare.id ? artTag('selftest-stray.webp') + goodArt(id) : goodArt(id))],
      ['card-art-src', (id) => (id === artPick.id ? artTag(artFile, { src: '/art/selftest-wrong.webp' }) + '<h3 data-x>t</h3>' : goodArt(id))],
      ['card-art-eager', (id) => (id === artPick.id ? artTag(artFile, { loading: 'eager' }) + '<h3 data-x>t</h3>' : goodArt(id))],
      ['card-art-position', (id) => (id === artPick.id ? '<h3 data-x>t</h3>' + artTag(artFile) : goodArt(id))],
    ];
    for (const [kind, cardInner] of artReds) {
      buildFixtureDist(tmp, both, categorySlugs, { gameList: artList, cardInner });
      const found = scanCardArt(tmp, artList);
      assert.equal(found.length, 1, `${kind}: expected exactly one problem, got ${found.length}:\n${found.map((p) => p.text).join('\n')}`);
      assert.equal(found[0].kind, kind, `${kind}: the one problem must be ${kind}, got ${found[0].kind}`);
      console.log(`PASS calibrated red — ${kind}: ${found[0].text}`);
      reset();
    }

    buildFixtureDist(tmp, both, categorySlugs, { gameList: artList });
    fs.rmSync(path.join(tmp, 'art', artFile));
    const fileGone = scanCardArt(tmp, artList);
    assert.equal(fileGone.length, 1, `card-art-file-missing: expected exactly one problem, got ${fileGone.length}`);
    assert.equal(fileGone[0].kind, 'card-art-file-missing', `card-art-file-missing: got ${fileGone[0].kind}`);
    console.log(`PASS calibrated red — card-art-file-missing: ${fileGone[0].text}`);
    reset();

    // calibrations 13-18: the hero's fetchpriority (gh#249). Each red is the ONLY problem scanHeroPriority
    // reports. The planted-second and planted-zero cases are the two ways the "exactly one" rule breaks.
    const homeArtGames = games.filter((g) => g.cardArt);
    if (homeArtGames.length < 2) throw new Error('selftest needs >=2 manifest games declaring cardArt to plant a second fetchpriority');
    const goodHome = homePageHtml(categorySlugs);
    const heroReds = [
      ['hero-priority-count', 'planted second fetchpriority on another art img', goodHome.replace(/loading="lazy"/, 'loading="lazy" fetchpriority="high"')],
      ['hero-priority-count', 'planted zero fetchpriority', goodHome.replace(' fetchpriority="high"', '')],
      ['hero-priority-count', 'a preload link carries a second fetchpriority', goodHome.replace('<body>', '<body><link rel="preload" as="image" href="/art/x.webp" fetchpriority="high">')],
      ['hero-priority-target', 'the one fetchpriority sits on a non-art img', goodHome.replace(/(<a class="featured" href="[^"]*"><img src=")\/art\//, '$1/not-art/')],
      ['hero-priority-target', 'the one fetchpriority sits on a non-img tag', goodHome.replace(/<img([^>]*) fetchpriority="high">/, '<img$1><div fetchpriority="high"></div>')],
      ['hero-priority-value', 'fetchpriority reads low', goodHome.replace('fetchpriority="high"', 'fetchpriority="low"')],
      // The hint moved off the hero onto the first popular tile's lazy img: count 1, /art/ src, value high.
      ['hero-priority-target', 'the one fetchpriority moved to a popular tile, the hero unmarked', goodHome.replace(' fetchpriority="high"', '').replace('loading="lazy"', 'loading="lazy" fetchpriority="high"')],
      ['hero-priority-multi-hero', 'a second a.featured card on the page', goodHome.replace(/<a class="featured"[^>]*>.*?<\/a>/, (m) => m + m.replace(' fetchpriority="high"', ''))],
      ['hero-priority-no-hero', 'no a.featured on the page, one fetchpriority left on a tile', goodHome.replace('<a class="featured"', '<a class="not-featured"')],
    ];
    for (const [kind, what, html] of heroReds) {
      assert.notEqual(html, goodHome, `${kind} (${what}): the planting did not change the fixture`);
      buildFixtureDist(tmp, both, categorySlugs, { home: () => html });
      const found = scanHeroPriority(tmp);
      assert.equal(found.length, 1, `${kind} (${what}): expected exactly one problem, got ${found.length}:\n${found.map((p) => p.text).join('\n')}`);
      assert.equal(found[0].kind, kind, `${kind} (${what}): the one problem must be ${kind}, got ${found[0].kind}`);
      console.log(`PASS calibrated red — ${kind} (${what}): ${found[0].text}`);
      reset();
    }
    // A srcset on the marked img is the shape the build ships; the attribute must still be found.
    buildFixtureDist(tmp, both, categorySlugs);
    assert.deepEqual(scanHeroPriority(tmp), [], 'known-good hero: one fetchpriority on the /art/ img that also carries a srcset must be green');
    console.log('PASS known-good hero: exactly one fetchpriority, on an /art/ img that carries a srcset');
    reset();

    // calibrations 19-28: the density srcset on the hero and popular-row art (gh#250). Each red is the
    // ONLY problem the scan reports, once for a hero img and once for a popular img. The party shelf
    // carries no srcset in the known-good fixture and must stay green.
    if (homeArtGames.length < popularGames.length + 2) throw new Error('selftest needs a hero, the popular tiles and at least one shelf tile');
    const judgedGood = 1 + popularGames.length;
    buildFixtureDist(tmp, both, categorySlugs);
    const goodStats = { homeArt: 0 };
    assert.deepEqual(scanHomeArtSrcset(tmp, games, goodStats), [], 'known-good home art: hero and popular srcset present, shelf with none, must be green');
    assert.equal(goodStats.homeArt, judgedGood, `known-good home art: the scan must judge the hero and the ${popularGames.length} popular imgs only, got ${goodStats.homeArt}`);
    console.log(`PASS known-good home art: ${goodStats.homeArt} img(s) judged (hero + popular), shelf tiles carry no srcset and are not judged`);
    reset();

    const slots = { hero: '<a class="featured"', popular: '<a class="tile" data-variant="popular"' };
    const plantIn = (slot, how) => {
      const pre = slots[slot];
      const open = `(${pre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}[^>]*><img[^>]*?`;
      if (how === 'drop') return goodHome.replace(new RegExp(`${open}) srcset="[^"]*"`), '$1');
      if (how === 'w') return goodHome.replace(new RegExp(`${open} srcset="[^"]*?) 2x"`), '$1 722w"');
      return goodHome.replace(new RegExp(`${open} srcset="[^"]*?)(-2x\\.webp)`), '$1x$2');
    };
    const srcsetReds = [];
    for (const slot of Object.keys(slots)) {
      srcsetReds.push(['home-art-srcset', `${slot}: srcset dropped`, plantIn(slot, 'drop')]);
      srcsetReds.push(['home-art-srcset', `${slot}: w descriptor instead of density`, plantIn(slot, 'w')]);
      srcsetReds.push(['home-art-srcset', `${slot}: 2x candidate names another file`, plantIn(slot, 'other')]);
    }
    for (const [kind, what, html] of srcsetReds) {
      assert.notEqual(html, goodHome, `${kind} (${what}): the planting did not change the fixture`);
      buildFixtureDist(tmp, both, categorySlugs, { home: () => html });
      const stats2 = { homeArt: 0 };
      const found = scanHomeArtSrcset(tmp, games, stats2);
      assert.equal(found.length, 1, `${kind} (${what}): expected exactly one problem, got ${found.length}:\n${found.map((p) => p.text).join('\n')}`);
      assert.equal(found[0].kind, kind, `${kind} (${what}): the one problem must be ${kind}, got ${found[0].kind}`);
      assert.equal(stats2.homeArt, judgedGood, `${kind} (${what}): the scan must judge every hero and popular img`);
      console.log(`PASS calibrated red — ${kind} (${what}): ${found[0].text}`);
      reset();
    }
    // The shelf is not judged: a srcset planted on a shelf tile that names nothing real changes no verdict.
    const shelfPlanted = goodHome.replace(/(data-variant="shelf"[^>]*><img src="[^"]*")/, '$1 srcset="/art/bogus.webp 1x"');
    assert.notEqual(shelfPlanted, goodHome, 'shelf planting did not change the fixture');
    buildFixtureDist(tmp, both, categorySlugs, { home: () => shelfPlanted });
    assert.deepEqual(scanHomeArtSrcset(tmp), [], 'a shelf tile is outside this scan: its markup must not change the verdict');
    console.log('PASS shelf tiles are outside the srcset scan (planted shelf srcset, no finding)');
    reset();
    // A hero or popular img whose src is no manifest cardArt is a finding, never a skipped card. Each red is the
    // ONLY problem reported, and the scan must judge every other hero and popular img.
    const heroGame = featuredGame;
    const popGame = popularGames[0];
    const heroCard = goodHome.match(/<a class="featured"[^>]*>.*?<\/a>/)[0];
    const heroImgOf = (g) => `<img src="/art/${g.cardArt}" srcset="${srcsetOf(g)}" alt="" width="361" height="320" fetchpriority="high">`;
    const popRe = /<a class="tile" data-variant="popular"[^>]*>.*?<\/a>/;
    const srcReds = [
      ['home-art-src', 'hero src is the 2x file with no srcset', goodHome.replace(`src="/art/${heroGame.cardArt}" srcset="${srcsetOf(heroGame)}"`, `src="/art/${heroGame.cardArt2x}"`), judgedGood - 1],
      ['home-art-src', 'popular src is the 2x file with no srcset', goodHome.replace(`src="/art/${popGame.cardArt}" srcset="${srcsetOf(popGame)}"`, `src="/art/${popGame.cardArt2x}"`), judgedGood - 1],
      ['home-art-src', 'hero card holds no img', goodHome.replace(/(<a class="featured"[^>]*>)<img[^>]*>/, '$1'), judgedGood - 1],
      // Another game's img, src and srcset both self-consistent, under this card's anchor.
      ['home-art-src', "hero anchor holds another game's img with its own src and srcset", goodHome.replace(heroCard, heroCard.replace(/<img[^>]*>/, heroImgOf(popGame))), judgedGood - 1],
      ['home-art-src', "popular anchor holds the hero game's img with its own src and srcset", goodHome.replace(/(<a class="tile" data-variant="popular"[^>]*>)<img[^>]*>/, `$1${heroImgOf(heroGame).replace(' fetchpriority="high"', '')}`), judgedGood - 1],
      ['home-art-popular-set', 'hero anchor never closed, the popular tile after it swallowed', goodHome.replace(/(<a class="featured"[^>]*><img[^>]*>)<\/a>/, '$1'), judgedGood - 1],
      // The reviewer's mutants: the template's own selectors stop matching, or match twice.
      ['home-art-popular-set', 'data-variant renamed on every popular tile', goodHome.replaceAll('data-variant="popular"', 'data-variant="pop"'), 1],
      ['home-art-popular-set', 'every popular tile deleted', goodHome.replace(new RegExp(popRe.source, 'g'), ''), 1],
      ['home-art-popular-set', 'one popular tile deleted', goodHome.replace(popRe, ''), judgedGood - 1],
      ['home-art-popular-set', 'the first popular tile is the hero game, anchor and img alike', goodHome.replace(popRe, `<a class="tile" data-variant="popular" href="${featuredGame.setupRoute ?? featuredGame.playRoute ?? `/game/${featuredGame.id}/`}">${heroImgOf(heroGame).replace(' fetchpriority="high"', '')}</a>`), judgedGood],
      ['home-art-hero-set', 'a second a.featured card', goodHome.replace(heroCard, heroCard + heroCard.replace(' fetchpriority="high"', '')), judgedGood + 1],
      ['home-art-hero-set', 'the hero card renamed away from a.featured', goodHome.replace('<a class="featured"', '<a class="hero"'), judgedGood - 1],
    ];
    for (const [kind, what, html, wantJudged] of srcReds) {
      assert.notEqual(html, goodHome, `${kind} (${what}): the planting did not change the fixture`);
      buildFixtureDist(tmp, both, categorySlugs, { home: () => html });
      const stats4 = { homeArt: 0 };
      const found = scanHomeArtSrcset(tmp, games, stats4);
      assert.equal(found.length, 1, `${kind} (${what}): expected exactly one problem, got ${found.length}:\n${found.map((p) => p.text).join('\n')}`);
      assert.equal(found[0].kind, kind, `${kind} (${what}): the one problem must be ${kind}, got ${found[0].kind}`);
      assert.equal(stats4.homeArt, wantJudged, `${kind} (${what}): the scan must judge the ${wantJudged} img(s) it can read, got ${stats4.homeArt}`);
      console.log(`PASS calibrated red — ${kind} (${what}): ${found[0].text}`);
      reset();
    }
    for (const [slot, game] of [['hero', featuredGame], ['popular', popularGames[0]]]) {
      buildFixtureDist(tmp, both, categorySlugs);
      fs.rmSync(path.join(tmp, 'art', game.cardArt2x));
      const gone2x = scanHomeArtSrcset(tmp);
      assert.equal(gone2x.length, 1, `home-art-2x-missing (${slot}): expected exactly one problem, got ${gone2x.length}`);
      assert.equal(gone2x[0].kind, 'home-art-2x-missing', `got ${gone2x[0].kind}`);
      console.log(`PASS calibrated red — home-art-2x-missing (${slot}): ${gone2x[0].text}`);
      reset();
    }
    // Every hero and popular card gone: the manifest still names them, so both sets are findings, and nothing is judged.
    buildFixtureDist(tmp, both, categorySlugs, { home: (slugs) => homePageHtml(slugs).replace(/<a class="featured".*$/, '</body></html>') });
    const stats3 = { homeArt: 0 };
    const none = scanHomeArtSrcset(tmp, games, stats3);
    assert.equal(stats3.homeArt, 0, 'a home page with no art img must count zero judged images');
    assert.deepEqual(none.map((p) => p.kind).sort(), ['home-art-hero-set', 'home-art-popular-set'], `a home page with no hero or popular card: got ${none.map((p) => p.kind)}`);
    console.log(`PASS calibrated red — no hero and no popular card: ${none.map((p) => p.kind).join(', ')}`);
    reset();
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

const args = process.argv.slice(2);
if (args.includes('--selftest')) {
  selftest();
} else {
  const distFlagIdx = args.indexOf('--dist');
  const distDir = distFlagIdx !== -1 ? path.resolve(args[distFlagIdx + 1]) : path.join(repoRoot, 'dist');
  if (!fs.existsSync(distDir)) {
    console.error(`::error::scripts/landing-claims-check.mjs: ${distDir} not found — build before running this gate`);
    process.exit(1);
  }
  const stats = { withArt: 0, withoutArt: 0, homeArt: 0 };
  const problems = scanAll(distDir, stats);
  if (problems.length > 0) {
    console.error(problems.map((p) => p.text).join('\n'));
    console.error(`\n${problems.length} landing-claims problem(s) across dist/c/*/ and dist/index.html.`);
    process.exit(1);
  }
  console.log(
    `OK — all ${categorySlugs.length} dist/c/*/ page(s): route filter scoped to the manifest, copy distinct page-to-page, ` +
      'and dist/index.html carries a resolvable link to every one of them. Card art: ' +
      `${stats.withArt} card(s) carry their declared img.game-card-art, ${stats.withoutArt} card(s) declare none and carry none. ` +
      `Home: one fetchpriority, on the hero art; ${stats.homeArt} hero and popular art img(s) carry their module's density srcset.`,
  );
}
