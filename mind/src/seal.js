// gork-mind sealing — AES-256-GCM for every secret-class value at rest
// (vault entries, google credentials, overlay API keys, handoff secrets).
// Key derived from GORK_SEAL_KEY (or GORK_SECRET) — never stored anywhere.

import crypto from "node:crypto";

function sealKeyBytes(brain) {
  const secret = process.env.GORK_SEAL_KEY || process.env.GORK_SECRET || "gork-mind-dev-seal";
  return crypto.scryptSync(secret, "gork-mind-seal", 32);
}

export function sealText(brain, text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", sealKeyBytes(brain), iv);
  const s = Buffer.concat([cipher.update(String(text), "utf8"), cipher.final()]);
  return { s: s.toString("base64"), iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64") };
}

export function openText(brain, obj) {
  try {
    const decipher = crypto.createDecipheriv("aes-256-gcm", sealKeyBytes(brain), Buffer.from(obj.iv, "base64"));
    decipher.setAuthTag(Buffer.from(obj.tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(obj.s, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}

export function isSealed(v) {
  return Boolean(v && typeof v === "object" && typeof v.s === "string" && typeof v.iv === "string" && typeof v.tag === "string");
}
