// Sound effects, made from scratch with Web Audio, so there are no recordings to download.
// soundsFor() decides what to play by comparing the table before and after a move; play() makes the noise.
import { isHomeSet, isWild, leaders } from './engine.js';
import { lengthOf, noteOf, rulesOf } from './theory.js';
import { cadence, latency, startMusic, stopMusic } from './music.js';

/** What a player should hear when the view changes from old to v: [name, detail] in order. old is null for a new table. */
export function soundsFor(old, v) {
  const fresh = !old || old.round !== v.round || v.scores.length < old.scores.length;
  if (fresh) return v.phase === 'play' && v.log.length <= 1 ? [['deal'], ['discard'], ...(v.turn === v.seat ? [['turn']] : [])] : [];
  const out = [];
  const rules = rulesOf(v);
  if (v.wrong && v.wrong.n !== old.wrong?.n) out.push(['wrong']);
  if (v.deckCount > old.deckCount) out.push(['shuffle']);
  const held = (x) => (x.mustPlay ?? null) !== null;
  if (held(v) && !held(old)) out.push(['take']);
  else if (v.drawn && !old.drawn) out.push(['draw']);
  for (const p of v.piles) {
    const was = old.piles.find((q) => q.id === p.id);
    if (was && String(was.cards) === String(p.cards)) continue;
    const added = p.cards.length - (was?.cards.length ?? 0);
    if (isHomeSet(p, rules)) out.push(['sink']);
    else {
      out.push(['lay', Math.max(1, added)]);
      const wild = (q) => (q ? q.cards.filter((_, i) => isWild(q, i, rules)).length : 0);
      if (wild(p) !== wild(was)) out.push(['float']);
      out.push(['pile', tuneOf(p, rules)]);
    }
  }
  if (v.discardCount > old.discardCount) out.push([held(old) && !held(v) && v.turn === old.turn && v.phase === 'play' ? 'draw' : 'discard']);
  if (v.phase !== old.phase && v.phase === 'gameEnd') out.push([leaders(v).includes(v.seat) ? 'gameWon' : 'gameLost']);
  else if (v.phase !== old.phase && v.phase !== 'play') {
    if (v.winner !== null) out.push([v.winner === v.seat ? 'roundWon' : 'roundLost']); // quiet if a stuck round is shared
  }
  else if (v.turn === v.seat && old.turn !== v.seat) out.push(['turn']);
  return out;
}

/** How a pile sounds: { notes: places above low C, length, together: whether they end as a chord }. A wild sounds as the note it stands for. */
export function tuneOf(pile, rules) {
  const notes = pile.cards.map((c, i) => {
    if (!isWild(pile, i, rules)) return noteOf(c);
    if (pile.type === 'run') return rules.line[pile.start + i];
    return pile.type === 'set' ? pile.note : pile.notes[i];
  });
  if (pile.type !== 'set') return { notes: notes.sort((a, b) => a - b), lengths: notes.map(() => pile.length), together: pile.type === 'chord' };
  // Longest first. A wild takes a length the others have left.
  const own = pile.cards.map((c, i) => (isWild(pile, i, rules) ? null : lengthOf(c)));
  const free = [0, 1, 2, 3].filter((l) => !own.includes(l));
  const order = notes.map((note, i) => [own[i] ?? free.shift(), note]).sort((a, b) => a[0] - b[0]);
  return { notes: order.map(([, note]) => note), lengths: order.map(([l]) => l), together: false };
}

// ---------- Making the sounds ----------
const vary = (x, by = 0.12) => x * (1 + (Math.random() * 2 - 1) * by);
const noises = new WeakMap();
function noiseOf(ctx) {
  if (!noises.has(ctx)) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    noises.set(ctx, buffer);
  }
  return noises.get(ctx);
}
function envelope(ctx, out, t, length, gain, attack) {
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, t + length);
  g.connect(out);
  return g;
}
/** Filtered noise: paper, air and water. */
function hiss([ctx, out], t, length, gain, { type = 'bandpass', from, to = from, q = 0.8, attack = 0.004 }) {
  const source = ctx.createBufferSource();
  source.buffer = noiseOf(ctx);
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.Q.value = q;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + length);
  source.connect(filter).connect(envelope(ctx, out, t, length, gain, attack));
  source.start(t, Math.random() * 0.5);
  source.stop(t + length + 0.02);
}
function tone([ctx, out], t, length, gain, { from, to = from, type = 'sine', attack = 0.004 }) {
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  osc.connect(envelope(ctx, out, t, length, gain, attack));
  osc.start(t);
  osc.stop(t + length + 0.02);
}

const slide = (at, t, gain = 0.75) => hiss(at, t, vary(0.13), gain, { from: vary(1700), to: vary(4200), attack: 0.03 });
/** Takes the weight out of whatever is played through it. */
function light([ctx, out], below) {
  const filter = ctx.createBiquadFilter();
  filter.type = 'highpass';
  filter.frequency.value = below;
  filter.connect(out);
  return [ctx, filter];
}
/** A card landing on felt. */
function land(at, t, gain = 1) {
  hiss(at, t, 0.065, 1.3 * gain, { type: 'lowpass', from: vary(2400), to: 700 });
  hiss(at, t, 0.022, 0.6 * gain, { from: vary(3400) });
  tone(at, t, 0.07, 0.2 * gain, { from: vary(300), to: 170 }); // any lower is lost on a phone's speaker
}
/** A soft wooden bar, like a marimba. */
function bar(at, t, note, gain = 0.3, length = 0.55) {
  tone(at, t, length, gain, { from: note });
  tone(at, t, length * 0.3, gain * 0.28, { from: note * 3.98 });
}
const notes = (at, t, list, step, gain, length) => list.forEach((n, i) => bar(at, t + i * step, n, gain, length));
const [G3, C4, E4, G4, A4, C5, E5, G5, C6, E6] = [196, 261.6, 329.6, 392, 440, 523.3, 659.3, 784, 1046.5, 1318.5];

/** Each returns how long to leave before the next sound. */
export const SOUNDS = {
  // One unbroken brush of card on felt, swelling a little with each of the seven cards the 3D table deals, 0.09s apart
  deal(at, t) {
    const [ctx, out] = light(at, 900);
    const start = t + 0.12;
    const length = 1.05;
    const source = ctx.createBufferSource();
    source.buffer = noiseOf(ctx);
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 0.7;
    const level = ctx.createGain();
    const steps = 211;
    const shape = (f) => Float32Array.from({ length: steps }, (_, i) => {
      const s = (i / (steps - 1)) * length;
      const swell = s < 0.72 ? 0.5 - 0.5 * Math.cos((2 * Math.PI * s) / 0.09) : 0;
      return f(Math.sin((Math.PI * s) / length) ** 0.8, swell);
    });
    level.gain.setValueCurveAtTime(shape((arc, swell) => 0.5 * arc * (0.72 + 0.28 * swell)), start, length);
    filter.frequency.setValueCurveAtTime(shape((arc, swell) => 2100 + 900 * arc + 500 * swell), start, length);
    source.connect(filter).connect(level).connect(out);
    source.start(start, Math.random() * 0.3);
    source.stop(start + length);
    return 1.25;
  },
  shuffle(at, t) {
    for (let i = 0; i < 26; i++) hiss(at, t + 0.6 * (i / 26) ** 0.8, 0.022, 0.14 + 0.1 * Math.sin((Math.PI * i) / 26), { from: vary(2600, 0.25), q: 1.2 });
    land(light(at, 500), t + 0.68, 0.7);
    return 0.85;
  },
  draw(at, t) { slide(at, t); return 0.18; },
  take(at, t) { slide(at, t); hiss(at, t, 0.02, 0.25, { from: 3000 }); return 0.18; },
  lay(at, t, cards) {
    // The last card has the weight
    const crisp = light(at, 600);
    for (let i = 0; i < cards; i++) land(i < cards - 1 ? crisp : at, t + i * 0.085, 0.8);
    return cards * 0.085 + 0.05;
  },
  /** The pile's own notes, keeping whole notes four times as long as quarters near enough, but never so long that the game waits. */
  pile(at, t, { notes: list, lengths, together }) {
    const step = [0.5, 0.36, 0.25, 0.17];
    const ring = [1.8, 1.2, 0.7, 0.4];
    const pitch = (note) => 261.63 * 2 ** (note / 12);
    let at0 = t + 0.05;
    list.forEach((note, i) => { bar(at, at0, pitch(note), 0.3, ring[lengths[i]]); at0 += step[lengths[i]]; });
    if (together) {
      list.forEach((note) => bar(at, at0, pitch(note), 0.18, Math.max(ring[lengths[0]], 0.9)));
      at0 += 0.6;
    }
    return at0 - t;
  },
  // A chord with the wrong name: two notes that rub
  wrong(at, t) { notes(at, t, [277.2, C4], 0.16, 0.24, 0.5); return 0.6; },
  discard(at, t) { land(at, t); return 0.3; },
  // A wild going into play, or changing hands: light notes that rise like bubbles
  float(at, t) {
    [E5, G5, C6, E6].forEach((n, i) => tone(at, t + i * 0.065, 0.42, 0.11, { from: n * 0.97, to: n * 1.01, attack: 0.015 }));
    return 0.4;
  },
  // A set of home notes, which nobody can take: down it goes
  sink(at, t) {
    for (let i = 0; i < 3; i++) land(at, t + i * 0.085, 0.8);
    tone(at, t + 0.28, 0.8, 0.36, { from: 420, to: 90, attack: 0.03 });
    hiss(at, t + 0.28, 0.75, 0.4, { type: 'lowpass', from: 1300, to: 180, attack: 0.05 });
    [0.62, 0.76, 0.86, 1.0].forEach((d) => { const f = vary(420, 0.25); tone(at, t + d, 0.09, 0.16, { from: f, to: f * 2.1, attack: 0.01 }); });
    return 1.2;
  },
  turn(at, t) { notes(at, t, [G4, C5], 0.13, 0.19); return 0.5; },
  roundWon(at, t) { notes(at, t, [C5, E5, G5, C6], 0.1, 0.27); return 0.9; },
  roundLost(at, t) { notes(at, t, [A4, E4, C4], 0.17, 0.24, 0.7); return 0.9; },
  gameWon(at, t) {
    notes(at, t, [G4, C5, E5, G5], 0.12, 0.27);
    notes(at, t + 0.62, [E5, G5, C6], 0.12, 0.27);
    [C4, C5, E5, G5, C6].forEach((n) => bar(at, t + 1.05, n, 0.16, 1.5));
    return 2.6;
  },
  gameLost(at, t) {
    notes(at, t, [G4, E4, C4], 0.2, 0.24, 0.7);
    [G3, C4, E4].forEach((n) => bar(at, t + 0.7, n, 0.15, 1.3));
    return 2;
  },
  pop(at, t) { tone(at, t, 0.09, 0.3, { from: vary(420), to: 880 }); return 0.1; },
  pick(at, t) { hiss(at, t, 0.035, 0.5, { from: vary(2300) }); tone(at, t, 0.045, 0.2, { from: vary(520), to: 380 }); return 0.05; },
};

/** Everything goes through a little of the room's echo, then a limiter so sounds on top of each other do not crackle. */
export function output(ctx) {
  const mix = ctx.createGain();
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -10;
  limit.ratio.value = 12;
  limit.attack.value = 0.002;
  const echo = ctx.createConvolver();
  const length = Math.round(ctx.sampleRate * 0.35);
  const room = ctx.createBuffer(2, length, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = room.getChannelData(c);
    for (let i = 0; i < length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / length) ** 4;
  }
  echo.buffer = room;
  const wet = ctx.createGain();
  wet.gain.value = 0.16;
  mix.connect(limit);
  mix.connect(echo).connect(wet).connect(limit);
  limit.connect(ctx.destination);
  return mix;
}

let ctx = null;
let out = null;
let tapped = -Infinity;

/** Music while it is wanted and the app is on screen. Needs a tap first, like everything else. clock: see startMusic(). */
export function music(on, clock) {
  if (!ctx) return;
  if (on && !document.hidden && ctx.state === 'running') startMusic(ctx, clock);
  else stopMusic(ctx);
}

/** Browsers only allow sound after a tap, and phones stop it when the app is left, so call this on every tap. */
export function wakeSound(onReady) {
  tapped = performance.now();
  if (!ctx) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    // Plays along with the player's music, and stays quiet when an iPhone is on silent
    if (navigator.audioSession) navigator.audioSession.type = 'ambient';
    ctx = new Context();
    out = output(ctx);
    ctx.addEventListener('statechange', onReady);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
}

/** Has the music answer the end of a round or game, instead of its sound effect. Returns whether it did. */
export const answer = (name, wait) => Boolean(ctx) && ctx.state === 'running' && !document.hidden && cadence(ctx, name, wait);

/** Seconds before this device's speaker is heard. */
export const speakerDelay = () => (ctx ? latency(ctx) : 0);

/** Plays [name, detail] sounds one after another, starting after some seconds. */
export function play(list, wait = 0) {
  // Anything asked for while sound is not allowed would all come out at once later on.
  if (!ctx || document.hidden || (ctx.state !== 'running' && performance.now() - tapped > 1000)) return;
  let t = ctx.currentTime + 0.01 + wait;
  for (const [name, detail] of list) t += SOUNDS[name]([ctx, out], t, detail);
}
