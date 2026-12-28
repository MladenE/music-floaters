// The 3D table. The page still lays everything out and handles every tap; this file reads where each card is on the
// page and draws a real one there: on green baize, or on the cream tray that holds your hand and the deck.
import * as THREE from './vendor/three.js';
import {
  CARD_RATIO, baize, cardBack, cardBlank, cardFace, grain, halo as softCard, restOf, stackEdge, tokenFace, vignette,
} from './textures.js';

const EYE = 1300; // camera height above the table, in px
const TRAY = 70; // height of the cream tray, which is above the longest pile
const MOVE_MS = 520;
const HEAP = 3; // cards that show under the top discard

const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const lerp = (a, b, t) => a + (b - a) * t;

export function createScene(canvas, { onLost }) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const still = matchMedia('(prefers-reduced-motion: reduce)');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#174f36');
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new THREE.RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.35;
  pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(40, 1, 200, 2200);
  camera.position.z = EYE;
  const sun = new THREE.DirectionalLight('#fff3e8', 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.radius = 5;
  sun.shadow.bias = -0.0006;
  sun.shadow.normalBias = 0.6;
  scene.add(sun, sun.target, new THREE.AmbientLight('#ffffff', 0.35));

  // ---------- Materials ----------
  const texture = (source, srgb = true) => {
    const t = new THREE.CanvasTexture(source);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  const fine = texture(grain(), false);
  fine.wrapS = fine.wrapT = THREE.RepeatWrapping;
  const matte = (color, roughness, bumpScale) => new THREE.MeshStandardMaterial({ color, roughness, bumpMap: fine, bumpScale });
  const felt = texture(baize());
  felt.wrapS = felt.wrapT = THREE.RepeatWrapping;
  const tableMaterial = new THREE.MeshStandardMaterial({ color: new THREE.Color(1.6, 0.94, 1.06), map: felt, bumpMap: felt, bumpScale: 1.5, roughness: 1, envMapIntensity: 0.6 });
  const trayMaterial = matte('#e8e7e5', 0.85, 0.25);

  // ---------- Card parts ----------
  const cardGeometry = (() => {
    const front = new THREE.PlaneGeometry(1, CARD_RATIO, 8, 10);
    const pos = front.attributes.position;
    // A slight curl, so light rolls across the card.
    for (let i = 0; i < pos.count; i++) pos.setZ(i, 0.05 * pos.getX(i) ** 2 + 0.03 * pos.getY(i) ** 2);
    front.computeVertexNormals();
    const back = front.clone().rotateY(Math.PI);
    const bpos = back.attributes.position;
    for (let i = 0; i < bpos.count; i++) bpos.setZ(i, 0.05 * bpos.getX(i) ** 2 + 0.03 * bpos.getY(i) ** 2 - 0.004);
    return { front, back };
  })();
  const paper = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.7, envMapIntensity: 0.6, alphaTest: 0.5, alphaToCoverage: true });
  const backMaterial = paper(texture(cardBack()));
  const faces = new Map();
  const blankMaterial = paper(texture(cardBlank()));
  const faceMaterial = (card, floater) => {
    if (card < 0) return blankMaterial;
    const key = floater ? card + 100 : card;
    if (!faces.has(key)) faces.set(key, paper(texture(cardFace(card, floater))));
    return faces.get(key);
  };
  const haloMaterial = new THREE.MeshStandardMaterial({ map: texture(softCard('#c9705f', 19)), transparent: true });
  const glowMaterial = new THREE.MeshBasicMaterial({ map: texture(softCard('#ffa41c', 19)), transparent: true, depthWrite: false, toneMapped: false });
  const casterMaterial = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide });
  const haloGeometry = new THREE.PlaneGeometry(1.36, CARD_RATIO + 0.36);
  const shadeMaterial = new THREE.MeshStandardMaterial({ map: texture(softCard('#060505', 26)), transparent: true, opacity: 0.6, roughness: 1, depthWrite: false });
  const discGeometry = new THREE.CircleGeometry(0.19, 40);
  const tokens = new Map();
  function token(text) {
    if (!tokens.has(text)) tokens.set(text, new THREE.MeshStandardMaterial({ map: texture(tokenFace(text)), roughness: 0.45, alphaTest: 0.5, alphaToCoverage: true }));
    const disc = new THREE.Mesh(discGeometry, tokens.get(text));
    disc.castShadow = true;
    disc.position.set(-0.29, -0.5, 0.05);
    return disc;
  }

  // ---------- Table ----------
  const table = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), tableMaterial);
  table.receiveShadow = true;
  const shade = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: texture(vignette()), transparent: true, depthWrite: false }));
  shade.position.z = 0.5;
  scene.add(table, shade);

  const edgeMaterial = new THREE.MeshStandardMaterial({ map: texture(stackEdge()), roughness: 0.8 });
  const deck = new THREE.Group();
  const deckBody = new THREE.Mesh(new THREE.BoxGeometry(0.97, CARD_RATIO * 0.97, 1), edgeMaterial);
  const deckTop = new THREE.Mesh(cardGeometry.front, backMaterial);
  deckTop.receiveShadow = true;
  // The deck and discards reach past the tray, where a true shadow would fall a long way off. A soft one stays put.
  const deckShade = new THREE.Mesh(haloGeometry, shadeMaterial);
  deck.add(deckBody, deckTop, deckShade);
  deck.visible = false;
  scene.add(deck);

  let W = 1; let H = 1; let top = 0; // the canvas can start above the page, behind the status bar
  const px = (x, y, z) => [((x - W / 2) * (EYE - z)) / EYE, (-(y - top - H / 2) * (EYE - z)) / EYE];
  const shrink = (z) => (EYE - z) / EYE;

  /** A slab with rounded corners whose top face covers a page rectangle. */
  const tray = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), trayMaterial);
  tray.receiveShadow = true;
  // Its shadow comes from an unseen copy just above the baize, so it stays close although the tray is high up.
  const trayCaster = new THREE.Mesh(tray.geometry, casterMaterial);
  trayCaster.castShadow = true;
  scene.add(tray, trayCaster);
  function layTray(rect) {
    const w = rect.w * shrink(TRAY); const h = rect.h * shrink(TRAY); const r = Math.min(28, w / 2, h / 2);
    const key = `${w.toFixed(1)}/${h.toFixed(1)}`;
    if (tray.userData.key !== key) {
      tray.userData.key = key;
      tray.geometry.dispose();
      const s = new THREE.Shape();
      const x = w / 2 - 2; const y = h / 2 - 2; // the bevel adds the last 2px
      s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r);
      s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r);
      s.quadraticCurveTo(-x, -y, -x + r, -y);
      tray.geometry = trayCaster.geometry = new THREE.ExtrudeGeometry(s, { depth: 6, bevelThickness: 2, bevelSize: 2, bevelSegments: 4, curveSegments: 16 });
      const { uv } = tray.geometry.attributes;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / 256, uv.getY(i) / 256);
    }
    const [x, y] = px(rect.x + rect.w / 2, rect.y + rect.h / 2, TRAY);
    tray.position.set(x, y, TRAY - 8); // a thin slab, as tall sides would show around its edge
    const low = shrink(6) / shrink(TRAY);
    trayCaster.position.set(x * low, y * low, 6);
    trayCaster.scale.set(low, low, 1);
  }

  // ---------- Cards ----------
  const cards = new Map(); // card number -> the card on show
  const strays = new Set(); // cards on their way out, and the one under the top discard
  const spots = { deck: null, seats: [] };
  let root = null;
  let dealt = null;
  let discards = 0;
  let covered = 0; // counts up, so later discards lie higher
  let clock = 0;
  let busyUntil = 0;

  function makeCard(id, floater) {
    const group = new THREE.Group();
    const front = new THREE.Mesh(cardGeometry.front, id === null ? backMaterial : faceMaterial(id, floater));
    const back = new THREE.Mesh(cardGeometry.back, backMaterial);
    front.receiveShadow = true;
    // An unseen sheet throws the shadow, so its distance does not depend on the card's place in a pile.
    const caster = new THREE.Mesh(cardGeometry.front, casterMaterial);
    caster.castShadow = true;
    const glow = new THREE.Mesh(haloGeometry, glowMaterial);
    glow.position.z = -0.028;
    glow.visible = false;
    const halo = new THREE.Mesh(haloGeometry, haloMaterial);
    halo.position.z = -0.03;
    halo.visible = false;
    const shade = new THREE.Mesh(haloGeometry, shadeMaterial);
    shade.position.set(0.015, -0.02, -0.025);
    group.add(front, back, caster, shade, glow, halo);
    scene.add(group);
    return { id, floater, group, halo, glow, caster, token: null, label: '', tilt: [0, 0], at: null, move: null, to: null };
  }
  function drop(card) {
    scene.remove(card.group);
    strays.delete(card);
  }
  const same = (a, b) => ['x', 'y', 'z', 'w', 'turn', 'flip'].every((k) => Math.abs(a[k] - b[k]) < 0.5 / (k === 'turn' ? 50 : 1));

  /** Sends a card somewhere: a slide with a lift in the middle, turning over on the way if needed. */
  function send(card, to, { delay = 0, lift = 70, ms = MOVE_MS, then } = {}) {
    const old = card.to;
    card.to = to;
    if (!card.at || still.matches) {
      card.at = { ...to };
      card.move = null;
      then?.();
      return;
    }
    if (old && same(old, to) && !then) {
      if (card.move) card.move.to = to;
      else card.at = { ...to };
      return;
    }
    const near = Math.hypot(card.at.x - to.x, card.at.y - to.y) < 60;
    const start = performance.now() + delay;
    card.move = { from: { ...card.at }, to, start, ms: near ? 220 : ms, lift: near ? 8 : lift, then };
    busyUntil = Math.max(busyUntil, start + card.move.ms);
  }

  const boxOf = (el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  };
  const spotAt = (rect, z, w) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2, z, w: w ?? rect.w, turn: 0, flip: 0, above: 0 });

  /** Where a discard lies. Level 0 is the lowest card that shows, HEAP the top one. */
  function heapSpot(spot, id, level) {
    const rest = restOf(id);
    return { ...spot, x: spot.x + rest.x * spot.w, y: spot.y + rest.y * spot.w, turn: rest.turn, z: TRAY + 2 + level * 2, above: level * 2 };
  }

  /** Keeps a few cards under the top discard: the ones seen going down, or blank ones after coming back to a game. */
  function stackHeap() {
    const el = root.querySelector('[data-zone="top"]');
    const under = [...strays].filter((s) => s.under).sort((a, b) => a.under - b.under);
    const want = el ? Math.min(HEAP, discards - 1) : 0;
    while (under.length > want) drop(under.shift());
    while (under.length < want) {
      const card = makeCard(-1 - under.length - discards, false);
      card.under = (under[0]?.under ?? 1) - 1 || -1;
      strays.add(card);
      under.unshift(card);
    }
    if (!el) return;
    const spot = spotAt(boxOf(el), 0);
    under.forEach((card, i) => send(card, heapSpot(spot, card.id, HEAP - under.length + i)));
  }

  /** Where each card on the page belongs on the table. */
  function readPage() {
    const found = [];
    const order = {};
    for (const el of root.querySelectorAll('[data-card]')) {
      const { zone, pile = '', label = '', turn = 0 } = el.dataset;
      const id = Number(el.dataset.card);
      const n = (order[zone + pile] = (order[zone + pile] ?? -1) + 1);
      const selected = el.getAttribute('aria-pressed') === 'true';
      const spot = spotAt(boxOf(el), 0);
      spot.turn = Number(turn);
      if (zone === 'hand') spot.z = TRAY + 3 + n * 2.6 + (selected ? 12 : 0);
      else if (zone === 'top') Object.assign(spot, heapSpot(spot, id, HEAP));
      else spot.z = zone === 'hero' ? 26 + n * 14 : 3 + n * 4;
      // Overlapping cards sit a little higher each time, but should all throw the same shadow.
      spot.above = zone === 'hand' ? n * 2.6 : zone === 'pile' ? n * 4 : 0;
      if (zone === 'pile') spot.turn = (((id * 37) % 7) - 3) * 0.009;
      found.push({ id, el, zone, label, selected, spot, pile, bob: zone === 'hero' ? n : null });
    }
    return found;
  }

  function readTable() {
    const trayEl = root.querySelector('.tray');
    const deckEl = root.querySelector('[data-deck]');
    tray.visible = trayCaster.visible = Boolean(trayEl);
    if (trayEl) layTray(boxOf(trayEl));
    // Piles scroll up underneath the header, which needs a backing while they do.
    document.body.classList.toggle('scrolled', root.querySelector('.table')?.scrollTop > 0);
    spots.seats = [...root.querySelectorAll('[data-seat]')].map((el) => spotAt(boxOf(el), TRAY + 6, 30));
    const count = deckEl ? Number(deckEl.dataset.deck) : 0;
    spots.deck = deckEl && spotAt(boxOf(deckEl), TRAY + 2 + count * 0.3);
    deck.visible = count > 0;
    if (deck.visible) {
      const height = 2 + count * 0.3;
      const w = spots.deck.w * shrink(spots.deck.z);
      const [x, y] = px(spots.deck.x, spots.deck.y, spots.deck.z);
      deck.position.set(x, y, spots.deck.z);
      deck.scale.set(w, w, 1);
      deckTop.scale.z = 20;
      deckBody.scale.z = height;
      deckBody.position.z = -height / 2;
      deckShade.position.set(0.03, -0.04, -height + 0.5);
    }
  }

  /**
   * Call after the page changes. game: { key: changes with each deal, actor: seat that just moved, me: this player's
   * seat, floater, glow: whether floaters stand out, discards: how many cards are in the discard pile } or null away from the table.
   */
  function sync(rootEl, game) {
    root = rootEl;
    readTable();
    const found = readPage();
    const key = game?.key ?? 'home';
    const fresh = key !== dealt;
    if (fresh) {
      for (const c of cards.values()) drop(c);
      for (const c of [...strays]) drop(c);
      cards.clear();
      for (const [k, m] of faces) if (k >= 100) { m.map.dispose(); m.dispose(); faces.delete(k); }
    }
    const dealing = fresh && game?.dealing;
    const wasDiscards = discards;
    discards = game?.discards ?? 0;
    const seatSpot = spots.seats[game?.actor];

    const onPage = new Set(found.map((f) => f.id));
    for (const [id, card] of cards) {
      if (onPage.has(id)) continue;
      cards.delete(id);
      strays.add(card);
      if (card.zone === 'top' && discards > wasDiscards) {
        // Covered by a new discard: stay underneath it.
        card.under = ++covered;
      } else if (seatSpot && !still.matches) send(card, { ...seatSpot, flip: Math.PI }, { then: () => drop(card) });
      else drop(card);
    }

    let played = 0;
    let given = 0;
    found.forEach((f) => {
      let card = cards.get(f.id);
      const floater = game?.floater;
      const isFloater = (f.id % 13) + 1 === floater;
      if (!card) {
        const under = [...strays].find((s) => s.under && s.id === f.id);
        if (under) {
          strays.delete(under);
          under.under = 0;
          card = under;
        } else {
          card = makeCard(f.id, isFloater);
          const from = f.zone === 'hand' || (dealing && f.zone === 'top') ? spots.deck : f.zone === 'pile' || f.zone === 'top' ? seatSpot : null;
          const inPlace = !from || (fresh && !dealing) || (f.zone === 'top' && discards < wasDiscards);
          if (!inPlace) card.at = { ...from, flip: Math.PI };
        }
        cards.set(f.id, card);
      }
      const changed = card.zone !== f.zone || card.pile !== f.pile;
      const arrives = changed && card.at;
      const lands = f.zone === 'pile' && arrives;
      card.zone = f.zone;
      card.pile = f.pile;
      card.bob = f.bob;
      card.halo.visible = f.selected;
      card.glow.visible = isFloater && game.glow && f.label !== 'sunk';
      card.el = f.el;
      if (card.label !== f.label) {
        if (card.token) card.group.remove(card.token);
        card.token = f.label ? token(f.label) : null;
        if (card.token) card.group.add(card.token);
        card.label = f.label;
      }
      const delay = dealing ? 150 + (f.zone === 'top' ? 7 : given++) * 90 : lands ? played++ * 85 : 0;
      send(card, f.spot, { delay });
    });
    stackHeap();

    // The other players' cards are dealt too, though only their backs are ever seen.
    if (dealing && !still.matches && spots.deck) {
      spots.seats.forEach((seat, s) => {
        if (s === game.me) return;
        for (let i = 0; i < 7; i++) {
          const card = makeCard(null, false);
          card.at = { ...spots.deck, flip: Math.PI };
          strays.add(card);
          send(card, { ...seat, flip: Math.PI }, { delay: 150 + i * 90 + s * 25, then: () => drop(card) });
        }
      });
    }
    dealt = key;
    wake();
  }

  // Scrolling moves the cards with the page, with no animation.
  function follow() {
    if (!root) return;
    readTable();
    for (const f of readPage()) {
      const card = cards.get(f.id);
      if (!card) continue;
      const dx = f.spot.x - card.to.x; const dy = f.spot.y - card.to.y;
      card.to = f.spot;
      if (card.move) {
        card.move.to = f.spot;
        card.move.from.x += dx;
        card.move.from.y += dy;
      } else card.at = { ...f.spot };
      if (f.zone === 'top') {
        for (const s of strays) if (s.under) for (const at of [s.at, s.to, s.move?.from]) if (at) { at.x += dx; at.y += dy; }
      }
    }
    wake();
  }

  // ---------- Drawing ----------
  let hover = null;
  let sway = [0, 0]; let swayTo = [0, 0];
  function onPointer(e) {
    if (e.pointerType !== 'mouse') return;
    swayTo = [e.clientX / W - 0.5, e.clientY / H - 0.5];
    const el = e.target.closest?.('[data-card]');
    const r = el && boxOf(el);
    hover = el && { id: Number(el.dataset.card), x: (e.clientX - r.x) / r.w - 0.5, y: (e.clientY - r.y) / r.h - 0.5 };
  }

  // The cards on the home page hover; everything on the table lies still.
  const bobOf = (n) => (n === null || n === undefined || still.matches ? [0, 0, 0] : [
    Math.sin(clock * 0.9) * 8, Math.sin(clock * 0.7) * 0.07, Math.cos(clock * 0.6) * 0.07,
  ]);

  function place(card, now) {
    if (card.move) {
      const m = card.move;
      const t = Math.min(1, Math.max(0, (now - m.start) / m.ms));
      const e = ease(t);
      for (const k of ['x', 'y', 'z', 'w', 'turn', 'flip', 'above']) card.at[k] = lerp(m.from[k], m.to[k], e);
      card.lift = Math.sin(Math.PI * e) * m.lift;
      if (t >= 1) {
        card.move = null;
        card.lift = 0;
        m.then?.();
      }
    }
    const { at } = card;
    const [bz, rx, ry] = card.move ? [0, 0, 0] : bobOf(card.bob);
    const z = at.z + bz + (card.lift || 0);
    const [x, y] = px(at.x, at.y, z);
    const tilting = hover && card.zone === 'hand' && hover.id === card.id;
    card.tilt[0] = lerp(card.tilt[0], tilting ? hover.y * 0.4 : 0, 0.2);
    card.tilt[1] = lerp(card.tilt[1], tilting ? hover.x * 0.5 : 0, 0.2);
    card.group.position.set(x, y, z);
    card.group.scale.setScalar(at.w * shrink(at.z));
    card.caster.position.z = -(at.above + 0.5) / card.group.scale.x;
    card.caster.castShadow = card.move !== null || (card.zone !== 'top' && !card.under);
    card.group.rotation.set(rx + card.tilt[0], ry + card.tilt[1] + at.flip, at.turn);
  }

  function draw(now) {
    for (const c of cards.values()) place(c, now);
    for (const c of strays) place(c, now);
    sway = sway.map((v, i) => lerp(v, swayTo[i], 0.06));
    const reach = Math.max(W, H);
    sun.position.set(-reach * (0.42 + sway[0] * 0.25), reach * (0.5 - sway[1] * 0.25), reach * 0.6);
    renderer.render(scene, camera);
  }

  let frame = 0; let last = 0; let running = true; let ratio = 1; let slow = 0;
  function tick(now) {
    frame = 0;
    if (!running) return;
    const moving = now < busyUntil + 100;
    // Full speed while cards move or someone is pointing; half speed for an idle table, to save battery.
    if (!moving && !hover && now - last < 30) return wake();
    const gap = now - last;
    last = now;
    if (!still.matches) clock += Math.min(gap, 100) / 1000;
    // Step the sharpness, then the shadows, down on devices that cannot keep up.
    if (moving) slow = gap > 45 && gap < 1000 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 25) {
      slow = 0;
      if (ratio > 1) { ratio = Math.max(1, ratio - 0.5); resize(); } else if (sun.shadow.mapSize.x > 1024) {
        sun.shadow.mapSize.set(1024, 1024);
        sun.shadow.map?.dispose();
        sun.shadow.map = null;
      }
    }
    glowMaterial.opacity = still.matches ? 0.8 : 0.62 + 0.38 * Math.sin(clock * 2.6);
    if (now - checked > 200) check(now);
    draw(now);
    if (!still.matches || moving) wake();
  }
  function wake() {
    if (!frame && running && !document.hidden) frame = requestAnimationFrame(tick);
  }

  // Turning a phone can move the page some time after the last event about it, so the layout is also checked as it goes.
  let checked = 0; let layout = '';
  const layoutNow = () => [canvas, root?.querySelector('.tray'), root?.querySelector('.table'), root?.querySelector('.fan')]
    .map((el) => { const b = el && boxOf(el); return b ? `${b.x},${b.y},${b.w},${b.h}` : ''; }).join('/');
  function check(now = performance.now()) {
    checked = now;
    const next = layoutNow();
    if (next === layout) return;
    layout = next;
    if (canvas.clientWidth !== W || canvas.clientHeight !== H || boxOf(canvas).y !== top) resize(); else follow();
  }

  function resize() {
    W = canvas.clientWidth || innerWidth;
    H = canvas.clientHeight || innerHeight;
    top = canvas.getBoundingClientRect().top;
    renderer.setPixelRatio(ratio);
    renderer.setSize(W, H, false);
    camera.aspect = W / H;
    camera.fov = (2 * Math.atan(H / 2 / EYE) * 180) / Math.PI;
    camera.updateProjectionMatrix();
    table.scale.set(W * 1.2, H * 1.2, 1);
    shade.scale.set(W, H, 1);
    const { uv } = table.geometry.attributes;
    [[0, 1], [1, 1], [0, 0], [1, 0]].forEach(([u, v], i) => uv.setXY(i, (u * W * 1.2) / 256, (v * H * 1.2) / 256));
    uv.needsUpdate = true;
    const reach = Math.hypot(W, H) / 2 + 60;
    Object.assign(sun.shadow.camera, { left: -reach, right: reach, top: reach, bottom: -reach, near: 10, far: Math.max(W, H) * 2.6 });
    sun.shadow.camera.updateProjectionMatrix();
    follow();
  }
  const onLostContext = (e) => { e.preventDefault(); onLost(); };
  const listeners = [
    [window, 'resize', resize], [document, 'scroll', follow, true], [document, 'visibilitychange', wake],
    [document, 'pointermove', onPointer], [canvas, 'webglcontextlost', onLostContext],
  ];
  for (const [target, name, fn, capture] of listeners) target.addEventListener(name, fn, capture);

  const sizes = new ResizeObserver(() => check());
  sizes.observe(canvas);

  ratio = Math.min(devicePixelRatio || 1, 2);
  resize();
  return {
    sync,
    check,
    /** Milliseconds until the cards settle. */
    settling: () => Math.max(0, busyUntil - performance.now()),
    destroy() {
      running = false;
      cancelAnimationFrame(frame);
      sizes.disconnect();
      for (const [target, name, fn, capture] of listeners) target.removeEventListener(name, fn, capture);
      renderer.dispose();
    },
  };
}
