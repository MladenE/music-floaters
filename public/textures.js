// The cards and every other surface are drawn here on canvases, so there are no image files to download.
// Used by the 3D table and by the plain page.
import { rankLabel, rankOf, suitOf } from './engine.js';

const INK = '#17161a'; const PAPER = '#dfe4da'; const BLUSH = '#f0cfc4';
const PINK = '#d31b6b'; const TEAL = '#1fa6a5'; const YELLOW = '#e9ad25';

export const CARD_RATIO = 1.42;
const W = 256; const H = Math.round(W * CARD_RATIO);

export function canvas(w, h, draw) {
  const el = document.createElement('canvas');
  el.width = w;
  el.height = h;
  draw(el.getContext('2d'), w, h);
  return el;
}

// Each suit fits a 100 x 100 box round its middle.
const SUITS = [
  'M0-50C12-30 46-12 46 14C46 38 18 42 7 24C8 38 14 46 22 50H-22C-14 46-8 38-7 24C-18 42-46 38-46 14C-46-12-12-30 0-50Z',
  'M0 48C-10 26-48 4-48-20C-48-50-10-54 0-26C10-54 48-50 48-20C48 4 10 26 0 48Z',
  'M-20-26A20 20 0 1 1 13-9A21 21 0 1 1 7 22C8 37 14 46 22 50H-22C-14 46-8 37-7 22A21 21 0 1 1-13-9A20 20 0 0 1-20-26Z',
  'M0-50C10-32 24-14 38 0C24 14 10 32 0 50C-10 32-24 14-38 0C-24-14-10-32 0-50Z',
].map((d) => new Path2D(d));

function suitAt(ctx, suit, x, y, size, color) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 100, size / 100);
  ctx.fillStyle = color;
  ctx.fill(SUITS[suit]);
  ctx.restore();
}

// ---------- Jack, queen and king: line drawings in profile ----------
const FACE = 'M60 118C52 134 51 148 53 160L40 186Q39 193 52 194L50 202Q41 207 50 212Q45 218 53 223Q51 240 68 243C88 244 104 234 114 220L132 140L110 108Z';
const NECK = 'M78 236C80 256 76 268 66 280L142 284C128 268 122 246 122 216Z';
const ROBE = 'M-8 372C0 316 34 288 68 274L98 300L138 272C186 284 214 318 222 372Z';
const PEOPLE = {
  11: {
    hair: 'M58 116C96 96 158 100 168 148C176 186 176 214 196 226C184 248 148 250 132 228C120 210 124 184 112 168C104 150 78 146 58 116Z',
    strands: ['M84 122C120 126 142 150 144 190C145 212 152 224 166 230', 'M110 114C146 126 158 152 160 188C162 206 168 216 178 222'],
    hat: 'M44 120C24 70 92 34 158 56C204 72 200 116 172 128C132 104 88 104 44 120Z',
    trim: ['M48 106C92 88 138 90 178 114'],
    feather: 'M146 70C150 26 186-2 228 4C222 44 192 72 146 70Z',
    quill: 'M150 68C170 44 192 26 220 10',
  },
  12: {
    hair: 'M58 118C96 94 166 98 174 158C180 196 172 214 200 232C212 262 184 286 156 274C126 262 134 222 130 200C126 176 104 164 98 148C84 146 66 138 58 118Z',
    strands: ['M80 124C122 122 148 146 150 184C150 200 148 212 152 222', 'M106 114C150 118 166 148 166 186'],
    hat: 'M54 114L34 56L74 82L92 36L118 76L150 38L158 84L196 62L176 124C136 92 92 92 54 114Z',
    balls: [[34, 52], [92, 30], [151, 32], [198, 57]],
    trim: ['M50 98C92 76 138 78 180 106'],
    curl: [172, 246], ear: [116, 214],
  },
  13: {
    hair: 'M58 116C96 96 164 98 172 152C176 190 168 220 188 246C166 262 134 250 130 220C128 196 118 170 104 152C88 148 68 140 58 116Z',
    strands: ['M88 122C124 126 146 150 148 188C149 212 154 228 164 238', 'M114 116C150 126 160 154 160 190'],
    hat: 'M52 116L38 44L74 74L108 26L142 72L188 46L178 126C136 94 92 94 52 116Z',
    balls: [[38, 40], [108, 20], [190, 42]],
    trim: ['M48 98C92 78 138 80 182 108', 'M46 84C92 62 138 64 184 94'],
    beard: 'M126 178C134 236 122 292 74 304C48 286 40 246 50 220C60 224 70 218 76 206C94 208 112 198 126 178Z',
    beardLines: ['M66 232C62 252 66 272 76 286', 'M88 224C86 248 88 264 92 280', 'M108 212C110 232 108 250 104 264'],
    moustache: 'M46 200C58 192 78 196 88 214C72 216 56 214 46 200Z',
  },
};
for (const p of Object.values(PEOPLE)) {
  for (const k of ['hair', 'hat', 'feather', 'quill', 'beard', 'moustache', 'face', 'neck', 'lobe', 'brow', 'mouth']) if (p[k]) p[k] = new Path2D(p[k]);
  for (const k of ['strands', 'trim', 'beardLines', 'lines']) if (p[k]) p[k] = p[k].map((d) => new Path2D(d));
}
const [face, neck, robe] = [FACE, NECK, ROBE].map((d) => new Path2D(d));

function person(ctx, rank, suit, main, paper, place = [82, 34, 0.93]) {
  const p = PEOPLE[rank];
  const fill = (path, color) => { ctx.fillStyle = color; ctx.fill(path); };
  const line = (path, color = INK, width = 8) => { ctx.strokeStyle = color; ctx.lineWidth = width; ctx.stroke(path); };
  const dot = (x, y, r, color, ring) => {
    ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = color; ctx.fill();
    if (ring) { ctx.strokeStyle = INK; ctx.lineWidth = ring; ctx.stroke(); }
  };
  ctx.save();
  ctx.translate(place[0], place[1]);
  ctx.scale(place[2], place[2]);
  ctx.lineCap = ctx.lineJoin = 'round';
  // colour printed slightly out of line, behind the drawing
  for (const [dx, dy, color] of [[9, -9, TEAL], [-9, 8, YELLOW]]) {
    ctx.save();
    ctx.translate(dx, dy);
    for (const shape of [p.feather, p.hat, p.hair, robe]) if (shape) { fill(shape, color); line(shape, color); }
    ctx.restore();
  }
  // robe
  fill(robe, main);
  ctx.save();
  ctx.clip(robe);
  for (let i = 0; i < 5; i++) {
    ctx.beginPath(); ctx.arc(98, 290, 58 + i * 27, 0.1, Math.PI - 0.1);
    ctx.strokeStyle = i % 2 ? INK : paper; ctx.lineWidth = i % 2 ? 7 : 9; ctx.stroke();
  }
  ctx.restore();
  line(robe);
  fill(neck, paper); line(neck);
  fill(new Path2D('M60 276L98 300L144 274L150 292L98 326L52 294Z'), paper); line(new Path2D('M60 276L98 300L144 274L150 292L98 326L52 294Z'));
  suitAt(ctx, suit, 98, 336, 28, paper);
  // head
  if (p.feather) { fill(p.feather, paper); line(p.feather); line(p.quill, INK, 6); }
  fill(face, paper); line(face);
  fill(p.hair, INK); line(p.hair);
  p.strands.forEach((s) => line(s, paper, 6));
  if (p.beard) { fill(p.beard, INK); line(p.beard); p.beardLines.forEach((s) => line(s, paper, 5)); fill(p.moustache, paper); line(p.moustache, INK, 6); }
  if (p.curl) { dot(...p.curl, 27, paper, 9); dot(...p.curl, 10, INK); }
  if (p.ear) dot(...p.ear, 9, YELLOW, 6);
  line(new Path2D(rank === 12 ? 'M58 148Q72 138 88 147' : 'M57 149L86 145'), INK, 7);
  line(new Path2D('M60 166Q70 156 85 166'), INK, 6);
  dot(68, 167, 5.5, INK);
  if (rank !== 13) line(new Path2D('M50 207L62 206'), INK, 6);
  // crown or cap
  fill(p.hat, rank === 11 ? main : paper); line(p.hat, INK, 9);
  p.trim.forEach((s) => line(s, INK, 6));
  p.balls?.forEach(([x, y]) => dot(x, y, 8, YELLOW, 7));
  ctx.restore();
}

/** A story opponent's picture, in the same style as the picture cards. */
const LOOKS = {
  Marina: [12, 1, PAPER, '#f6c9d3'], Finn: [11, 1, PAPER, '#f3d58b'], Coral: [12, 0, PAPER, '#a9d8d3'],
  Otto: [11, 2, PAPER, '#f0b9a4'], Reed: [13, 1, PAPER, '#8fb3d9'], Viola: [13, 2, PAPER, '#8fc9b4'],
};
export const portrait = (name) => canvas(240, 240, (ctx, w, h) => {
  const [who, suit, paper, behind] = LOOKS[name];
  ctx.fillStyle = behind;
  ctx.fillRect(0, 0, w, h);
  person(ctx, who, suit, suit % 2 ? PINK : INK, paper, [26, 14, 0.76]);
});

/** The front of a card. Everything needed to read it is in a slim column on the left, so it still shows in a fan. */
export const cardFace = (card, floater) => canvas(W, H, (ctx) => {
  const rank = rankOf(card); const suit = suitOf(card);
  const main = suit % 2 ? PINK : INK;
  const paper = floater ? BLUSH : PAPER;
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 22);
  ctx.clip();
  ctx.fillStyle = paper;
  ctx.fillRect(0, 0, W, H);

  if (rank > 10) person(ctx, rank, suit, main, paper);
  else {
    // One large suit running off the edge, printed slightly out of line.
    const [x, y, size] = rank === 1 ? [170, 150, 150] : [226, 158, 250];
    suitAt(ctx, suit, x + 8, y - 8, size, TEAL);
    suitAt(ctx, suit, x - 8, y + 8, size, YELLOW);
    suitAt(ctx, suit, x, y, size, main);
  }
  suitAt(ctx, suit, 46, 48, 54, main);
  ctx.fillStyle = main;
  ctx.globalAlpha = 0.45;
  ctx.fillRect(44, 90, 5, 56);
  ctx.globalAlpha = 1;
  ctx.font = '700 104px "Helvetica Neue", Helvetica, Arial, Roboto, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  ctx.letterSpacing = rank === 10 ? '-13px' : '0px';
  ctx.fillStyle = suit % 2 ? PINK : INK;
  ctx.save();
  ctx.translate(rank === 10 ? 40 : 46, 240);
  ctx.scale(rank === 10 ? 0.84 : 1, 1);
  ctx.fillText(rankLabel(rank), 0, 0);
  ctx.restore();

  ctx.strokeStyle = floater ? '#b9776a' : 'rgb(30 34 30 / .3)';
  ctx.lineWidth = floater ? 9 : 4;
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 22);
  ctx.stroke();
});

export const cardBack = () => canvas(W, H, (ctx) => {
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 22);
  ctx.clip();
  ctx.fillStyle = PAPER;
  ctx.fillRect(0, 0, W, H);
  // A bordered panel of diamond lattice, the same either way up
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(17, 17, W - 34, H - 34, 12);
  ctx.fillStyle = PINK;
  ctx.fill();
  ctx.clip();
  const [dx, dy] = [(W - 34) / 6, (H - 34) / 8];
  ctx.strokeStyle = PAPER;
  ctx.lineWidth = 4;
  ctx.beginPath();
  for (let i = -8; i <= 14; i++) {
    ctx.moveTo(17 + i * dx, 17); ctx.lineTo(17 + (i + 8) * dx, H - 17);
    ctx.moveTo(17 + i * dx, 17); ctx.lineTo(17 + (i - 8) * dx, H - 17);
  }
  ctx.stroke();
  ctx.fillStyle = PAPER;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c <= 6; c++) {
      const [x, y] = [17 + (c + (r % 2 ? 0 : 0.5)) * dx, 17 + (r + 0.5) * dy];
      ctx.beginPath(); ctx.moveTo(x, y - 7); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 7); ctx.lineTo(x - 6, y); ctx.fill();
    }
  }
  ctx.restore();
  ctx.strokeStyle = INK;
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(17, 17, W - 34, H - 34, 12); ctx.stroke();
  // The four suits in the middle
  const diamond = (ox, oy, w, h) => { ctx.beginPath(); ctx.moveTo(W / 2 + ox, H / 2 + oy - h); ctx.lineTo(W / 2 + ox + w, H / 2 + oy); ctx.lineTo(W / 2 + ox, H / 2 + oy + h); ctx.lineTo(W / 2 + ox - w, H / 2 + oy); ctx.closePath(); };
  ctx.lineJoin = 'round';
  for (const [ox, oy, color] of [[7, -7, TEAL], [-7, 7, YELLOW], [0, 0, PAPER]]) { diamond(ox, oy, 72, 88); ctx.fillStyle = color; ctx.fill(); }
  ctx.lineWidth = 6;
  ctx.stroke();
  for (const [suit, x, y] of [[0, 0, -42], [1, 33, 0], [2, 0, 42], [3, -33, 0]]) suitAt(ctx, suit, W / 2 + x, H / 2 + y, 34, suit % 2 ? PINK : INK);
  edge(ctx);
});

/** The front of a card that is mostly covered by others, when nobody has said which it is. */
export const cardBlank = () => canvas(W, H, (ctx) => {
  ctx.beginPath();
  ctx.roundRect(0, 0, W, H, 22);
  ctx.fillStyle = PAPER;
  ctx.fill();
  edge(ctx);
});

function edge(ctx) {
  ctx.strokeStyle = 'rgb(30 34 30 / .3)';
  ctx.lineWidth = 4;
  ctx.beginPath(); ctx.roundRect(0, 0, W, H, 22); ctx.stroke();
}

/** How a card lies once someone has put it down: a little turned and out of place. x and y are parts of a card's width. */
export const restOf = (id) => {
  const n = Math.abs(id * 7 + 3);
  return { turn: ((n * 5) % 11 - 5) * 0.026, x: ((n * 3) % 7 - 3) * 0.022, y: ((n * 11) % 5 - 2) * 0.022 };
};

/** A soft card-shaped patch: the glow round a chosen card, or the shadow where one card rests on another. */
export const halo = (color, inset) => canvas(204, 267, (ctx, w, h) => {
  ctx.shadowColor = color;
  ctx.shadowBlur = 16;
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.roundRect(inset, inset, w - inset * 2, h - inset * 2, 20);
  ctx.fill();
  ctx.fill();
});

/** The edges of a stack of cards. */
export const stackEdge = () => canvas(4, 64, (ctx, w, h) => {
  for (let y = 0; y < h; y += 2) {
    ctx.fillStyle = y % 4 ? '#cfd4ca' : '#e6eae1';
    ctx.fillRect(0, y, w, 1);
    ctx.fillStyle = '#7f847b';
    ctx.fillRect(0, y + 1, w, 1);
  }
});

/** Green baize: short fibres lying every way, on a tile that repeats every 256px of page. */
export const baize = () => canvas(512, 512, (ctx, w, h) => {
  ctx.fillStyle = '#1f6847';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i < 11000; i++) {
    const a = Math.random() * 7; const l = 3 + Math.random() * 7;
    const x = Math.random() * w; const y = Math.random() * h;
    ctx.strokeStyle = i % 2 ? 'rgb(255 255 220 / .055)' : 'rgb(0 15 5 / .11)';
    ctx.beginPath();
    for (const dx of [0, -w]) {
      for (const dy of [0, -h]) {
        ctx.moveTo(x + dx, y + dy);
        ctx.lineTo(x + dx + Math.cos(a) * l, y + dy + Math.sin(a) * l);
      }
    }
    ctx.stroke();
  }
});

/** The light over the table: a little brighter in the middle, darker at the edges. */
export const vignette = () => canvas(256, 256, (ctx, w, h) => {
  const g = ctx.createRadialGradient(w * 0.45, h * 0.35, 0, w / 2, h / 2, w * 0.75);
  g.addColorStop(0, 'rgb(255 255 220 / .08)');
  g.addColorStop(0.45, 'rgb(0 24 12 / 0)');
  g.addColorStop(1, 'rgb(0 24 12 / .5)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
});

/** Fine grain, so flat surfaces catch the light like heavy paper. */
export const grain = () => canvas(256, 256, (ctx, w, h) => {
  const img = ctx.createImageData(w, h);
  for (let i = 0; i < img.data.length; i += 4) {
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 110 + Math.random() * 90;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
});

/** A round marker: what a floater stands for, or a padlock on one that cannot be taken. */
export const tokenFace = (text) => canvas(128, 128, (ctx) => {
  const sunk = text === 'sunk';
  ctx.fillStyle = sunk ? INK : '#b45f50';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = ctx.strokeStyle = '#fff7f1';
  if (sunk) {
    ctx.beginPath(); ctx.roundRect(37, 58, 54, 40, 8); ctx.fill();
    ctx.lineWidth = 10;
    ctx.beginPath(); ctx.arc(64, 56, 17, Math.PI, 0); ctx.stroke();
  } else {
    ctx.font = `700 ${text.length > 1 ? 70 : 84}px "Helvetica Neue", Helvetica, Arial, Roboto, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const m = ctx.measureText(text);
    ctx.fillText(text, 64, 64 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  }
});
