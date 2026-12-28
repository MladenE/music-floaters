// Web Push: tells one player's device that it is their turn. The message is encrypted for that device (RFC 8291) and
// signed with this site's own key (RFC 8292), which the Worker makes for itself the first time it is needed.

const text = new TextEncoder();
const b64 = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const join = (...parts) => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.byteLength, 0));
  let at = 0;
  for (const p of parts) { out.set(new Uint8Array(p), at); at += p.byteLength; }
  return out;
};
const ECDSA = { name: 'ECDSA', namedCurve: 'P-256' };
const ECDH = { name: 'ECDH', namedCurve: 'P-256' };

// The push services browsers use. Anything else is refused, so a made-up address cannot send the Worker elsewhere.
const SERVICES = /^(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|([a-z0-9-]+\.)+push\.apple\.com|([a-z0-9-]+\.)+notify\.windows\.com)$/;

/** Checks a browser's subscription and keeps only what is needed. testHost is only ever set on a developer's machine. */
export function cleanSubscription(sub, testHost) {
  const { endpoint, keys } = sub ?? {};
  let url;
  try { url = new URL(endpoint); } catch { throw new Error('Notifications are not set up on this device.'); }
  const known = url.protocol === 'https:' && !url.port && SERVICES.test(url.hostname);
  if (!known && !(testHost && url.host === testHost)) throw new Error('This browser’s notifications are not supported.');
  const ok = (s, bytes) => typeof s === 'string' && /^[\w-]+$/.test(s) && unb64(s).length === bytes;
  if (!ok(keys?.p256dh, 65) || !ok(keys?.auth, 16)) throw new Error('Notifications are not set up on this device.');
  return { endpoint: url.href, keys: { p256dh: keys.p256dh, auth: keys.auth } };
}

/** A new signing key: { publicKey, jwk }. */
export async function newKey() {
  const pair = await crypto.subtle.generateKey(ECDSA, true, ['sign', 'verify']);
  return { publicKey: b64(await crypto.subtle.exportKey('raw', pair.publicKey)), jwk: await crypto.subtle.exportKey('jwk', pair.privateKey) };
}

async function hkdf(salt, secret, info, length) {
  const key = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits']);
  return crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, key, length * 8);
}

/** pair and salt are only passed in by the tests. */
export async function encrypt(message, { p256dh, auth }, pair, salt = crypto.getRandomValues(new Uint8Array(16))) {
  const theirs = unb64(p256dh);
  pair ??= await crypto.subtle.generateKey(ECDH, true, ['deriveBits']);
  const ours = await crypto.subtle.exportKey('raw', pair.publicKey);
  const shared = await crypto.subtle.deriveBits({ name: 'ECDH', public: await crypto.subtle.importKey('raw', theirs, ECDH, false, []) }, pair.privateKey, 256);
  const secret = await hkdf(unb64(auth), shared, join(text.encode('WebPush: info\0'), theirs, ours), 32);
  const key = await crypto.subtle.importKey('raw', await hkdf(salt, secret, text.encode('Content-Encoding: aes128gcm\0'), 16), 'AES-GCM', false, ['encrypt']);
  const iv = await hkdf(salt, secret, text.encode('Content-Encoding: nonce\0'), 12);
  const body = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, join(text.encode(message), new Uint8Array([2])));
  return join(salt, new Uint8Array([0, 0, 16, 0, 65]), ours, body); // record size 4096, then the length of our key
}

async function sign({ publicKey, jwk }, audience, contact) {
  const part = (o) => b64(text.encode(JSON.stringify(o)));
  const claim = `${part({ typ: 'JWT', alg: 'ES256' })}.${part({ aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: contact })}`;
  const key = await crypto.subtle.importKey('jwk', jwk, ECDSA, false, ['sign']);
  return `vapid t=${claim}.${b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, text.encode(claim)))}, k=${publicKey}`;
}

/** Returns 'sent', 'gone' if the device has turned notifications off, or 'failed'. */
export async function send(sub, message, { key, contact, topic }) {
  const res = await fetch(sub.endpoint, {
    method: 'POST',
    headers: {
      Authorization: await sign(key, new URL(sub.endpoint).origin, contact),
      'Content-Encoding': 'aes128gcm',
      'Content-Type': 'application/octet-stream',
      TTL: String(24 * 3600),
      Urgency: 'high',
      Topic: topic, // a newer message for the same room replaces one still waiting
    },
    body: await encrypt(JSON.stringify(message), sub.keys),
  });
  if (res.ok) return 'sent';
  if (res.status === 404 || res.status === 410) return 'gone';
  console.warn('Push refused', res.status, (await res.text()).slice(0, 200));
  return 'failed';
}
