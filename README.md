[![make.fun](https://make.fun/badge/diff-speed-01-run-20261126.svg)](https://make.fun)
[![rank](https://make.fun/badge/diff-speed-01-run-20261126/bagusmuse2-rgb/diff-speed-20261127/rank.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)
[![reward](https://make.fun/badge/diff-speed-01-run-20261126/bagusmuse2-rgb/diff-speed-20261127/reward.svg)](https://make.fun/bounty/diff-speed-01-run-20261126)

# diff-speed-20261127

A faster drop-in for make.fun's own makefun-diff 1.0.0: `solve.js` answers
exactly as makefun-diff does for every `{ old, new }` input — the same line
splitting (cut after every `\n` only), the same Myers greedy search with the
deletion-before-insertion tie-break, and the same `makefun-diff/1` patch format
— while running several times faster.

How it is faster: the greedy path's diagonal stays close to the drift line
from (0,0) to (N,M) (measured max deviation 130 over 200 fresh generator
cases), so Myers runs only inside a band of ±300 around that line — about
4–5x fewer cells than the full D²/2 search — with a full-search fallback when
a path ever nears a band edge. Lines are hashed cheaply (every 2nd character
plus the length), the common prefix/suffix are trimmed on hashes, and Myers
runs over one flat typed array. Every kept run is verified by exact range
comparison afterwards, and any hash collision retries with the full hash, then
with the exact two-hash implementation, so the output is byte-exact by
construction. No line string is built except the ones the patch prints,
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
