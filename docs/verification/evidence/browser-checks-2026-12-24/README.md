# Two browser checks: missing fireworks, and walks that ended early (2026-12-24)

Both rows come from `SESSION-HANDOFF.md` S2026-12-22#1. One Mac, software WebGL (SwiftShader). No bound that
existed before this change moved.

## 1. `webgl-pixels` now reds when the firework bursts are missing

**Fault.** With both burst `uAlpha` uniforms in the prize-fireworks renderer multiplied by 0, the row passed.
The countdown numeral is gold too, and it filled the sampling window before the first burst at 10.6s.

**Fix.** `prize-fireworks` and `prize-draw` carry a second colour family, `firework bursts` (pink, 330 +/- 30
deg, 1800 px). The window stays open until every family has met its bound, or for 20s.

| Build | Lane runs on the final code | Result | Burst pixels |
|---|---|---|---|
| real | 3 | exit 0, 3 of 3 | 2037 to 5622 (it stops once past 1800) |
| both bursts off | 2 | exit 1, `[firework bursts]` named on both routes | 116 to 230 (rocket fins; 232 at most over all eight runs) |

- Bound: a third of the lowest whole-window peak on the real build, 5562 px. Rows: `webgl-bursts.tsv`
  (`peak` = seeding with no reachable bound; `r1`, `r2`, `r3` = the code before, between and after the two
  review rounds; `r3` is the final code).
- One healthy seeding run read 0 burst pixels on `prize-draw`: the page got no animation frame for about 15s
  and the round, which runs on the wall clock, came back after its bursts. Such a read is now UNMEASURED, with
  one retry on a new reveal. A second starved read still fails the lane, and nothing the hold, the policy or a
  collapsed buffer refuses is ever retried.
- One seeding run of the silenced build is void (its port was still held) and has no row.

## 2. `play-screen-fit` no longer ends its walk on a stalled page

**Fault, reproduced.** A 1s main-thread stall starting just after every press took the old walk from 219
screens to 108 over the same 66 rows, with no red. A stall *inside* the click handler does not show the fault:
the click's own reply waits for it (219 and 219).

**Fix.** A locked button is waited for (5s cap). The step count is decided in the same task as the click. A
screen that replaced the measured one is measured before it is pressed. The beat after a press runs on the
page's clock. A walk that ends on locked buttons prints it.

| 66 rows | No stall | 1s stall |
|---|---|---|
| Old walk | 219 | 108 |
| New walk | 241 | 240 |

Per row: `fit-screens.tsv`. No row lost a screen without the stall. With it, three kinds of row differ:

- `croc-bite` and `pinocchio-luck` draw at random: 4 to 7 screens in both conditions over three repeats.
- `wire-snip-panic` reads 7 without the stall and 6 with it, every time; `zero-trigger` reads 4 without, and 3
  or 6 with it. The press-by-press traces show timed screens (for example a "system locked 1.0s" card) that
  start and end inside the frozen second, so the walk is never shown them.
- `cannon-flag` 320x568 read 2 instead of 3 once, with 22 browsers running at the same time. Six repeats on
  their own gave 3 at every size. Cause not found.

The new walk also reaches screens the old one never did (`dice-loser`, `wire-snip-panic`). No row's
worst overflow grew without the stall. Under it, `pinocchio-luck` 320x568 has read 8px, the gate's tolerance.

## Review

Two independent rounds (Codex `gpt-6.3-astra`), seven findings each, all shown by a run. Round 1: fixed, except
no-stall parity, which was a requirement worded too tightly (screens behind a locked button are the point).
Round 2: six fixed and re-checked with the reviewer's own replays; there was no third round. One accepted:

- A button that renames itself more than 700ms after each press is taken for a new screen each time, so the
  walk can spend its presses on it. The old walk did the same whenever the rename came sooner. None of the 66
  rows does it.

## Not covered

- One machine. A CI runner's fonts and speed can move both sets of numbers.
- `prize-fireworks` final mode: the lane does not drive its bursts.
- A stall longer than 1s, or one that starts at another moment.
