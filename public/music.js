// Background music: an electric piano, played live by Web Audio from the chart below, so there is no recording to loop.
// The chart is original. It goes round the 6-3-2-5-1 in F, and each section ends on the chord that leads back to the 6,
// so it never quite finishes. What is played over the chart changes every time.
// In an online room every device works out the same notes from the server's clock, so they all play as one.

const BPM = 68;
const BEAT = 60 / BPM;
const SECTION_MS = 32 * BEAT * 1000; // every section is 32 beats
const DRIFT = 0.85; // how often the sound sways from side to side, per second
const SWING = 0.1; // how late the off-beats fall, in beats

// name: [bass, ...the notes above it], as MIDI numbers. Each chord moves as little as possible from the one before.
const CHORDS = {
  Dm9: [38, 53, 57, 60, 64], Am7: [45, 55, 60, 64], 'Am7/low': [45, 52, 55, 60], Gm9: [43, 53, 57, 58, 62], C13: [36, 52, 57, 58, 62],
  C7b9: [36, 52, 55, 58, 61], Fmaj9: [41, 52, 55, 57, 60], Bbmaj9: [46, 50, 53, 57, 60], Em7b5: [40, 50, 55, 58, 64], A7b9: [45, 49, 55, 58, 64],
  D7b9: [38, 54, 57, 60, 63], D9: [38, 54, 57, 60, 64], Abdim7: [44, 53, 56, 59, 62], Bbm6: [46, 53, 55, 58, 61], Eb9: [39, 53, 55, 58, 61],
  'A7#5': [45, 55, 61, 65], Fm7: [41, 51, 56, 60, 63],
};

// Each bar: its chords (two share the bar), then the tune as [note, beat, length].
export const SECTIONS = {
  // 6 3 2 5 1 4, then the way back to 6
  A: [
    ['Dm9', [76, 0, 1.5], [77, 1.5, 0.5], [81, 2, 2]],
    ['Am7', [79, 0, 1.5], [76, 1.5, 0.5], [72, 2, 2]],
    ['Gm9', [74, 0, 1.5], [77, 1.5, 0.5], [81, 2, 2]],
    ['C13', [79, 0, 1], [76, 1, 1], [74, 2, 1], [69, 3, 1]],
    ['Fmaj9', [72, 0, 1], [76, 1, 3]],
    ['Bbmaj9', [74, 0, 1], [77, 1, 1], [81, 2, 2]],
    ['Em7b5', [79, 0, 1.5], [82, 1.5, 0.5], [74, 2, 2]],
    ['A7b9', [73, 0, 2], [70, 2, 1], [73, 3, 1]],
  ],
  // A phrase, the same phrase a step lower, then a line that slides down by semitones
  B: [
    ['Am7', [72, 1, 0.5], [76, 1.5, 0.5], [79, 2, 2]],
    ['D7b9', [78, 0, 1.5], [75, 1.5, 0.5], [72, 2, 2]],
    ['Gm9', [70, 1, 0.5], [74, 1.5, 0.5], [77, 2, 2]],
    ['C7b9', [76, 0, 1.5], [73, 1.5, 0.5], [70, 2, 2]],
    ['Am7/low Abdim7', [72, 0, 2], [71, 2, 2]],
    ['Gm9 C13', [70, 0, 2], [69, 2, 2]],
    ['Fmaj9', [67, 0, 1], [69, 1, 1], [72, 2, 2]],
    ['Em7b5 A7b9', [74, 0, 2], [73, 2, 2]],
  ],
  // Major 4 turning to minor 4, the wistful one
  C: [
    ['Bbmaj9', [81, 0, 2], [77, 2, 1], [74, 3, 1]],
    ['Bbm6 Eb9', [79, 0, 2], [77, 2, 1], [73, 3, 1]],
    ['Am7/low', [76, 0, 3], [72, 3, 1]],
    ['D9', [78, 0, 2], [76, 2, 2]],
    ['Gm9', [74, 0, 1], [77, 1, 1], [81, 2, 2]],
    ['C13', [82, 0, 1], [81, 1, 1], [76, 2, 2]],
    ['Fmaj9', [79, 0, 4]],
    ['A7#5', [77, 0, 2], [73, 2, 2]],
  ],
};
const ORDERS = ['AABA', 'ABCA', 'AACB', 'BACA'];

// How the music answers the end of a round or game. Chords are [name, beat, length]. Each starts from a 2 or a 4, so it
// follows on from anything, and finishes on the A7 that leads back into the piece.
const RUN = [67, 69, 70, 74, 76, 79, 81]; // up through the C13, a quarter of a beat each
const run = (from) => RUN.map((note, i) => [note, from + i * 0.25, 0.5]);
export const CADENCES = {
  // 2 5 1 with a flourish
  roundWon: { beats: 12, chords: [['Gm9', 0, 2], ['C13', 2, 2], ['Fmaj9', 4, 4], ['A7b9', 8, 4]], tune: [[74, 0, 1], [77, 1, 1], ...run(2.25), [84, 4, 3.5], [88, 4.5, 3], [82, 9, 1], [79, 10, 1], [73, 11, 1]] },
  // The same, but the 4 turns minor and it lands on the minor 1
  roundLost: { beats: 12, chords: [['Bbm6', 0, 2], ['C7b9', 2, 2], ['Fm7', 4, 4], ['A7#5', 8, 4]], tune: [[77, 0, 1.5], [73, 1.5, 0.5], [70, 2, 2], [72, 4, 1], [68, 5, 1], [67, 6, 2], [73, 10, 2]] },
  gameWon: { beats: 20, chords: [['Bbmaj9', 0, 2], ['Eb9', 2, 2], ['Am7', 4, 2], ['D9', 6, 2], ['Gm9', 8, 2], ['C13', 10, 2], ['Fmaj9', 12, 4], ['A7b9', 16, 4]],
    tune: [[81, 0, 1], [77, 1, 1], [79, 2, 1], [82, 3, 1], [79, 4, 1], [76, 5, 1], [78, 6, 1], [81, 7, 1], [74, 8, 1], [77, 9, 1], ...run(10.25), [84, 12, 3.5], [88, 12.5, 3], [91, 13, 2.5], [82, 17, 1], [79, 18, 1], [73, 19, 1]] },
  gameLost: { beats: 20, chords: [['Bbmaj9', 0, 2], ['Bbm6', 2, 2], ['Am7/low', 4, 2], ['Abdim7', 6, 2], ['Gm9', 8, 2], ['C7b9', 10, 2], ['Fm7', 12, 4], ['A7#5', 16, 4]],
    tune: [[74, 0, 2], [73, 2, 2], [72, 4, 2], [71, 6, 2], [70, 8, 2], [70, 10, 1], [73, 11, 1], [72, 12, 1], [68, 13, 1], [67, 14, 2], [73, 18, 2]] },
};
const SAX_TOP = 82; // higher than this is left to the piano
const won = (name) => name.endsWith('Won');

/** One of the cadences above, as notes like those perform() gives. */
export function performCadence(name, random = Math.random) {
  const { beats, chords, tune } = CADENCES[name];
  const soft = won(name) ? 1 : 0.8;
  const notes = [];
  const add = (note, at, length, loud) => notes.push({ note, at: at + (at % 1 === 0.5 ? SWING : 0) + random() * 0.02, length, loud: loud * soft });
  for (const [chord, at, length] of chords) {
    const [bass, ...above] = CHORDS[chord];
    add(bass, at, length * 0.95, 0.5);
    above.forEach((note, k) => add(note, at + k * (won(name) ? 0.035 : 0.09), length * 0.95, 0.32));
  }
  for (const [note, at, length] of tune) {
    add(note, at, length, length <= 0.5 ? 0.34 : 0.46);
    if (note <= SAX_TOP) notes.at(-1).sax = note;
  }
  return { notes, beats };
}

/** The next section, as notes: { note, at, length, loud } with times in beats. n counts sections from 0. mood names the
 * cadence just played, if there was one: a win goes into the main tune, a loss into the wistful section. */
export function perform(n, random = Math.random, mood = null) {
  const chance = (p) => random() < p;
  const name = mood ? (won(mood) ? 'A' : 'C') : ORDERS[Math.floor(n / 4) % ORDERS.length][n % 4];
  const out = [];
  let shift = 0; // of the tune, or null while it rests
  // sax: the note a saxophone would play instead, for the tune only
  const add = (note, at, length, loud, sax) => out.push({ sax, note, at: at + (at % 1 === 0.5 ? SWING : 0) + random() * 0.02, length, loud: loud * (0.9 + random() * 0.2) });
  SECTIONS[name].forEach(([chords, ...tune], bar) => {
    const at = bar * 4;
    const parts = chords.split(' ');
    parts.forEach((chord, i) => {
      const [bass, ...notes] = CHORDS[chord];
      const start = at + i * 2;
      const length = 4 / parts.length;
      add(bass, start, length * 0.95, 0.5);
      if (length === 4 && chance(0.35)) add(bass + 12, start + 2.5, 1.4, 0.28);
      const play = (from, long, loud) => notes.forEach((note, k) => add(note, from + k * 0.035, long, loud));
      const feel = length === 4 ? random() : 0;
      if (feel < 0.45) play(start, length * 0.95, 0.33); // held
      else if (feel < 0.75) { play(start, 2.3, 0.33); play(start + 2.5, 1.4, 0.24); } // answered
      else notes.forEach((note, k) => add(note, start + k * 0.5, length - k * 0.5, 0.32)); // spread out
    });
    // The tune comes and goes in four-bar phrases. The very first phrase is always there.
    if (bar % 4 === 0) shift = (n === 0 && bar === 0) || chance(0.68) ? (chance(0.2) ? 12 : 0) : null;
    if (shift === null) {
      // Without it, now and then, a high answer from the chord
      if (chance(0.4)) { const top = CHORDS[parts.at(-1)].slice(-2); add(top[1] + 12, at + 2.5, 1.5, 0.22); add(top[0] + 12, at + 3, 1, 0.18); }
      return;
    }
    // An octave up only where that is not shrill
    const lift = Math.max(...tune.map(([note]) => note)) <= 77 ? shift : 0;
    tune.forEach(([note, beat, length], k) => {
      if (k > 0 && k < tune.length - 1 && chance(0.12)) return; // leave a gap
      if (length >= 2 && chance(0.18)) add(note + lift - 1, at + beat - 0.09, 0.1, 0.2, note - 1); // slide up into it
      add(note + lift, at + beat, length * 0.98, lift ? 0.36 : 0.5, note);
    });
  });
  return { notes: out, beats: SECTIONS[name].length * 4, name };
}

/** The same numbers every time for the same seed, so that every device in a room makes the same choices. */
export function randomFrom(seed) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** What a room hears from this moment on the server's clock: which section, and its notes with their times on that clock. */
export function sharedSection(ms) {
  const n = Math.floor(ms / SECTION_MS);
  const { notes } = perform(n, randomFrom(n));
  return { n, notes: notes.map((x) => ({ ...x, ms: n * SECTION_MS + x.at * BEAT * 1000 })) };
}

const breath = new WeakMap();
function breathOf(ctx) {
  if (!breath.has(ctx)) {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    breath.set(ctx, buffer);
  }
  return breath.get(ctx);
}

/** One saxophone note: a reed's buzz through the horn, scooped up to pitch, with a little breath, and vibrato if it is held. */
function blow(ctx, out, { sax, length, loud }, t) {
  const f = 440 * 2 ** ((sax - 69) / 12);
  const hold = Math.max(0.09, length * BEAT);
  const end = t + hold + 0.16;
  const short = hold < 0.2;

  const reed = ctx.createOscillator();
  // How strong each harmonic is. A saxophone's second and third are nearly as strong as its first.
  reed.setPeriodicWave(ctx.createPeriodicWave(new Float32Array(13), new Float32Array([0, 1, 0.82, 0.62, 0.36, 0.3, 0.2, 0.15, 0.1, 0.08, 0.05, 0.04, 0.03])));
  reed.frequency.setValueAtTime(f * (short ? 0.99 : 0.965), t);
  reed.frequency.setTargetAtTime(f, t, short ? 0.008 : 0.028);
  if (hold > 0.7) {
    const shake = ctx.createOscillator();
    const depth = ctx.createGain();
    shake.frequency.value = 5.1;
    depth.gain.setValueAtTime(0, t + 0.35);
    depth.gain.linearRampToValueAtTime(16, t + 0.95); // hundredths of a semitone
    shake.connect(depth).connect(reed.detune);
    shake.start(t);
    shake.stop(end);
  }
  // Brightest as the note starts, like the horn opening up
  const tone = ctx.createBiquadFilter();
  tone.type = 'lowpass';
  tone.Q.value = 0.6;
  tone.frequency.setValueAtTime(900, t);
  tone.frequency.linearRampToValueAtTime(2600, t + 0.07);
  tone.frequency.setTargetAtTime(1900, t + 0.09, 0.25);
  const horn = ctx.createBiquadFilter();
  horn.type = 'peaking';
  horn.frequency.value = 1150;
  horn.Q.value = 1.1;
  horn.gain.value = 5;
  const air = ctx.createBufferSource();
  air.buffer = breathOf(ctx);
  air.loop = true;
  const hush = ctx.createBiquadFilter();
  hush.type = 'bandpass';
  hush.frequency.value = 2400;
  hush.Q.value = 0.7;
  const airLevel = ctx.createGain();
  airLevel.gain.setValueAtTime(0.1, t);
  airLevel.gain.setTargetAtTime(0.022, t + 0.03, 0.05);

  const peak = loud * 0.17;
  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(peak, t + (short ? 0.02 : 0.05));
  amp.gain.setTargetAtTime(peak * 0.78, t + 0.06, 0.2);
  amp.gain.setTargetAtTime(0, t + hold, 0.035);
  reed.connect(tone).connect(horn).connect(amp);
  air.connect(hush).connect(airLevel).connect(amp);
  amp.connect(out);
  reed.start(t);
  reed.stop(end);
  air.start(t, 0);
  air.stop(end);
}

/** Plays a note on whichever instrument it belongs to. to: { keys, sax } from amplifier(). */
function sound(ctx, to, x, t, withSax) {
  if (withSax && x.sax) blow(ctx, to.sax, x, t);
  else strike(ctx, to.keys, x, t);
}

/** One electric piano note: a soft body that brightens when struck, and the little bell of the tine. */
function strike(ctx, out, { note, length, loud }, t) {
  const f = 440 * 2 ** ((note - 69) / 12);
  const hold = length * BEAT;
  const ring = Math.min(5, 3.4 * 2 ** ((60 - note) / 24)); // low notes ring for longer
  const end = t + hold + 0.35;
  const osc = (freq) => { const o = ctx.createOscillator(); o.frequency.value = freq; o.start(t); o.stop(end); return o; };
  const level = (from, fall, to) => { const g = ctx.createGain(); g.gain.setValueAtTime(from, t); g.gain.setTargetAtTime(to, t, fall); return g; };

  const amp = ctx.createGain();
  amp.gain.setValueAtTime(0, t);
  amp.gain.linearRampToValueAtTime(loud * 0.3, t + 0.006);
  amp.gain.setTargetAtTime(0, t + 0.006, ring / 3);
  const damp = ctx.createGain();
  damp.gain.setValueAtTime(1, t + hold);
  damp.gain.linearRampToValueAtTime(0, end - 0.02);
  const body = osc(f);
  const bend = level(f * (0.5 + loud * 1.6), 0.35, f * 0.25);
  osc(f).connect(bend).connect(body.frequency);
  const tine = level(0.16 * loud, 0.07, 0);
  osc(Math.min(f * 7.01, 9000)).connect(tine).connect(amp);
  body.connect(amp).connect(damp).connect(out);
}

/** The amplifier: rounded off, drifting slowly from side to side, in a room. The saxophone stands still, further back.
 * from: when the drifting starts. */
export function amplifier(ctx, from = 0) {
  const keys = ctx.createGain();
  const soft = ctx.createBiquadFilter();
  soft.type = 'lowpass';
  soft.frequency.value = 3200;
  const pan = ctx.createStereoPanner();
  const drift = ctx.createOscillator();
  const depth = ctx.createGain();
  drift.frequency.value = DRIFT;
  depth.gain.value = 0.28;
  drift.connect(depth).connect(pan.pan);
  drift.start(from);
  const hall = ctx.createConvolver();
  const size = Math.round(ctx.sampleRate * 1.4);
  const room = ctx.createBuffer(2, size, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = room.getChannelData(c);
    for (let i = 0; i < size; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / size) ** 3;
  }
  hall.buffer = room;
  const wet = ctx.createGain();
  wet.gain.value = 0.3;
  const master = ctx.createGain();
  const sax = ctx.createGain();
  sax.connect(master);
  sax.connect(hall);
  keys.connect(soft).connect(pan).connect(master);
  pan.connect(hall).connect(wet).connect(master);
  master.connect(ctx.destination);
  return { keys, sax, master, stop: () => { drift.stop(); master.disconnect(); } };
}

/** For making a recording of a cadence. */
export function playCadence(ctx, to, name, t, withSax = false) {
  const { notes, beats } = performCadence(name);
  for (const x of notes) sound(ctx, to, x, t + x.at * BEAT, withSax);
  return t + beats * BEAT;
}

/** Plays section n at time t and returns when the next one starts. For making a recording. */
export function playSection(ctx, to, n, t, { after = null, sax = false, random = Math.random } = {}) {
  const { notes, beats } = perform(n, random, after);
  for (const x of notes) sound(ctx, to, x, Math.max(t, t + x.at * BEAT), sax);
  return t + beats * BEAT;
}

const LEVEL = 0.5;
let amp = null;
let timer = 0;
let queue = [];
let next = 0;
let began = 0; // when the section or cadence being played started
let part = null; // { keys, sax }: what it is played through, so it can be faded out for a cadence
let mood = null;
let section = 0;
let withSax = false;
let shared = null; // the room's clock, while playing along with other devices

/** Whether the saxophone takes the tune. Can change at any time. */
export const setSax = (on) => { withSax = on; };

function newPart(ctx) {
  part = { keys: ctx.createGain(), sax: ctx.createGain() };
  part.keys.connect(amp.keys);
  part.sax.connect(amp.sax);
}

/** Seconds between a sound being played and being heard, which is long on wireless speakers. */
export function latency(ctx) {
  let delay = ctx.outputLatency;
  if (!delay && ctx.getOutputTimestamp) {
    const { contextTime, performanceTime } = ctx.getOutputTimestamp();
    if (contextTime > 0) delay = ctx.currentTime - contextTime - (performance.now() - performanceTime) / 1000;
  }
  delay ||= ctx.baseLatency || 0;
  return Math.min(Math.max(delay, 0), 0.6);
}

/** Breaks off on the next beat to play a cadence, then carries on. Returns false if there is no music to do it, or if it is
 * shared: other players in the room did not all win or lose, and the music has to stay together. */
export function cadence(ctx, name, wait = 0) {
  if (!timer || shared) return false;
  const soon = ctx.currentTime + 0.1 + wait;
  const at = Math.max(soon, began + Math.ceil((soon - began) / BEAT) * BEAT);
  const old = Object.values(part);
  for (const g of old) g.gain.setTargetAtTime(0, at - 0.05, 0.12);
  setTimeout(() => old.forEach((g) => g.disconnect()), (at - ctx.currentTime + 1.5) * 1000);
  newPart(ctx);
  const { notes, beats } = performCadence(name);
  queue = notes.map((x) => ({ ...x, t: at + x.at * BEAT })).sort((a, b) => a.t - b.t);
  began = at;
  next = at + beats * BEAT;
  mood = name;
  return true;
}

/** Turns times on a shared clock (in ms) into times to play at, so that they are heard on the dot. */
function follow(ctx, clock) {
  // The sound clock moves in steps, so its furthest step in the last few seconds is the true one.
  const steps = [];
  return {
    look() {
      steps.push(ctx.currentTime - performance.now() / 1000);
      if (steps.length > 20) steps.shift();
    },
    when: (ms) => Math.max(...steps) + (performance.now() + ms - clock()) / 1000 - latency(ctx),
  };
}

/** clock: gives the room's time in ms, to play along with other devices. Without it, this device plays its own way. */
export function startMusic(ctx, clock = null) {
  if (timer && clock === shared) return;
  if (ctx.state === 'closed') return;
  stopMusic(ctx);
  shared = clock;
  const now = ctx.currentTime;
  const time = clock && follow(ctx, clock);
  time?.look();
  const period = 1000 / DRIFT;
  amp = amplifier(ctx, clock ? Math.max(now, time.when(Math.ceil((clock() + 700) / period) * period)) : 0);
  amp.master.gain.setValueAtTime(0, now);
  amp.master.gain.linearRampToValueAtTime(LEVEL, now + 2.5);
  next = now + 0.3;
  queue = [];
  mood = null;
  newPart(ctx);
  // Notes are handed over a moment before they are due, so stopping leaves nothing waiting.
  const feed = () => {
    const soon = ctx.currentTime + 1.2;
    if (next < soon) {
      const { notes, beats } = perform(section++, Math.random, mood);
      mood = null;
      const from = Math.max(next, ctx.currentTime + 0.05);
      began = from;
      queue.push(...notes.map((x) => ({ ...x, t: Math.max(from, from + x.at * BEAT) })));
      queue.sort((a, b) => a.t - b.t);
      next = from + beats * BEAT;
    }
    while (queue.length && queue[0].t < soon) { const x = queue.shift(); sound(ctx, part, x, Math.max(x.t, ctx.currentTime), withSax); }
  };
  let made = clock && Math.floor(clock() / SECTION_MS) - 1;
  const feedShared = () => {
    time.look();
    const soon = clock() + 1200;
    while (made < Math.floor(soon / SECTION_MS)) {
      made++;
      queue.push(...sharedSection((made + 0.5) * SECTION_MS).notes);
      queue.sort((a, b) => a.ms - b.ms);
    }
    while (queue.length && queue[0].ms < soon) {
      const x = queue.shift();
      const t = time.when(x.ms);
      if (t >= ctx.currentTime) sound(ctx, part, x, t, withSax); // joining part way through: anything already past is skipped
    }
  };
  const run = clock ? feedShared : feed;
  timer = setInterval(run, 300);
  run();
}

export function stopMusic(ctx) {
  if (!timer) return;
  clearInterval(timer);
  timer = 0;
  queue = [];
  const old = amp;
  old.master.gain.cancelScheduledValues(ctx.currentTime);
  old.master.gain.setTargetAtTime(0, ctx.currentTime, 0.15);
  setTimeout(() => old.stop(), 1200); // so it uses no battery while off
}
