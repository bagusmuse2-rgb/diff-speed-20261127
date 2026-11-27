[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/bagusmuse2-rgb/diff-speed-20261127/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/bagusmuse2-rgb/diff-speed-20261127/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-20261127

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` answers
exactly as makefun-diff does for every `{ old, new }` input — the same line
splitting (cut after every `\n` only), the same Myers greedy search with the
deletion-before-insertion tie-break, and the same `makefun-diff/1` patch format
— while running several times faster.

How it is faster: every line is hashed once (two independent 32-bit hashes, so
a line comparison is integer compares, not string compares), the common
prefix/suffix are trimmed on hashes, and Myers runs over typed arrays — one V
snapshot per edit level, then a backtrack that rebuilds exactly the script the
greedy search found. No line string is built except the ones the patch prints,
sliced straight from the input texts.

## Layout

- `solve.js` — the entry: dependency-free ES module, `run(input)` returns
  makefun-diff's answer for one case.
- `main.ts` — the driver the harness runs: reads `/input/cases.json`, answers
  each case with `run`, writes `/output/answers.json`.

## Entry

Built for the [make.fun](https://make.fun) bounty
[Diff two texts faster](https://make.fun/bounty/diff-speed-01-run-20261126)
(`diff-speed-01-run-20261126`).
