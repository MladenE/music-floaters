import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanSubscription, encrypt } from '../src/push.js';

const b64 = (b) => Buffer.from(b).toString('base64url');
const bytes = (s) => new Uint8Array(Buffer.from(s, 'base64url'));

test('encrypts exactly as the worked example in RFC 8291', async () => {
  const ours = bytes('BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8');
  const curve = { name: 'ECDH', namedCurve: 'P-256' };
  const pair = {
    publicKey: await crypto.subtle.importKey('raw', ours, curve, true, []),
    privateKey: await crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x: b64(ours.slice(1, 33)), y: b64(ours.slice(33)), d: 'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw' }, curve, true, ['deriveBits']),
  };
  const body = await encrypt('When I grow up, I want to be a watermelon', {
    p256dh: 'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',
    auth: 'BTBZMqHH6r4Tts7J_aSIgg',
  }, pair, bytes('DGv6ra1nlYgDCS1FRnbzlw'));
  assert.equal(b64(body), 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
});

test('only sends to real push services', () => {
  const keys = { p256dh: b64(new Uint8Array(65)), auth: b64(new Uint8Array(16)) };
  for (const endpoint of ['https://web.push.apple.com/abc', 'https://fcm.googleapis.com/fcm/send/abc', 'https://updates.push.services.mozilla.com/wpush/v2/abc']) {
    assert.equal(cleanSubscription({ endpoint, keys }).endpoint, endpoint);
  }
  for (const endpoint of ['https://example.com/', 'http://web.push.apple.com/abc', 'https://web.push.apple.com.example.com/', 'https://fcm.googleapis.com:8443/x', 'http://localhost:8799/x', 'nonsense', undefined]) {
    assert.throws(() => cleanSubscription({ endpoint, keys }));
  }
  assert.throws(() => cleanSubscription({ endpoint: 'https://web.push.apple.com/abc', keys: { p256dh: 'x', auth: 'y' } }));
  assert.throws(() => cleanSubscription(null));
});
