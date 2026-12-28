// Plays the draft rules against themselves to check their balance: npm run balance [rounds per test, default 300]
// Results and what they led to: docs/Balance.md
import { round, seed, KN, getRules } from './balance-model.mjs';
const N = +process.argv[2] || 300;
const pc = (x) => (100 * x).toFixed(0).padStart(4) + '%';
const keys = [[0], [0, 1, 2], [0, 1, 2, 3, 4], [0, 1, 2, 3, 4], [...Array(13).keys()], [0, 1, 2, 3, 4], [...Array(13).keys()]];
keys[0] = keys[4];
function stat(level, n, opt, ks, NN = N) {
  let a = { o: 0, nl: 0, cap: 0, s: 0, r: 0, c: 0, e: 0, pts: 0, h: [0, 0], T: [], w: 0, seats: 0, g: 0 };
  for (const k of ks)
    for (let i = 0; i < NN; i++) {
      const x = round(level, k, n, opt);
      a.g++;
      a.o += x.open;
      a.T.push(x.turns);
      if (x.win < 0) a.cap++;
      for (const p of x.P) {
        a.seats++;
        a.nl += !p.down;
        a.s += p.st.set;
        a.r += p.st.run;
        a.c += p.st.chord;
        a.e += p.st.ext;
      }
      a.pts += x.pts.reduce((q, w) => q + w, 0) / (n - 1);
      a.h[0] += x.held[0];
      a.h[1] += x.held[1];
    }
  a.T.sort((x, y) => x - y);
  const L = a.s + a.r + a.c;
  return `open${pc(a.o / a.g)} never-laid${pc(a.nl / a.seats)} capped ${((100 * a.cap) / a.g).toFixed(1)}% turns med ${a.T[a.T.length >> 1].toFixed(1)} p90 ${a.T[(a.T.length * 0.9) | 0].toFixed(1)} sets${pc(a.s / L)} runs${pc(a.r / L)} chords${pc(a.c / L)} pts ${(a.pts / a.g).toFixed(1)} offkey-held${pc(a.h[1] / (a.h[0] + a.h[1]))}`;
}
seed(1);
console.log('LEVELS (0 = original Floaters)');
for (const n of [2, 3, 4])
  for (let l = 0; l < 7; l++) console.log(n + 'p L' + l, stat(l, n, {}, keys[l], Math.ceil((N * 5) / keys[l].length)));
console.log('KEYS 3p L4');
for (let k = 0; k < 13; k++) console.log(KN[k].padEnd(3), stat(4, 3, {}, [k], N * 2));
console.log('VARIANTS 3p');
for (const [l, o] of [
  [6, { anyRoot: 1 }],
  [5, { keyChords: 1 }],
  [6, { hand: 9 }],
  [3, { anyLen: 1 }],
  [5, { anyLen: 1 }],
  [5, { freeWild: 1 }],
  [6, { freeWild: 1 }],
  [2, { careless: 1 }],
  [3, { careless: 1 }],
])
  console.log('L' + l, JSON.stringify(o), stat(l, 3, o, keys[l], Math.ceil((N * 5) / keys[l].length)));
for (const [l, o] of [
  [6, { anyRoot: 1 }],
  [5, { keyChords: 1 }],
])
  console.log('2p L' + l, JSON.stringify(o), stat(l, 2, o, keys[l], Math.ceil((N * 5) / keys[l].length)));
console.log('GOALS story = 2 players, whole game; neutral / seeking / careless+seeking');
const G = {
  2: [(t) => t.k === 'run', (a) => a.reduce((q, p) => q + p.st.run, 0), 2],
  3: [(t) => t.k === 'chord', (a) => a.reduce((q, p) => q + p.st.chord, 0), 2],
  4: [
    (t) => t.k !== 'set',
    (a) => a.filter((p, i) => p.st.run + p.st.chord > 0).length - +(a[0].st.run + a[0].st.chord > 0 && a[12].st.run + a[12].st.chord > 0),
    6,
  ],
  5: [(t) => t.k === 'chord', (a) => a.reduce((q, p) => q + p.st.chord, 0), 5],
  6: [(t) => t.k === 'chord' && t.ext, (a) => a.reduce((q, p) => q + p.st.extLaid, 0), 8],
};
for (const l of [2, 3, 4, 5, 6]) {
  const [w, f, g] = G[l];
  let out = 'L' + l + ' goal ' + g + ': ';
  for (const [wa, o] of [
    [null, {}],
    [w, {}],
    [w, { careless: 1 }],
  ]) {
    let H = [],
      ok = 0,
      sum = 0,
      win = 0,
      both = 0;
    const M = N;
    for (let i = 0; i < M; i++) {
      let a = [],
        me = 0,
        op = 0;
      for (const k of keys[l]) {
        const x = round(l, k, 2, o, wa);
        a.push(x.P[0]);
        me += x.pts[0];
        op += x.pts[1];
      }
      const v = f(a);
      sum += v;
      H[v] = (H[v] || 0) + 1;
      ok += v >= g;
      win += me < op;
      both += me < op && v >= g;
    }
    out += ` met${pc(ok / M)} avg ${(sum / M).toFixed(1)} beat${pc(win / M)} both${pc(both / M)} >=2:${pc(1 - ((H[0] || 0) + (H[1] || 0)) / M)} |`;
  }
  console.log(out);
}

for (const [l, o] of [
  [3, {}],
  [5, {}],
  [6, {}],
  [6, { anyRoot: 1 }],
]) {
  const R = getRules(l, 1, o);
  let ok = 0,
    all = 0,
    amb = 0;
  for (let a = 0; a < 12; a++)
    for (let b = a + 1; b < 12; b++)
      for (let c = b + 1; c < 12; c++) {
        all++;
        const v = [...R.chordOK].filter((x) => x.split(':')[1] === [a, b, c] + '').length;
        ok += v > 0;
        amb += v > 1;
      }
  console.log('triples L' + l, JSON.stringify(o), ok + '/' + all, 'ambiguous', amb);
}
