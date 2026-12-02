// The web push channel for host notices (see _notify.js): notifications sent
// straight to the hosts' browsers and phones, with no third party but the
// browser's own push service. Devices sign up on /hosts/ and are kept in the
// push_subscriptions table, which carries over from month to month.
// There is nothing to set up: it is on once a device has signed up.
//
// The push services (Apple's, Google's, Mozilla's) only take notices signed
// with a key pair that the device was signed up under. The site makes its own
// the first time it is needed and keeps it in the push_keys table. Emptying
// that table signs every device off.
//
// Everything here is the Web Push standard done with Web Crypto: the message is
// encrypted for one browser (RFC 8291, aes128gcm) and the request is signed
// with the site's key (VAPID, RFC 8292).

const CONTACT = "https://sluganddandelion.co"; // who the push services can reach about this sender
const TTL = 24 * 60 * 60; // how long a push service holds a notice for a phone that is off

const encoder = new TextEncoder();
const b64u = (bytes) =>
  btoa(String.fromCharCode(...new Uint8Array(bytes))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unb64u = (text) => Uint8Array.from(atob(String(text).trim().replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

// ── Who is signed up ─────────────────────────────────────────────────────────

let ready;
async function table(d1) {
  ready ??= d1
    .batch([
      d1.prepare(
        `create table if not exists push_subscriptions (
          endpoint   text primary key,
          p256dh     text not null,
          auth       text not null,
          label      text,
          created_at text not null default (datetime('now'))
        )`
      ),
      // One row: the site's key pair, as base64url (the public point and the private number).
      d1.prepare("create table if not exists push_keys (id integer primary key check (id = 1), public text not null, private text not null)"),
    ])
    .catch((err) => {
      ready = undefined;
      throw err;
    });
  await ready;
}

// The site's key pair, { public, private }, made on first use.
export async function siteKeys(d1) {
  await table(d1);
  const stored = () => d1.prepare("select public, private from push_keys where id = 1").first();
  let keys = await stored();
  if (!keys) {
    const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign"]);
    const pub = b64u(await crypto.subtle.exportKey("raw", pair.publicKey));
    const { d } = await crypto.subtle.exportKey("jwk", pair.privateKey);
    // If two requests make one at once, the first in is kept and both use it.
    await d1.prepare("insert or ignore into push_keys (id, public, private) values (1, ?, ?)").bind(pub, d).run();
    keys = await stored();
  }
  return keys;
}

// `subscription` is what the browser's PushSubscription.toJSON() gives.
// Returns false if it is not one.
export async function saveSubscription(d1, subscription, label) {
  const endpoint = String(subscription?.endpoint ?? "");
  const p256dh = String(subscription?.keys?.p256dh ?? "");
  const auth = String(subscription?.keys?.auth ?? "");
  if (!/^https:\/\//.test(endpoint) || endpoint.length > 1000 || !p256dh || !auth) return false;
  try {
    if (unb64u(p256dh).length !== 65 || unb64u(auth).length !== 16) return false;
  } catch {
    return false;
  }
  await table(d1);
  await d1
    .prepare(
      `insert into push_subscriptions (endpoint, p256dh, auth, label) values (?, ?, ?, ?)
       on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, label = excluded.label`
    )
    .bind(endpoint, p256dh, auth, String(label ?? "").slice(0, 60) || null)
    .run();
  return true;
}

export async function removeSubscription(d1, endpoint) {
  await table(d1);
  await d1.prepare("delete from push_subscriptions where endpoint = ?").bind(String(endpoint)).run();
}

export async function listSubscriptions(d1) {
  await table(d1);
  const { results } = await d1.prepare("select endpoint, p256dh, auth, label, created_at from push_subscriptions order by created_at").all();
  return results;
}

// ── Sending ──────────────────────────────────────────────────────────────────

// Shows { title, body, url, tag } on every signed-up device (the service
// worker, shared/hosts/sw.js, turns it into a notification) and says how each
// went: [{ to, ok, status, detail }]. Never throws. Given an endpoint, it
// goes to that one device only. A device whose browser has
// dropped its subscription is forgotten.
export async function sendWebPush(d1, message, endpoint) {
  if (!d1) return [];
  let devices;
  let signer;
  try {
    devices = (await listSubscriptions(d1)).filter((d) => !endpoint || d.endpoint === endpoint);
    if (!devices.length) return [];
    signer = await vapidSigner(await siteKeys(d1));
  } catch (err) {
    console.error("Web push failed", String(err?.message));
    return [{ to: "web push", ok: false, status: 0, detail: `Could not start: ${String(err?.message)}` }];
  }
  const payload = encoder.encode(
    JSON.stringify({
      title: String(message.title ?? "").slice(0, 200),
      body: String(message.body ?? "").slice(0, 2000),
      url: message.url || "/",
      tag: message.tag,
    })
  );
  return Promise.all(
    devices.map(async (device) => {
      const to = device.label || new URL(device.endpoint).hostname;
      try {
        const resp = await fetch(device.endpoint, {
          method: "POST",
          headers: {
            authorization: await signer(new URL(device.endpoint).origin),
            "content-encoding": "aes128gcm",
            "content-type": "application/octet-stream",
            ttl: String(TTL),
            urgency: "normal",
          },
          body: await encrypt(device, payload),
        });
        if (resp.status === 404 || resp.status === 410) {
          await removeSubscription(d1, device.endpoint);
          return { to, ok: false, status: resp.status, detail: "This device is no longer signed up; forgotten." };
        }
        const detail = resp.ok ? "sent" : (await resp.text()).slice(0, 300);
        if (!resp.ok) console.error("Web push failed", resp.status, detail);
        return { to, ok: resp.ok, status: resp.status, detail };
      } catch (err) {
        console.error("Web push failed", String(err?.message));
        return { to, ok: false, status: 0, detail: `Could not send: ${String(err?.message)}` };
      }
    })
  );
}

// VAPID: proof to the push service that the request comes from this site. A
// short-lived token naming the service, signed with the site's private key.
// Returns a function giving the Authorization header for one push service.
async function vapidSigner(keys) {
  const publicKey = unb64u(keys.public); // 0x04, then x and y, 32 bytes each
  const key = await crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x: b64u(publicKey.slice(1, 33)),
      y: b64u(publicKey.slice(33, 65)),
      d: keys.private,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
  const tokens = new Map(); // one per push service
  return async (audience) => {
    if (!tokens.has(audience)) {
      const claims = { aud: audience, exp: Math.floor(Date.now() / 1000) + 12 * 60 * 60, sub: CONTACT };
      const unsigned = `${b64u(encoder.encode('{"typ":"JWT","alg":"ES256"}'))}.${b64u(encoder.encode(JSON.stringify(claims)))}`;
      const signature = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(unsigned));
      tokens.set(audience, `${unsigned}.${b64u(signature)}`);
    }
    return `vapid t=${tokens.get(audience)}, k=${b64u(publicKey)}`;
  };
}

async function hkdf(secret, salt, info, bytes) {
  const key = await crypto.subtle.importKey("raw", secret, "HKDF", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({ name: "HKDF", hash: "SHA-256", salt, info }, key, bytes * 8));
}

// Encrypts a message so that only the one browser can read it (RFC 8291).
// A throwaway key pair is made for each message and its public half sent along.
export async function encrypt(device, payload) {
  const theirs = unb64u(device.p256dh);
  const authSecret = unb64u(device.auth);
  const ours = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const oursPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ours.publicKey));
  const theirKey = await crypto.subtle.importKey("raw", theirs, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const shared = new Uint8Array(await crypto.subtle.deriveBits({ name: "ECDH", public: theirKey }, ours.privateKey, 256));

  const material = await hkdf(shared, authSecret, concat(encoder.encode("WebPush: info\0"), theirs, oursPublic), 32);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const contentKey = await hkdf(material, salt, encoder.encode("Content-Encoding: aes128gcm\0"), 16);
  const nonce = await hkdf(material, salt, encoder.encode("Content-Encoding: nonce\0"), 12);

  const aes = await crypto.subtle.importKey("raw", contentKey, "AES-GCM", false, ["encrypt"]);
  // The 2 marks the end of the last (and only) record.
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce }, aes, concat(payload, [2])));

  // Header: salt, record size (4096, big-endian), then our public key and its length.
  return concat(salt, [0, 0, 16, 0], [oursPublic.length], oursPublic, sealed);
}
