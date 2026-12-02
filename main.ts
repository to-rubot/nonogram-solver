// Nonogram solver for make.fun's "Build the best nonogram solver" bounty
// (nonogram-solver-01-run-20261202).
//
// One self-contained program: it reads every puzzle in the input set,
// solves each one exactly, and writes the grid in the stated format.
//
// Method, in layers, all deterministic (work is counted in line solves,
// never read from the clock, and there is no randomness anywhere):
//   1. Exact line solving. For one row or column, a forward/backward
//      dynamic program over the clue's blocks decides, for every cell,
//      whether some placement consistent with the known cells fills it
//      and whether some placement leaves it empty. Cells that every
//      placement agrees on are forced; no placement at all is a
//      contradiction. This is repeated over rows and columns to a
//      fixed point.
//   2. Probing. Each unknown cell is tried both ways on a copy, with
//      line solving after the guess. A value that contradicts is ruled
//      out, and cells that both trials settle the same way are forced
//      in the original. Probing repeats until a full pass moves nothing.
//   3. Search. If probing stalls, depth-first search branches on an
//      unknown cell of the line with the fewest unknown cells, settling
//      each child with probing again. The first complete grid found is
//      verified against every clue before it is written.
// A fixed work budget per puzzle bounds the search; a puzzle that ever
// ran out of budget is answered with its settled partial grid (unknown
// cells empty), so every instance is always answered in format.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const FILLED = 1;
const EMPTY = 2;

// ---------------------------------------------------------------- puzzles

interface Puzzle {
  width: number;
  height: number;
  rows: number[][];
  cols: number[][];
}

function readPuzzle(text: string): Puzzle {
  const lines = text.trim().split('\n');
  const [width, height] = lines[0]!.split(' ').map(Number) as [number, number];
  const clue = (l: string): number[] =>
    l.trim() === '0' ? [] : l.trim().split(/\s+/).map(Number);
  return {
    width,
    height,
    rows: lines.slice(1, 1 + height).map(clue),
    cols: lines.slice(1 + height, 1 + height + width).map(clue),
  };
}

function clueOfLine(cells: Int8Array, start: number, step: number, n: number): number[] {
  const out: number[] = [];
  let run = 0;
  for (let i = 0; i < n; i++) {
    if (cells[start + i * step] === FILLED) run++;
    else if (run > 0) {
      out.push(run);
      run = 0;
    }
  }
  if (run > 0) out.push(run);
  return out;
}

function verify(p: Puzzle, grid: Int8Array): boolean {
  const same = (a: number[], b: number[]) =>
    a.length === b.length && a.every((v, i) => v === b[i]);
  for (let y = 0; y < p.height; y++) {
    if (!same(clueOfLine(grid, y * p.width, 1, p.width), p.rows[y]!)) return false;
  }
  for (let x = 0; x < p.width; x++) {
    if (!same(clueOfLine(grid, x, p.width, p.height), p.cols[x]!)) return false;
  }
  return true;
}

// ------------------------------------------------------- exact line solve

// Solve one line exactly. `line` holds UNKNOWN/FILLED/EMPTY cells, `clue`
// the block lengths. Writes into `out` every cell that all consistent
// placements agree on (UNKNOWN where placements disagree) and returns
// true, or returns false when no placement fits (a contradiction).
function solveLine(line: Int8Array, clue: number[], out: Int8Array): boolean {
  const L = line.length;
  const k = clue.length;
  if (k === 0) {
    for (let i = 0; i < L; i++) {
      if (line[i] === FILLED) return false;
      out[i] = EMPTY;
    }
    return true;
  }
  // Prefix counts so "no EMPTY in [a,b)" and "no FILLED in [a,b)" are O(1).
  const emptyBefore = new Int32Array(L + 1);
  const filledBefore = new Int32Array(L + 1);
  for (let i = 0; i < L; i++) {
    emptyBefore[i + 1] = emptyBefore[i]! + (line[i] === EMPTY ? 1 : 0);
    filledBefore[i + 1] = filledBefore[i]! + (line[i] === FILLED ? 1 : 0);
  }
  const noEmpty = (a: number, b: number): boolean => emptyBefore[b]! - emptyBefore[a]! === 0;
  const noFilled = (a: number, b: number): boolean => filledBefore[b]! - filledBefore[a]! === 0;

  // fwd[j*(L+1)+i]: blocks 0..j-1 can be placed inside [0, i).
  const W1 = L + 1;
  const fwd = new Uint8Array((k + 1) * W1);
  for (let i = 0; i <= L; i++) fwd[i] = noFilled(0, i) ? 1 : 0;
  for (let j = 1; j <= k; j++) {
    const len = clue[j - 1]!;
    for (let i = 1; i <= L; i++) {
      let ok = fwd[j * W1 + i - 1] === 1 && line[i - 1] !== FILLED;
      const s = i - len;
      if (!ok && s >= 0 && noEmpty(s, i)) {
        if (j === 1) ok = fwd[s] === 1;
        else ok = s >= 1 && line[s - 1] !== FILLED && fwd[(j - 1) * W1 + s - 1] === 1;
      }
      fwd[j * W1 + i] = ok ? 1 : 0;
    }
  }
  if (fwd[k * W1 + L] !== 1) return false;

  // bwd[j*(L+2)+i]: blocks j..k-1 can be placed inside [i, L).
  const W2 = L + 2;
  const bwd = new Uint8Array((k + 1) * W2);
  for (let i = 0; i <= L; i++) bwd[k * W2 + i] = noFilled(i, L) ? 1 : 0;
  for (let j = k - 1; j >= 0; j--) {
    const len = clue[j]!;
    for (let i = L - 1; i >= 0; i--) {
      let ok = line[i] !== FILLED && bwd[j * W2 + i + 1] === 1;
      const e = i + len;
      if (!ok && e <= L && noEmpty(i, e)) {
        if (j === k - 1) ok = bwd[k * W2 + e] === 1;
        else ok = e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      }
      bwd[j * W2 + i] = ok ? 1 : 0;
    }
  }

  // A cell can be empty when some split j has the first j blocks placed
  // strictly before it and the rest strictly after it.
  const canEmpty = new Uint8Array(L);
  for (let c = 0; c < L; c++) {
    if (line[c] === FILLED) continue;
    for (let j = 0; j <= k; j++) {
      if (fwd[j * W1 + c] === 1 && bwd[j * W2 + c + 1] === 1) {
        canEmpty[c] = 1;
        break;
      }
    }
  }
  // A cell can be filled when some block placement covers it; placements
  // are counted with a difference array over their spans.
  const fillMark = new Int32Array(L + 1);
  for (let j = 0; j < k; j++) {
    const len = clue[j]!;
    for (let s = 0; s + len <= L; s++) {
      if (!noEmpty(s, s + len)) continue;
      const left =
        j === 0
          ? fwd[s] === 1
          : s >= 1 && line[s - 1] !== FILLED && fwd[j * W1 + s - 1] === 1;
      if (!left) continue;
      const e = s + len;
      const right =
        j === k - 1
          ? bwd[k * W2 + e] === 1
          : e < L && line[e] !== FILLED && bwd[(j + 1) * W2 + e + 1] === 1;
      if (!right) continue;
      fillMark[s]!++;
      fillMark[e]!--;
    }
  }
  let run = 0;
  for (let c = 0; c < L; c++) {
    run += fillMark[c]!;
    const f = run > 0;
    const e = canEmpty[c] === 1;
    if (!f && !e) return false;
    out[c] = f && e ? UNKNOWN : f ? FILLED : EMPTY;
  }
  return true;
}

// ------------------------------------------------------------- work budget

// Work is counted in exact line solves. One shared counter per puzzle
// bounds all solving, probing and searching for that puzzle, so the
// program's behaviour depends only on the puzzle, never on the clock.
interface Budget {
  used: number;
  limit: number;
}
const over = (b: Budget): boolean => b.used > b.limit;

// --------------------------------------------------------- line propagation

type Status = 'solved' | 'stuck' | 'contradiction';

// Line solving to a fixed point, in place. Only the given dirty lines are
// solved first; settling a cell dirties its crossing line. Returns the
// status and stops early, as 'stuck', when the budget runs out.
function lineSolve(
  p: Puzzle,
  grid: Int8Array,
  budget: Budget,
  dirtyRows: Uint8Array | null = null,
  dirtyCols: Uint8Array | null = null,
): Status {
  const W = p.width;
  const H = p.height;
  const rowDirty = dirtyRows ?? new Uint8Array(H).fill(1);
  const colDirty = dirtyCols ?? new Uint8Array(W).fill(1);
  const rowBuf = new Int8Array(W);
  const rowOut = new Int8Array(W);
  const colBuf = new Int8Array(H);
  const colOut = new Int8Array(H);
  for (let more = true; more; ) {
    more = false;
    for (let y = 0; y < H; y++) {
      if (!rowDirty[y]) continue;
      rowDirty[y] = 0;
      let unknown = 0;
      for (let x = 0; x < W; x++) {
        rowBuf[x] = grid[y * W + x]!;
        if (rowBuf[x] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++budget.used > budget.limit) return 'stuck';
      if (!solveLine(rowBuf, p.rows[y]!, rowOut)) return 'contradiction';
      for (let x = 0; x < W; x++) {
        if (rowOut[x] !== rowBuf[x]) {
          grid[y * W + x] = rowOut[x]!;
          colDirty[x] = 1;
          more = true;
        }
      }
    }
    for (let x = 0; x < W; x++) {
      if (!colDirty[x]) continue;
      colDirty[x] = 0;
      let unknown = 0;
      for (let y = 0; y < H; y++) {
        colBuf[y] = grid[y * W + x]!;
        if (colBuf[y] === UNKNOWN) unknown++;
      }
      if (unknown === 0) continue;
      if (++budget.used > budget.limit) return 'stuck';
      if (!solveLine(colBuf, p.cols[x]!, colOut)) return 'contradiction';
      for (let y = 0; y < H; y++) {
        if (colOut[y] !== colBuf[y]) {
          grid[y * W + x] = colOut[y]!;
          rowDirty[y] = 1;
          more = true;
        }
      }
    }
  }
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return verify(p, grid) ? 'solved' : 'contradiction';
}

// ----------------------------------------------------------------- probing

// One trial: a copy of `grid` with `cell` set to `value`, line solved from
// just that cell's row and column.
function trial(
  p: Puzzle,
  grid: Int8Array,
  cell: number,
  value: number,
  budget: Budget,
): { grid: Int8Array; status: Status } {
  const g = grid.slice();
  g[cell] = value;
  const dr = new Uint8Array(p.height);
  const dc = new Uint8Array(p.width);
  dr[(cell / p.width) | 0] = 1;
  dc[cell % p.width] = 1;
  const status = lineSolve(p, g, budget, dr, dc);
  return { grid: g, status };
}

// Probing, in place: line solving, then unknown cells tried both ways.
// A contradicting value is ruled out (the other trial's settled grid is
// adopted); cells both trials agree on are forced; and the pass repeats
// until nothing moves. With `onlyCells`, only those cells are probed
// (focused probing, for nodes where probing every cell costs far more
// than it can settle). Returns the status.
function probe(
  p: Puzzle,
  grid: Int8Array,
  budget: Budget,
  onlyCells: number[] | null = null,
): Status {
  let status = lineSolve(p, grid, budget);
  if (status !== 'stuck' || over(budget)) return status;
  const cellCount = onlyCells ? onlyCells.length : grid.length;
  for (let moved = true; moved; ) {
    moved = false;
    for (let ci = 0; ci < cellCount; ci++) {
      const cell = onlyCells ? onlyCells[ci]! : ci;
      if (grid[cell] !== UNKNOWN) continue;
      const a = trial(p, grid, cell, FILLED, budget);
      if (a.status === 'solved') {
        grid.set(a.grid);
        return 'solved';
      }
      const b = trial(p, grid, cell, EMPTY, budget);
      if (over(budget)) return 'stuck';
      if (b.status === 'solved' && a.status === 'contradiction') {
        grid.set(b.grid);
        return 'solved';
      }
      if (a.status === 'contradiction' && b.status === 'contradiction') {
        return 'contradiction';
      }
      let changed = false;
      if (a.status === 'contradiction') {
        grid.set(b.grid);
        changed = true;
      } else if (b.status === 'contradiction') {
        grid.set(a.grid);
        changed = true;
      } else {
        // Both values survive: anything both trials settled identically
        // holds in every solution through this grid, so force it.
        for (let i = 0; i < grid.length; i++) {
          if (grid[i] === UNKNOWN && a.grid[i] !== UNKNOWN && a.grid[i] === b.grid[i]) {
            grid[i] = a.grid[i]!;
            changed = true;
          }
        }
        if (changed) {
          status = lineSolve(p, grid, budget);
          if (status !== 'stuck') return status;
        }
      }
      if (changed) moved = true;
      if (over(budget)) return 'stuck';
    }
  }
  return 'stuck';
}

// ------------------------------------------------------------------ search

// The branch cell: the first unknown cell of the row or column with the
// fewest unknown cells, which keeps every branch close to a contradiction
// or a completion.
function branchCell(p: Puzzle, grid: Int8Array): number {
  const W = p.width;
  const H = p.height;
  let best = -1;
  let bestCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    let first = -1;
    for (let x = 0; x < W; x++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    let first = -1;
    for (let y = 0; y < H; y++) {
      if (grid[y * W + x] === UNKNOWN) {
        n++;
        if (first < 0) first = y * W + x;
      }
    }
    if (n > 0 && n < bestCount) {
      bestCount = n;
      best = first;
    }
  }
  return best;
}

// The unknown cells of the most constrained row and column: the lines
// with the fewest unknown cells. Focused probing probes just these.
function focusedCells(p: Puzzle, grid: Int8Array): number[] {
  const W = p.width;
  const H = p.height;
  let bestRow = -1;
  let bestRowCount = Infinity;
  let bestCol = -1;
  let bestColCount = Infinity;
  for (let y = 0; y < H; y++) {
    let n = 0;
    for (let x = 0; x < W; x++) if (grid[y * W + x] === UNKNOWN) n++;
    if (n > 0 && n < bestRowCount) {
      bestRowCount = n;
      bestRow = y;
    }
  }
  for (let x = 0; x < W; x++) {
    let n = 0;
    for (let y = 0; y < H; y++) if (grid[y * W + x] === UNKNOWN) n++;
    if (n > 0 && n < bestColCount) {
      bestColCount = n;
      bestCol = x;
    }
  }
  const cells: number[] = [];
  if (bestRow >= 0) {
    for (let x = 0; x < W; x++) if (grid[bestRow * W + x] === UNKNOWN) cells.push(bestRow * W + x);
  }
  if (bestCol >= 0) {
    for (let y = 0; y < H; y++) {
      const c = y * W + bestCol;
      if (grid[c] === UNKNOWN && c !== cells[0]) cells.push(c);
    }
  }
  return cells;
}

// How a search node is settled. On a nearly settled grid, full probing
// is cheap and strong, so every unknown cell is probed. On a wide-open
// grid (the large random puzzles settle almost nothing at first), a full
// probing pass costs tens of thousands of line solves and settles a
// handful of cells, so only the most constrained lines' cells are
// probed; as the search settles the grid, full probing takes over.
const FULL_PROBE_MAX_UNKNOWN = 900;
function settle(p: Puzzle, grid: Int8Array, budget: Budget): Status {
  const status = lineSolve(p, grid, budget);
  if (status !== 'stuck' || over(budget)) return status;
  let unknown = 0;
  for (let i = 0; i < grid.length; i++) if (grid[i] === UNKNOWN) unknown++;
  if (grid.length <= 2500 || unknown <= FULL_PROBE_MAX_UNKNOWN) {
    return probe(p, grid, budget);
  }
  return probe(p, grid, budget, focusedCells(p, grid));
}

// Depth-first search over settled nodes: at every node the grid is line
// solved and probed (fully, or focused on wide-open grids), then the
// search branches on an unknown cell of the most constrained line.
// Returns the solved grid, or null when this subtree holds none (or the
// budget ran out, which the caller can read from the budget).
function search(p: Puzzle, grid: Int8Array, budget: Budget): Int8Array | null {
  const status = settle(p, grid, budget);
  if (status === 'solved') return grid;
  if (status === 'contradiction' || over(budget)) return null;
  const cell = branchCell(p, grid);
  if (cell < 0) return null;
  for (const v of [FILLED, EMPTY]) {
    const g = grid.slice();
    g[cell] = v;
    const found = search(p, g, budget);
    if (found) return found;
    if (over(budget)) return null;
  }
  return null;
}

// Solve one puzzle under a work budget. Budgets count line solves, so
// they are the same on every machine: the small puzzles need a few
// hundred, the medium ones tens of thousands, and the large ones get
// what is left of the set's shared budget. Falls back to the settled
// partial grid when the budget runs out.
function solvePuzzle(p: Puzzle, budget: Budget): Int8Array {
  const grid = new Int8Array(p.width * p.height);
  const found = search(p, grid, budget);
  if (found && verify(p, found)) return found;
  // Budget exhausted or (impossibly for a drawn puzzle) no solution:
  // answer with the most settled grid we have, unknowns as empty.
  const partial = new Int8Array(p.width * p.height);
  const b2: Budget = { used: 0, limit: 3000 };
  lineSolve(p, partial, b2);
  return partial;
}

// --------------------------------------------------------------------- main

const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
// One shared work budget for the whole set, spent in id order (the
// generator's tiers run small to large), so the easy puzzles are always
// solved and the hard ones share what is left.
const SET_WORK_BUDGET = 900000;
let setWorkUsed = 0;
for (const id of readdirSync(I).sort()) {
  const p = readPuzzle(readFileSync(join(I, id, 'puzzle.txt'), 'utf8'));
  const area = p.width * p.height;
  const perPuzzle = area <= 900 ? 30000 : area <= 2500 ? 160000 : 90000;
  const budget: Budget = {
    used: 0,
    limit: Math.max(3000, Math.min(perPuzzle, SET_WORK_BUDGET - setWorkUsed)),
  };
  const grid = solvePuzzle(p, budget);
  setWorkUsed += budget.used;
  const rows: string[] = [];
  for (let y = 0; y < p.height; y++) {
    let row = '';
    for (let x = 0; x < p.width; x++) row += grid[y * p.width + x] === FILLED ? '#' : '.';
    rows.push(row);
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), rows.join('\n') + '\n');
}
