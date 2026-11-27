// V2: single 32-bit line hash + verification, streamlined Myers loop.
// Fast path uses one hash per line; every KEEP run is verified by exact range
// comparison afterwards, and any mismatch falls back to the exact two-hash
// implementation (runExact), so the output is byte-exact by construction.

const KEEP = 0;
const DELETE = 1;
const INSERT = 2;
const CONTEXT = 3;

// ---------------------------------------------------------------- fast path

function tokenizeFast(text) {
  const total = text.length;
  let n = 0;
  let pos = 0;
  while (pos < total) {
    const nl = text.indexOf('\n', pos);
    pos = nl === -1 ? total : nl + 1;
    n++;
  }
  const start = new Int32Array(n);
  const len = new Int32Array(n);
  const h = new Int32Array(n);
  pos = 0;
  for (let i = 0; i < n; i++) {
    const nl = text.indexOf('\n', pos);
    const end = nl === -1 ? total : nl + 1;
    let H = 5381;
    for (let j = pos; j < end; j++) H = ((H * 31 + text.charCodeAt(j)) >>> 0);
    start[i] = pos;
    len[i] = end - pos;
    h[i] = H;
    pos = end;
  }
  return { text, n, start, len, h, bare: total > 0 && text.charCodeAt(total - 1) !== 10 };
}

function editRunsFast(a, b, p, N, M) {
  const aH = a.h.subarray(p, p + N);
  const bH = b.h.subarray(p, p + M);
  const VType = N <= 65534 ? Uint16Array : Int32Array;
  const Vs = [];
  let x = 0;
  let y = 0;
  while (x < N && y < M && aH[x] === bH[y]) { x++; y++; }
  const v0 = new VType(1);
  v0[0] = x + 1;
  Vs.push(v0);
  if (x === N && y === M) return [];
  let D = -1;
  let kFinal = 0;
  const maxEdit = N + M;
  outer: for (let d = 1; d <= maxEdit; d++) {
    const Vd = new VType(2 * d + 1);
    const Vprev = Vs[d - 1];
    {
      const k = -d;
      const s2 = Vprev[0];
      if (s2 !== 0 && s2 - k - 2 < M) {
        x = s2 - 1;
        y = x - k;
        const xLim = N < M + k ? N : M + k;
        while (x < xLim && aH[x] === bH[y]) { x++; y++; }
        Vd[0] = x + 1;
        if (x === N && y === M) { D = d; kFinal = k; break outer; }
      }
    }
    let sDel = Vprev[0];
    let Mk = M - d + 2;
    for (let k = -d + 2; k <= d - 2; k += 2, Mk += 2) {
      const idx = k + d;
      const sIns = Vprev[idx];
      const canRemove = sDel !== 0 && sDel - 1 < N;
      const canAdd = sIns !== 0 && sIns - 2 < Mk;
      const byD = canRemove ? sDel - 1 : -2;
      const byI = canAdd ? sIns - 2 : -2;
      if (byD < -1 && byI < -1) { sDel = sIns; continue; }
      x = byD >= byI ? sDel : sIns - 1;
      y = x - k;
      const xLim = N < Mk ? N : Mk;
      while (x < xLim && aH[x] === bH[y]) { x++; y++; }
      Vd[idx] = x + 1;
      if (x === N && y === M) { D = d; kFinal = k; break outer; }
      sDel = sIns;
    }
    {
      const k = d;
      const s1 = Vprev[2 * d - 2];
      if (s1 !== 0 && s1 - 1 < N) {
        x = s1;
        y = x - k;
        const xLim = N < M + k ? N : M + k;
        while (x < xLim && aH[x] === bH[y]) { x++; y++; }
        Vd[2 * d] = x + 1;
        if (x === N && y === M) { D = d; kFinal = k; break outer; }
      }
    }
    Vs.push(Vd);
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  const runs = [];
  x = N;
  y = M;
  let k = kFinal;
  for (let d = D; d >= 1; d--) {
    const Vprev = Vs[d - 1];
    const prevLen = 2 * d - 1;
    const delIdx = k + d - 2;
    const insIdx = k + d;
    const s1 = delIdx >= 0 && delIdx < prevLen ? Vprev[delIdx] : 0;
    const s2 = insIdx >= 0 && insIdx < prevLen ? Vprev[insIdx] : 0;
    const canRemove = s1 !== 0 && s1 - 1 < N;
    const canAdd = s2 !== 0 && s2 - k - 2 < M;
    const byD = canRemove ? s1 - 1 : -2;
    const byI = canAdd ? s2 - 2 : -2;
    if (byD >= byI) {
      const snake = x - s1;
      if (snake > 0) runs.push({ kind: KEEP, count: snake });
      runs.push({ kind: DELETE, count: 1 });
      x = s1 - 1;
      k = k - 1;
    } else {
      const snake = x - (s2 - 1);
      if (snake > 0) runs.push({ kind: KEEP, count: snake });
      runs.push({ kind: INSERT, count: 1 });
      x = s2 - 1;
      k = k + 1;
    }
    y = x - k;
  }
  if (x > 0) runs.push({ kind: KEEP, count: x });
  runs.reverse();
  return runs;
}

// Verify every KEEP run by exact range comparison of the two texts.
// Kept lines are contiguous in both texts, so one range compare per run
// proves every kept line pair equal.
function verifyKeeps(a, b, runs) {
  const aText = a.text;
  const bText = b.text;
  const aStart = a.start;
  const aLen = a.len;
  const bStart = b.start;
  const bLen = b.len;
  let o = 0;
  let p = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.kind === KEEP) {
      const c = r.count;
      const aEnd = aStart[o + c - 1] + aLen[o + c - 1];
      const bEnd = bStart[p + c - 1] + bLen[p + c - 1];
      if (aText.slice(aStart[o], aEnd) !== bText.slice(bStart[p], bEnd)) return false;
      o += c;
      p += c;
    } else if (r.kind === DELETE) o += r.count;
    else p += r.count;
  }
  return true;
}

// ---------------------------------------------------------------- exact path (two hashes; the current shipped implementation)

function tokenizeExact(text) {
  const total = text.length;
  let n = 0;
  let pos = 0;
  while (pos < total) {
    const nl = text.indexOf('\n', pos);
    pos = nl === -1 ? total : nl + 1;
    n++;
  }
  const start = new Int32Array(n);
  const len = new Int32Array(n);
  const h1 = new Int32Array(n);
  const h2 = new Int32Array(n);
  pos = 0;
  for (let i = 0; i < n; i++) {
    const nl = text.indexOf('\n', pos);
    const end = nl === -1 ? total : nl + 1;
    let H1 = 0x811c9dc5;
    let H2 = 5381;
    for (let j = pos; j < end; j++) {
      const c = text.charCodeAt(j);
      H1 = ((H1 ^ c) * 16777619) >>> 0;
      H2 = ((H2 * 31 + c) >>> 0);
    }
    start[i] = pos;
    len[i] = end - pos;
    h1[i] = H1;
    h2[i] = H2;
    pos = end;
  }
  return { text, n, start, len, h1, h2, bare: total > 0 && text.charCodeAt(total - 1) !== 10 };
}

function editRunsExact(a, b, p, N, M) {
  const a1 = a.h1.subarray(p, p + N);
  const a2 = a.h2.subarray(p, p + N);
  const al = a.len.subarray(p, p + N);
  const b1 = b.h1.subarray(p, p + M);
  const b2 = b.h2.subarray(p, p + M);
  const bl = b.len.subarray(p, p + M);
  const VType = N <= 65534 ? Uint16Array : Int32Array;
  const Vs = [];
  let x = 0;
  let y = 0;
  while (x < N && y < M && a1[x] === b1[y] && a2[x] === b2[y] && al[x] === bl[y]) { x++; y++; }
  const v0 = new VType(1);
  v0[0] = x + 1;
  Vs.push(v0);
  if (x === N && y === M) return [];
  let D = -1;
  let kFinal = 0;
  const maxEdit = N + M;
  outer: for (let d = 1; d <= maxEdit; d++) {
    const Vd = new VType(2 * d + 1);
    const Vprev = Vs[d - 1];
    {
      const k = -d;
      const s2 = Vprev[0];
      if (s2 !== 0 && s2 - k - 2 < M) {
        x = s2 - 1;
        y = x - k;
        while (x < N && y < M && a1[x] === b1[y] && a2[x] === b2[y] && al[x] === bl[y]) { x++; y++; }
        Vd[0] = x + 1;
        if (x === N && y === M) { D = d; kFinal = k; break outer; }
      }
    }
    let sDel = Vprev[0];
    for (let k = -d + 2; k <= d - 2; k += 2) {
      const idx = k + d;
      const sIns = Vprev[idx];
      const canRemove = sDel !== 0 && sDel - 1 < N;
      const canAdd = sIns !== 0 && sIns - k - 2 < M;
      const byD = canRemove ? sDel - 1 : -2;
      const byI = canAdd ? sIns - 2 : -2;
      if (byD < -1 && byI < -1) { sDel = sIns; continue; }
      x = byD >= byI ? sDel : sIns - 1;
      y = x - k;
      while (x < N && y < M && a1[x] === b1[y] && a2[x] === b2[y] && al[x] === bl[y]) { x++; y++; }
      Vd[idx] = x + 1;
      if (x === N && y === M) { D = d; kFinal = k; break outer; }
      sDel = sIns;
    }
    {
      const k = d;
      const s1 = Vprev[2 * d - 2];
      if (s1 !== 0 && s1 - 1 < N) {
        x = s1;
        y = x - k;
        while (x < N && y < M && a1[x] === b1[y] && a2[x] === b2[y] && al[x] === bl[y]) { x++; y++; }
        Vd[2 * d] = x + 1;
        if (x === N && y === M) { D = d; kFinal = k; break outer; }
      }
    }
    Vs.push(Vd);
  }
  if (D < 0) throw new Error('makefun-diff: the search ended without reaching both ends');
  const runs = [];
  x = N;
  y = M;
  let k = kFinal;
  for (let d = D; d >= 1; d--) {
    const Vprev = Vs[d - 1];
    const prevLen = 2 * d - 1;
    const delIdx = k + d - 2;
    const insIdx = k + d;
    const s1 = delIdx >= 0 && delIdx < prevLen ? Vprev[delIdx] : 0;
    const s2 = insIdx >= 0 && insIdx < prevLen ? Vprev[insIdx] : 0;
    const canRemove = s1 !== 0 && s1 - 1 < N;
    const canAdd = s2 !== 0 && s2 - k - 2 < M;
    const byD = canRemove ? s1 - 1 : -2;
    const byI = canAdd ? s2 - 2 : -2;
    if (byD >= byI) {
      const snake = x - s1;
      if (snake > 0) runs.push({ kind: KEEP, count: snake });
      runs.push({ kind: DELETE, count: 1 });
      x = s1 - 1;
      k = k - 1;
    } else {
      const snake = x - (s2 - 1);
      if (snake > 0) runs.push({ kind: KEEP, count: snake });
      runs.push({ kind: INSERT, count: 1 });
      x = s2 - 1;
      k = k + 1;
    }
    y = x - k;
  }
  if (x > 0) runs.push({ kind: KEEP, count: x });
  runs.reverse();
  return runs;
}

// ---------------------------------------------------------------- patch building (shared by both paths)

function buildPatch(a, b, runs) {
  const n = a.n;
  const m = b.n;
  const changes = [];
  let o = 0;
  let p = 0;
  let deleted = 0;
  let inserted = 0;
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (r.kind === KEEP) {
      o += r.count;
      p += r.count;
      continue;
    }
    let c = changes.length > 0 ? changes[changes.length - 1] : undefined;
    if (c === undefined || c.o + c.dels !== o || c.p + c.ins !== p) {
      c = { o, p, dels: 0, ins: 0 };
      changes.push(c);
    }
    if (r.kind === DELETE) {
      c.dels += r.count;
      o += r.count;
      deleted += r.count;
    } else {
      c.ins += r.count;
      p += r.count;
      inserted += r.count;
    }
  }
  const hunks = [];
  for (let i = 0; i < changes.length; i++) {
    const c = changes[i];
    const h = hunks.length > 0 ? hunks[hunks.length - 1] : undefined;
    const prev = h !== undefined ? h[h.length - 1] : undefined;
    if (prev !== undefined && c.o - (prev.o + prev.dels) <= 2 * CONTEXT) h.push(c);
    else hunks.push([c]);
  }
  const out = [`makefun-diff/1 old=${n} new=${m} hunks=${hunks.length} deleted=${deleted} inserted=${inserted}\n`];
  const oldText = a.text;
  const newText = b.text;
  const aStart = a.start;
  const aLen = a.len;
  const bStart = b.start;
  const bLen = b.len;
  for (let hi = 0; hi < hunks.length; hi++) {
    const h = hunks[hi];
    const first = h[0];
    const last = h[h.length - 1];
    const oldStart = Math.max(0, first.o - CONTEXT);
    const newStart = first.p - (first.o - oldStart);
    const after = Math.min(CONTEXT, n - (last.o + last.dels));
    const oldEnd = last.o + last.dels + after;
    const newEnd = last.p + last.ins + after;
    out.push(`@ ${oldStart + 1} ${oldEnd - oldStart} ${newStart + 1} ${newEnd - newStart}\n`);
    let at = oldStart;
    for (let ci = 0; ci < h.length; ci++) {
      const c = h[ci];
      for (; at < c.o; at++) {
        out.push('=' + oldText.slice(aStart[at], aStart[at] + aLen[at]));
        if (a.bare && at === n - 1) out.push('\n%\n');
      }
      for (let i = 0; i < c.dels; i++) {
        const idx = c.o + i;
        out.push('-' + oldText.slice(aStart[idx], aStart[idx] + aLen[idx]));
        if (a.bare && idx === n - 1) out.push('\n%\n');
      }
      for (let i = 0; i < c.ins; i++) {
        const idx = c.p + i;
        out.push('+' + newText.slice(bStart[idx], bStart[idx] + bLen[idx]));
        if (b.bare && idx === m - 1) out.push('\n%\n');
      }
      at = c.o + c.dels;
    }
    for (; at < oldEnd; at++) {
      out.push('=' + oldText.slice(aStart[at], aStart[at] + aLen[at]));
      if (a.bare && at === n - 1) out.push('\n%\n');
    }
  }
  return out.join('');
}

function runsExact(a, b) {
  const n = a.n;
  const m = b.n;
  let prefix = 0;
  while (prefix < n && prefix < m && a.h1[prefix] === b.h1[prefix] && a.h2[prefix] === b.h2[prefix] && a.len[prefix] === b.len[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a.h1[n - 1 - suffix] === b.h1[m - 1 - suffix] && a.h2[n - 1 - suffix] === b.h2[m - 1 - suffix] && a.len[n - 1 - suffix] === b.len[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  if (N > 0 || M > 0) runs.push(...editRunsExact(a, b, prefix, N, M));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });
  return runs;
}

export function run(input) {
  if (input === null || typeof input !== 'object' || typeof input.old !== 'string' || typeof input.new !== 'string') {
    throw new TypeError('makefun-diff: the input is { old, new }, two strings');
  }
  const a = tokenizeFast(input.old);
  const b = tokenizeFast(input.new);
  const n = a.n;
  const m = b.n;
  let prefix = 0;
  while (prefix < n && prefix < m && a.h[prefix] === b.h[prefix]) prefix++;
  let suffix = 0;
  while (suffix < n - prefix && suffix < m - prefix && a.h[n - 1 - suffix] === b.h[m - 1 - suffix]) suffix++;
  const runs = [];
  if (prefix > 0) runs.push({ kind: KEEP, count: prefix });
  const N = n - prefix - suffix;
  const M = m - prefix - suffix;
  if (N > 0 || M > 0) runs.push(...editRunsFast(a, b, prefix, N, M));
  if (suffix > 0) runs.push({ kind: KEEP, count: suffix });
  if (!verifyKeeps(a, b, runs)) {
    // A 32-bit hash collision steered the search: redo it exactly.
    const ae = tokenizeExact(input.old);
    const be = tokenizeExact(input.new);
    return buildPatch(ae, be, runsExact(ae, be));
  }
  return buildPatch(a, b, runs);
}
