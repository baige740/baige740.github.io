const textEncoder = new TextEncoder();
const CLOUD_VERSION = 1;

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function bytesToBase64Url(bytes) {
  return bytesToBase64(bytes)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

function base64UrlToBytes(value) {
  const normalized = String(value).replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, character => character.charCodeAt(0));
}

async function digestHex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
}

async function gzip(bytes) {
  if (!("CompressionStream" in globalThis)) return { bytes, compression: "none" };
  const compressed = new Blob([bytes])
    .stream()
    .pipeThrough(new CompressionStream("gzip"));
  return {
    bytes: new Uint8Array(await new Response(compressed).arrayBuffer()),
    compression: "gzip",
  };
}

async function encryptionKey(code) {
  return crypto.subtle.importKey(
    "raw",
    base64UrlToBytes(code),
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
}

async function encodeBackup({ bundle, counts, code, knownHash }) {
  const serialized = textEncoder.encode(JSON.stringify(bundle));
  const hash = await digestHex(serialized);
  if (knownHash && hash === knownHash) return { hash, unchanged: true };

  const updatedAt = new Date().toISOString();
  const compressed = await gzip(serialized);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    await encryptionKey(code),
    compressed.bytes,
  );
  const body = JSON.stringify({
    format: "daylog-encrypted-backup",
    version: CLOUD_VERSION,
    updatedAt,
    digest: hash,
    counts,
    payload: {
      format: "DAYLOG1",
      version: CLOUD_VERSION,
      compression: compressed.compression,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    },
  });
  return {
    hash,
    unchanged: false,
    requestBody: body,
    requestBytes: body.length,
  };
}

self.addEventListener("message", event => {
  const requestId = event.data?.requestId;
  encodeBackup(event.data)
    .then(result => self.postMessage({ requestId, result }))
    .catch(error => {
      self.postMessage({
        requestId,
        error: error instanceof Error ? error.message : "后台加密失败",
      });
    });
});
