// Music Floaters rules, cut down to what a balance check needs. Used by balance.mjs. Not the game engine.
// A card is length * 13 + note: lengths are whole, half, quarter, eighth, and notes run 0-12 from low C to high C.
// Players always spot their piles and name chords correctly. Swapping a wild in to take a plain card is left out.
// opt: anyLen (chords can mix lengths), anyRoot (level 6 chords can leave the key), keyChords (level 5 chords must fit the key),
//      noShell (level 6 chords keep their 5th), freeWild (no one-wild limit), hand (cards dealt), careless (discards at random)
const KEYS = [0, 7, 5, 2, 10, 9, 3, 4, 8, 11, 1, 6, 0],
  KN = ['C', 'G', 'F', 'D', 'Bb', 'A', 'Eb', 'E', 'Ab', 'B', 'Db', 'F#', 'C*'];
const MAJ = [0, 2, 4, 5, 7, 9, 11],
  BEATS = [4, 2, 1, 0.5];
let s = 1;
const rnd = () => {
  s |= 0;
  s = (s + 0x6d2b79f5) | 0;
  let t = Math.imul(s ^ (s >>> 15), 1 | s);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const pcCards = (l, pc) => (pc === 0 ? [l * 13, l * 13 + 12] : [l * 13 + pc]);
const TRI = [
    [0, 4, 7],
    [0, 3, 7],
  ],
  SEV = [
    [0, 4, 7, 11],
    [0, 3, 7, 10],
    [0, 4, 7, 10],
  ],
  SIX = [
    [0, 4, 7, 9],
    [0, 3, 7, 9],
  ],
  NIN = SEV.map((x) => [...x, 2]);
const no5 = (x) => x.filter((i) => i !== 7);
function rules(level, round, opt) {
  // level 0 = original Floaters
  const base = level === 0,
    tonic = KEYS[round],
    wild = base ? round : round === 12 ? 12 : tonic;
  const inKey = (n) => MAJ.includes(((n % 12) - tonic + 12) % 12);
  const T = [];
  const chordOK = new Set();
  const notes = base ? 13 : 12;
  for (let n = 0; n < notes; n++) {
    const slot = (l) => (base ? [l * 13 + n] : pcCards(l, n));
    for (const ls of [
      [0, 1, 2],
      [0, 1, 3],
      [0, 2, 3],
      [1, 2, 3],
      [0, 1, 2, 3],
    ])
      T.push({ k: 'set', n, ls, slots: ls.map(slot) });
  }
  const line = [];
  for (let n = 0; n < 13; n++) if (level < 2 || inKey(n)) line.push(n);
  for (let l = 0; l < 4; l++)
    for (let i = 0; i < line.length; i++)
      for (let j = i + 3; j <= line.length; j++) T.push({ k: 'run', l, i, j, slots: line.slice(i, j).map((n) => [l * 13 + n]) });
  if (level >= 3) {
    let types = TRI.map((t) => [t, 0]);
    if (level >= 5) types.push(...SEV.map((t) => [t, 1]));
    if (level >= 6)
      types.push(...(opt.noShell ? [] : [...SEV, ...SIX, ...NIN].map((t) => [no5(t), 1])), ...[...SIX, ...NIN].map((t) => [t, 1]));
    for (let r = 0; r < 12; r++)
      for (const [t, ext] of types) {
        const pcs = t.map((i) => (i + r) % 12);
        if ((level < 5 || (level === 6 && !opt.anyRoot) || opt.keyChords) && !pcs.every(inKey)) continue;
        const key = r + ':' + [...pcs].sort((a, b) => a - b);
        chordOK.add(key);
        if (opt.anyLen) T.push({ k: 'chord', r, pcs, ext, slots: pcs.map((p) => [0, 1, 2, 3].flatMap((l) => pcCards(l, p))) });
        else for (let l = 0; l < 4; l++) T.push({ k: 'chord', l, r, pcs, ext, slots: pcs.map((p) => pcCards(l, p)) });
      }
  }
  const by = Array.from({ length: 52 }, () => []);
  for (const t of T) if (t.slots.length === 3) for (const sl of t.slots) for (const c of sl) by[c].push([t, sl]);
  return { level, base, wild, line, T, by, chordOK, inKey, opt };
}
const cache = {};
const getRules = (l, r, o) => (cache[l + '|' + r + '|' + JSON.stringify(o)] ??= rules(l, r, o));
const isW = (R, c) => c % 13 === R.wild;
// fill a template from hand; null if impossible
function fill(R, t, has, nW, must) {
  const cards = [];
  let used = 0,
    miss = 0,
    m = must == null;
  for (const sl of t.slots) {
    let g = -1;
    for (const c of sl) if (has[c] && (g < 0 || c === must)) g = c;
    cards.push(g);
    if (g < 0) {
      if (++miss > nW) return null;
    } else {
      if (isW(R, g)) used++;
      if (g === must) m = true;
    }
  }
  if (miss > nW - used) return null;
  if (t.k === 'chord' && !R.opt.freeWild && miss > 1) return null;
  if (t.slots.length === miss) return null;
  if (miss) {
    for (let c = R.wild; c < 52 && miss; c += 13)
      if (has[c] && !cards.includes(c)) {
        const i = cards.indexOf(-1);
        if (i < 0) break;
        cards[i] = c;
        if (c === must) m = true;
      }
  }
  return m ? { t, cards, miss } : null;
}
function best(R, p, must, maxN) {
  let b = null,
    bv = -1e9;
  const has = p.has;
  let nW = 0;
  for (let c = R.wild; c < 52; c += 13) nW += has[c];
  for (const t of R.T) {
    if (t.slots.length > maxN) continue;
    const f = fill(R, t, has, nW, must);
    if (!f) continue;
    const v = t.slots.length * 10 - f.miss * 6 + rnd() + (p.want && p.want(t) ? 25 : 0);
    if (v > bv) {
      bv = v;
      b = f;
    }
  }
  return b;
}
// ways to add single card c to pile
function addTo(R, pl, c) {
  const w = isW(R, c),
    l = (c / 13) | 0,
    n = c % 13;
  if (pl.k === 'set') {
    if (pl.ls.length >= 4) return null;
    const free = [0, 1, 2, 3].filter((x) => !pl.ls.includes(x));
    if ((R.base ? n === pl.n : n % 12 === pl.n) && free.includes(l)) return { ls: l, nat: true };
    return w ? { ls: free[0], nat: false } : null;
  }
  if (pl.k === 'run') {
    for (const at of [pl.i - 1, pl.j]) {
      if (at < 0 || at >= R.line.length) continue;
      if (c === pl.l * 13 + R.line[at]) return { at, nat: true };
    }
    if (w) for (const at of [pl.i - 1, pl.j]) if (at >= 0 && at < R.line.length) return { at, nat: false };
    return null;
  }
  const ok = (pc) => !pl.pcs.includes(pc) && R.chordOK.has(pl.r + ':' + [...pl.pcs, pc].sort((a, b) => a - b));
  if ((R.opt.anyLen || l === pl.l) && ok(n % 12)) return { pc: n % 12, nat: true };
  if (w && (R.opt.freeWild || !pl.st.some((x) => x.w))) for (let pc = 0; pc < 12; pc++) if (ok(pc)) return { pc, nat: false };
  return null;
}
function doAdd(R, pl, c, a) {
  let need;
  if (pl.k === 'set') {
    pl.ls.push(a.ls);
    need = R.base ? [a.ls * 13 + pl.n] : pcCards(a.ls, pl.n);
  } else if (pl.k === 'run') {
    if (a.at < pl.i) pl.i--;
    else pl.j++;
    need = [pl.l * 13 + R.line[a.at]];
  } else {
    pl.pcs.push(a.pc);
    pl.ext = 1;
    need = R.opt.anyLen ? [0, 1, 2, 3].flatMap((l) => pcCards(l, a.pc)) : pcCards(pl.l, a.pc);
  }
  pl.st.push({ c, w: !a.nat, need });
}
const cnt = (p) => {
  let n = 0;
  for (let c = 0; c < 52; c++) n += p.has[c];
  return n;
};
function act(R, G, p, must) {
  // lay everything possible, keep one to discard; returns whether must was used
  const st = p.st;
  let used = must == null;
  const forced = () => (used ? null : must);
  for (let guard = 0; guard < 40; guard++) {
    let n = cnt(p);
    if (n < 2) break;
    let did = false;
    if (p.down)
      for (const pl of G.piles)
        for (const x of pl.st)
          if (x.w)
            for (const c of x.need)
              if (p.has[c] && !isW(R, c) && x.w) {
                p.has[c] = 0;
                p.has[x.c] = 1;
                x.c = c;
                x.w = false;
                st.swaps++;
                if (c === must) used = true;
                did = true;
              }
    const f = best(R, p, forced(), n - 1);
    if (f) {
      for (const c of f.cards) {
        p.has[c] = 0;
        if (c === must) used = true;
      }
      const t = f.t;
      G.piles.push({
        k: t.k,
        n: t.n,
        ls: t.ls && [...t.ls],
        l: t.l,
        i: t.i,
        j: t.j,
        r: t.r,
        pcs: t.pcs && [...t.pcs],
        ext: t.ext,
        st: t.slots.map((sl, i) => ({ c: f.cards[i], w: !sl.includes(f.cards[i]), need: sl })),
      });
      p.down = true;
      st[t.k]++;
      if (t.ext) {
        st.ext++;
        st.extLaid++;
      }
      continue;
    }
    if (p.down) {
      const order = [];
      for (let c = 0; c < 52; c++) if (p.has[c]) order.push(c);
      if (!used) order.sort((a, b) => (b === must) - (a === must));
      for (const c of order) {
        if (cnt(p) < 2) break;
        if (isW(R, c) && cnt(p) > 3) continue;
        for (const pl of G.piles) {
          const a = addTo(R, pl, c);
          if (a) {
            doAdd(R, pl, c, a);
            p.has[c] = 0;
            if (c === must) used = true;
            st.adds++;
            if (pl.k === 'chord') st.ext++;
            did = true;
            break;
          }
        }
      }
    }
    if (!did) break;
  }
  return used;
}
const canUse = (R, G, p, c) => {
  p.has[c] = 1;
  const n = cnt(p);
  let ok = !!best(R, { has: p.has }, c, n - 1);
  if (!ok && p.down) ok = G.piles.some((pl) => addTo(R, pl, c));
  p.has[c] = 0;
  return ok;
};
function discard(R, p, careless) {
  let b = -1,
    bv = 1e9;
  for (let c = 0; c < 52; c++)
    if (p.has[c]) {
      let v;
      if (isW(R, c)) v = 1000;
      else if (careless) v = rnd();
      else {
        v = -BEATS[(c / 13) | 0] * 0.3 + rnd() * 0.01;
        for (const [t, sl] of R.by[c]) {
          let h = 0;
          for (const x of t.slots) if (x !== sl && x.some((q) => p.has[q])) h++;
          v += h === 2 ? 4 : h;
        }
      }
      if (v < bv) {
        bv = v;
        b = c;
      }
    }
  p.has[b] = 0;
  return b;
}
const shuf = (a) => {
  for (let i = a.length - 1; i > 0; i--) {
    const j = (rnd() * (i + 1)) | 0;
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};
export function round(level, r, n, opt = {}, want = null) {
  const R = getRules(level, r, opt);
  let deck = shuf([...Array(52).keys()]);
  const G = { piles: [] };
  const P = Array.from({ length: n }, (_, i) => ({
    has: new Uint8Array(52),
    down: false,
    want: i === 0 ? want : null,
    st: { set: 0, run: 0, chord: 0, ext: 0, extLaid: 0, adds: 0, swaps: 0 },
  }));
  for (let i = 0; i < (opt.hand || 7); i++) for (const p of P) p.has[deck.pop()] = 1;
  const heap = [deck.pop()];
  const open = !!best(R, { has: P[0].has }, null, (opt.hand || 7) - 1);
  let turns = 0,
    resh = 0,
    first = (rnd() * n) | 0,
    win = -1,
    firstLay = 0;
  for (let k = first; ; k = (k + 1) % n) {
    const p = P[k];
    turns++;
    let must = null;
    const top = heap[heap.length - 1];
    if (heap.length && canUse(R, G, p, top)) {
      heap.pop();
      p.has[top] = 1;
      must = top;
    } else {
      if (!deck.length) {
        if (++resh > 6) break;
        const t = heap.pop();
        deck = shuf(heap.splice(0));
        heap.push(t);
      }
      if (deck.length) p.has[deck.pop()] = 1;
    }
    if (!act(R, G, p, must) && must != null) bad++;
    heap.push(discard(R, p, opt.careless));
    if (cnt(p) === 0) {
      win = k;
      break;
    }
  }
  let held = [0, 0];
  const pts = P.map((p) => {
    let v = 0;
    for (let c = 0; c < 52; c++)
      if (p.has[c]) {
        v += isW(R, c) ? 6 : BEATS[(c / 13) | 0];
        if (!isW(R, c)) held[R.inKey(c % 13) ? 0 : 1]++;
      }
    return v;
  });
  let tot = P.reduce((a, p) => a + cnt(p), 0) + deck.length + heap.length + G.piles.reduce((a, x) => a + x.st.length, 0);
  if (tot !== 52) throw Error('cards ' + tot);
  return { open, turns: turns / n, win, resh, pts, P, held, R };
}
export let bad = 0;
export const seed = (x) => {
  s = x;
};
export { KN, KEYS, rules, best, getRules };
