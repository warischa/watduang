# gh#321 — word-bank cross-lineage review, 2026-11-19

Review protocol per the owner ruling of 2026-11-19 on #311: spelling-level attributes are re-derived by the test oracle (`bank-oracle.test.mjs`, #320); judged attributes go through two independent model reviewers of different lineage; the owner reviews the disagreement list plus a sample.

## What was reviewed

The full bank as authored on 2026-11-19: Thai 481 words, English 442 words, all `review: 'pending'`. Each reviewer judged every row for: syllables, คำเป็น/คำตาย (Thai) or word type (English), pool fit, spelling, and safety — including "unflattering or embarrassing when shown beside a real person's name", since admin mode shows a word next to each name on the projector. Vowel cells were not reviewed: the vowel-form list in `schema.ts` lacks several written forms (open -ือ, -ัว written with ว, เ-ย, รร), so vowel cells wait on a schema fix (#321).

- Reviewer 1: GPT (codex `gpt-6.2-sol`, high effort), one dispatch per language. Coverage lines: 481 of 481, 442 of 442.
- Reviewer 2: Claude (`deep-reasoner`), one dispatch per language, blind to reviewer 1 and to the planted-cell key. Coverage lines: 481 of 481, 442 of 442.

## Calibration — planted wrong cells

Before export, 32 cells were set to a wrong value (16 per language: syllable counts off by one, คำเป็น/คำตาย flipped, word types rotated). The key is `planted-cells.json`; neither reviewer saw it.

| | planted | GPT flagged | Claude flagged | flagged by both | flagged by neither |
|---|---|---|---|---|---|
| Thai | 16 | 16 | 16 | 16 | 0 |
| English | 16 | 16 | 16 | 16 | 0 |

Every planted cell was flagged by both reviewers; 31 of 32 GPT proposals and 32 of 32 Claude proposals restored the exact original value. n = 1 run per reviewer per language — one run, not a distribution. The catch rate covers only the planted class (off-by-one syllable counts, flipped คำเป็น/คำตาย, rotated word types). It says nothing about subtler errors: both reviewers passed ครู, a word with two accepted readings, which a later code review caught. The owner's sample should lean on two-reading words.

## Outcome

Planted cells excluded, the findings split three ways (`changes.mjs` logic, run in the session scratchpad):

- **Both reviewers agree** (27): Thai pool moves 3; English ambiguous 15 (two readings or two common word types), syllables 1, pool moves 8. Applied except the pool moves: a move is retire-and-append, which would put the same text in the bank twice, and the oracle's text-uniqueness check counts retired words. That check was not weakened; the 8 words whose move is not shadowed by a retirement stay in their old pools and join the owner list. Seven English words with two common word types are retired, because the schema holds one word type per word. The change log is `changes-applied.md`.
- **Retired — both flag as unsafe beside a name** (109): Thai 34, English 75. Retired, never deleted, so ids stay stable. Retired after both steps (`grep -c 'retired: true'`): Thai 34, English 80.
- **Owner list — one reviewer only, or reviewers propose different values** (147): `owner-disagreements.tsv`. Thai: safety 34, ambiguous 2, syllables 1, คำเป็น/คำตาย 1, spelling 1. English: safety 54, ambiguous 45, pool 7, spelling 1, syllables 1.

Raw reviewer output: `panel-gpt-th.tsv`, `panel-gpt-en.tsv`, `panel-claude-th.tsv`, `panel-claude-en.tsv` (columns: id, column, stored, proposed, reason).

## Not covered

- Two models agreeing is not a human check — the owner's review of the disagreement list and a random sample is #321's open HITL box. No word is `reviewed` yet, so no word can reach a player.
- Vowel cells (schema gap above).
- Words removed during authoring as ambiguous were never reviewed.

## Owner review sheet — 2026-11-21

`owner-review-sheet.tsv` (195 rows) is the owner's working copy for #321's HITL box. `owner-review-sheet.mjs` generates it from `owner-disagreements.tsv` and the bank as of b397bd2 (bank revision 1, unchanged); rerunning it reproduces the file byte for byte.

- Rows 1–155: every row of `owner-disagreements.tsv`, with the word text and pool joined in (that file keys rows by id only). The Outcome section above says 147; the 8 pool moves that join the owner list bring it to 155.
- Rows 156–195: the random sample, 20 words per language, drawn from unretired words not on the list, seed 20261121 (mulberry32). Half come from a two-reading risk stratum, half from the rest. The strata are a heuristic, not a dictionary test: Thai = 3+ syllables, or 2+ syllables starting with two consonants (implicit vowel or cluster), 125 of 407 words; English = a vowel pair, or an ending such as -ire, -ower, -our, -ia, -ual or -ism, 72 of 274 words.
- `verdict` takes `keep`, `fix` or `retire`. With `fix`, write the corrected value in `new_value` (for a sample row, name the cell, e.g. `syllables=3`). A blank verdict means not reviewed.
- Hand-back: save the sheet and say so. The agent posts the verdict counts on #321 and applies them in the single bank-revision commit; the HITL box stays the owner's to tick.

## Draft verdicts for the owner — 2026-12-24

`owner-review-draft.tsv` (195 rows, keyed by the sheet's `n`) is an agent's proposal for every row of
`owner-review-sheet.tsv`: a verdict, a new value where the verdict is `fix`, a confidence and a reason. The
owner chose this on 2026-12-24 so the review starts from an answer instead of a blank column. The draft itself
decides nothing; the owner's answer to it is the next section.

- Totals: 147 keep, 38 retire (12 of them already retired in the bank), 10 fix. All ten fixes set `syllables`
  to `null`, on nine words.
- `check_first` marks the 23 rows where the call is closest. Those need the owner's ear most.
- The draft can pull a reader toward agreeing with it. That matters most for the safety rows, where the
  question is how a word sounds next to a colleague's name.

Rules used, so a disagreement can be with the rule instead of the row:

1. A word of the same kind as one both reviewers already retired is retired too (ช้าง is retired, so พะยูน is).
2. A risky sense that needs a phrase, or that a Thai office would rarely hear, does not retire a word.
3. A word with two dictionary syllable counts gets `null` and stays in the bank.
4. A rare second word type does not retire a word. A common one already did, on 2026-11-19.
5. A word in the wrong theme stays where it is. The oracle refuses the same text twice, so it cannot be moved.

Checked: with the draft applied to a copy of the bank in memory and every word treated as reviewed,
`feasibilityReport` still finds a feasible pair in all 88 of its setups, 8 of them with fewer pairs than
before. Not checked: the scripted games 2 to 4, and any dictionary beyond the citations the two reviewers gave.

Hand-back: name the rows you disagree with. The agent then fills the sheet's `verdict` column and shows it to
the owner before anything reaches the bank.

## Owner verdicts — 2026-12-24

The owner answered the draft with "Draft stands" and named no row to change. The sheet's `verdict` and
`new_value` columns now hold the draft's values, copied by script; the other ten columns are unchanged.

- Rows: 147 keep, 38 retire, 10 fix. Words: a word with any `retire` row is retired, a word with a `fix` row
  gets that value, and every other word passes.
- The answer covers the draft as a whole. It does not say which rows the owner read one by one, including the
  23 marked `check_first`. #321's HITL box stays the owner's to tick.
- Do not rerun `owner-review-sheet.mjs`: it writes the two columns blank and would erase these verdicts.

### Real-bank sweep — 2026-12-24

`real-bank-sweep.mjs`, output in `real-bank-sweep.txt`, on bank revision 2 at commit f89cbb1: 8,712 word rounds and
1,188 scripted rounds over all 396 half-cut configurations for 9 to 300 people, 0 mismatches. The `script-red` line
is the control: the phone holds a reordered pool there, and the checker reports it. The word checker has no such
control in this run.
