# ADR-0081 — Ad slots render only while ads are live

Date: 2026-12-22 · Status: accepted · Owner pick in chat, 2026-12-22 ("Hide them") ·
Narrows: [ADR-0004](0004-tools-come-before-more-games.md) and [ADR-0037](0037-no-slot-on-the-play-screen-was-never-no-slot-on-the-page.md) (the reserved height), and the owner ruling of 2026-10-04 on gh#244 that the home page draws one slot ·
Departs from the canvas ([ADR-0033](0033-a-design-value-not-in-the-canvas-is-drift.md)) while ads are off · Relates: gh#29

## Context

Every page with an ad position drew an empty dashed box, most of them labelled "ช่องโฆษณา", to hold the
space for a unit. No unit exists: there is no AdSense account and no ad code (gh#29), and the account
waits on the domain (gh#9). Visitors saw the boxes on the live site. At 375x812 the box on
`/c/party/` ran from 434px to 689px and left the first game card at the bottom edge of the screen
(read on the live site, 2026-12-22, `getBoundingClientRect` in the page).

The reserved height exists so that a real unit never moves the page when it loads. With no unit to
load, it protects nothing.

## Decision

1. **One switch.** `ADS_LIVE` in `src/ads.ts` decides for every page. It is off.
2. **Off:** no box and no label. A slot's place is held by `AdMarker.astro`, an unstyled empty element
   that keeps the `ad-slot` class. The two category-page slots have no marker, because no probe
   measures from them.
3. **The category list takes the full 1280px row while the rail is gone.** An empty 300px column beside
   it would read as a fault. This width is not on the canvas; it is this ADR's departure.
4. **On:** every page renders the slot it had, at the height it had. Nothing about the reserved
   heights changes, so ADR-0004, ADR-0024 and ADR-0037 apply again in full.
5. **The switch turns on in the same commit that adds the ad code**, never before it.

## Why the marker stays

`ad-reflow-first-list-load-probe.mjs`, `live-region-floor-probe.mjs` and the home page probe measure
from the `.ad-slot` element. The first proves that nothing below a tool moves when names load. That
hazard does not depend on an ad, and a page without the element would leave the probe with nothing to
measure.

## What checks it

- `scripts/landing-claims-check.mjs`: while the switch is off, no built page carries the label or an
  `ad-slot` element other than the bare marker.
- `scripts/home-page-probe.mjs` and `scripts/category-pop-probe.mjs` read the same switch. Off, they
  require a zero height and no billboard or rail. On, they require the canvas heights.

## The fact that would change this

AdSense approves the site and a publisher ID exists. Then decision 5 applies.
