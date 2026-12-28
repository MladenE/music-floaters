// Checks that online games wait for an away player and notify only them, against a server started with
//   npx wrangler dev --port 8787 --var PUSH_TEST_HOST:localhost:8799
// Takes about a minute, as it leaves a player's turn alone long enough to see that nobody plays it.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { botAction } from '../public/bot.js';

const base = process.argv[2] || 'http://localhost:8787';
const pushes = [];
let status = 201;
createServer((req, res) => {
  const parts = [];
  req.on('data', (d) => parts.push(d)).on('end', () => { pushes.push({ to: req.url, headers: req.headers, body: Buffer.concat(parts) }); res.writeHead(status).end(); });
}).listen(8799);
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const until = async (ok, what) => { for (let i = 0; i < 100; i++) { if (ok()) return; await sleep(50); } throw new Error(`Timed out: ${what}`); };

// A pretend phone, which can read what it is sent
const phone = async (name) => {
  const pair = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
  const pub = Buffer.from(await crypto.subtle.exportKey('raw', pair.publicKey));
  const auth = Buffer.from(crypto.getRandomValues(new Uint8Array(16)));
  const hkdf = async (salt, secret, info, n) => Buffer.from(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']), n * 8));
  return {
    sub: { endpoint: `http://localhost:8799/${name}`, keys: { p256dh: pub.toString('base64url'), auth: auth.toString('base64url') } },
    async read(body) {
      const salt = body.subarray(0, 16); const theirs = body.subarray(21, 86);
      const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, { name: 'ECDH', namedCurve: 'P-256' }, false, []) }, pair.privateKey, 256);
      const secret = await hkdf(auth, shared, Buffer.concat([Buffer.from('WebPush: info\0'), pub, theirs]), 32);
      const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, Buffer.from('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['decrypt']);
      const iv = await hkdf(salt, secret, Buffer.from('Content-Encoding: nonce\0'), 12);
      return JSON.parse(Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, body.subarray(86))).subarray(0, -1));
    },
  };
};
const { code } = await (await fetch(`${base}/api/rooms`, { method: 'POST' })).json();
const player = async (name, token = crypto.randomUUID(), here = true) => {
  const p = { name, token, last: null, errors: [] };
  p.ws = new WebSocket(`${base.replace('http', 'ws')}/api/rooms/${code}`);
  p.send = (m) => p.ws.send(JSON.stringify(m));
  p.ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.t === 'room') p.last = m; else p.errors.push(m); };
  await new Promise((r) => { p.ws.onopen = r; });
  p.send({ t: 'join', name, token, here });
  await until(() => p.last, 'join');
  return p;
};

const all = [await player('Ann'), await player('Ben'), await player('Cat')];
const phones = await Promise.all(all.map((p) => phone(p.name)));
all.forEach((p, i) => p.send({ t: 'push', sub: phones[i].sub }));
all[0].send({ t: 'push', sub: { ...phones[0].sub, endpoint: 'https://example.com/' } });
await until(() => all[0].errors.length, 'refusing an unknown push service');
await until(() => all.every((p) => p.last.players.length === 3), 'three players');
all[0].send({ t: 'start' });
await until(() => all.every((p) => p.last.view), 'start');
const now = () => all.find((p) => p.ws.readyState === 1).last;
const turn = () => now().view.turn;
const takeTurn = async () => {
  const seat = turn();
  while (now().view.phase === 'play' && turn() === seat) {
    const before = all[seat].last;
    all[seat].send(botAction(before.view));
    await until(() => all[seat].last !== before && all.every((p) => p.ws.readyState !== 1 || JSON.stringify(p.last.view.log) === JSON.stringify(all[seat].last.view.log)), 'a move');
  }
  assert.equal(now().view.phase, 'play', 'the round ended too soon to test; run it again');
};

await takeTurn();
await sleep(400);
assert.equal(pushes.length, 0, 'nobody is told while everyone is looking');

// The next player but one switches apps, then so does the one after: only the player whose turn it is hears.
const away = (turn() + 1) % 3; const other = (turn() + 2) % 3;
all[away].send({ t: 'here', here: false });
all[other].send({ t: 'here', here: false });
await sleep(200);
await takeTurn();
await until(() => pushes.length, 'a notification');
await sleep(400);
assert.deepEqual(pushes.map((p) => p.to), [`/${all[away].name}`]);
const { headers, body } = pushes[0];
const message = await phones[away].read(body);
assert.equal(message.code, code);
assert.match(message.text, /discarded/);
const [, jwt, k] = headers.authorization.match(/^vapid t=(.+), k=(.+)$/);
const [head, claims, signature] = jwt.split('.');
const raw = (s) => Buffer.from(s, 'base64url');
const key = await crypto.subtle.importKey('raw', raw(k), { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']);
assert.ok(await crypto.subtle.verify({ name: 'ECDSA', hash: 'SHA-256' }, key, raw(signature), Buffer.from(`${head}.${claims}`)));
assert.equal(JSON.parse(raw(claims)).aud, 'http://localhost:8799');
assert.equal(await (await fetch(`${base}/api/push-key`)).text(), k);
console.log('Notified', all[away].name, 'only:', message.title, '/', message.text);

// The app is closed altogether, and the game waits.
all[away].ws.close();
await until(() => now().online[away] === false && now().told === true, 'the others see they are away and have been told');
const log = JSON.stringify(now().view.log);
await sleep(50_000);
assert.equal(turn(), away); assert.equal(JSON.stringify(now().view.log), log); assert.equal(pushes.length, 1);
console.log('Still waiting after 50 seconds, with no moves made for them');

all[away] = await player(all[away].name, all[away].token);
status = 410; // the next phone has turned notifications off
await takeTurn();
await until(() => pushes.length === 2, 'a second notification');
assert.equal(pushes[1].to, `/${all[other].name}`);
await sleep(300);
assert.equal(now().told, false);
console.log('Came back, played, and the next player was told');
process.exit(0);
