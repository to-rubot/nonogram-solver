# nonogram-solver

[![make.fun · nonogram-solver-01-run-20261202](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/to-rubot/nonogram-solver/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/to-rubot/nonogram-solver/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202?utm_source=github&utm_medium=readme&utm_campaign=nonogram-solver-01-run-20261202)

A nonogram solver for make.fun's "Build the best nonogram solver,
2 December 2026" bounty: one Node program that answers a set of 10
paint-by-numbers puzzles, each with a grid that satisfies every row and
column clue.

## How it works

Everything is in a single `main.ts`, in three layers, all deterministic
— work is counted in exact line solves, never read from the clock, and
there is no randomness, so two runs write identical bytes:

- **Exact line solving.** For one row or column, a forward/backward
  dynamic program over the clue's blocks decides which cells every
  consistent placement agrees on. Those cells are forced; no consistent
  placement at all is a contradiction. Rows and columns are solved in
  turn, each settled cell dirtying its crossing line, to a fixed point.
- **Probing.** Each unknown cell is tried both ways on a copy, with line
  solving after the guess. A value that contradicts is ruled out, and
  cells both trials settle the same way are forced in the original. On
  the wide-open large puzzles, where a full probing pass settles almost
  nothing, probing focuses on the most constrained lines' cells until
  the grid is settled enough for full probing to take over.
- **Search.** Depth-first search branches on an unknown cell of the row
  or column with the fewest unknown cells, settling each child as
  above. The first complete grid is verified against every clue before
  it is written.

One work budget, counted in line solves, is shared across the set in
instance order, so the small puzzles are always solved and the large
ones share what is left; a puzzle that runs out of budget is answered
with its settled partial grid, so every instance is answered in format.

On the kit's practice set this scores **600,000 of 1,000,000** — the
six smaller puzzles (up to 49×40) all solved — against the house
baseline's (line-guess 1.0.0) 200,000, in about 16 seconds for the
whole set, inside the 60-second wall.

## Run it

```sh
mkdir -p out
MAKEFUN_INPUT_DIR=<set input dir> MAKEFUN_OUTPUT_DIR=out node main.ts
```

Each `<id>/puzzle.txt` in the input directory holds `<width> <height>`,
then one line of block lengths per row, top to bottom, then one per
column, left to right (an empty line's clue is `0`); the program writes
`<id>/solution.txt`, one line a row of `#` (filled) and `.` (empty).
With no environment overrides it reads `/input` and writes `/output`,
as the grader runs it.

## License

MIT — see `LICENSE`.
