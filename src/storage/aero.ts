/**
 * The .aero save file. The model state is written as JSON, then encrypted with
 * a password: PBKDF2-SHA-256 stretches the password into a key, and AES-256-GCM
 * encrypts and seals the content, so any change to the file is detected.
 * Uses the Web Crypto API built into browsers (and Node 20+). Nothing is sent anywhere.
 */
export const FORMAT = "aero";
/**
 * The save file's format version, written in the readable header. Bump it when
 * the saved state changes shape or gains something older files lack, and add a
 * step to the open path (`openAppState` in src/state/app.ts) that brings an older
 * file up to date. 1: first release. 2: settings include the pricing settings.
 */
export const FORMAT_VERSION = 2;
export const PBKDF2_ITERATIONS = 600_000;

export interface AeroEnvelope {
  format: typeof FORMAT;
  formatVersion: number;
  engineVersion: string;
  createdBy: string;
  kdf: { name: "PBKDF2"; hash: "SHA-256"; iterations: number; salt: string };
  cipher: { name: "AES-GCM"; iv: string };
  data: string;
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const toB64 = (b: Uint8Array) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function deriveKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", enc.encode(password), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function saveAero(state: unknown, password: string, engineVersion: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  if (password.length < 8) throw new Error("Use a password of at least 8 characters");
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(password, salt, iterations);
  const plain = enc.encode(JSON.stringify(state));
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv: iv as BufferSource }, key, plain as BufferSource));
  const envelope: AeroEnvelope = {
    format: FORMAT,
    formatVersion: FORMAT_VERSION,
    engineVersion,
    createdBy: "aeroprice",
    kdf: { name: "PBKDF2", hash: "SHA-256", iterations, salt: toB64(salt) },
    cipher: { name: "AES-GCM", iv: toB64(iv) },
    data: toB64(sealed),
  };
  return JSON.stringify(envelope, null, 1);
}

export async function openAero(text: string, password: string): Promise<{ state: unknown; envelope: AeroEnvelope }> {
  let envelope: AeroEnvelope;
  try {
    envelope = JSON.parse(text);
  } catch {
    throw new Error("This is not an .aero file");
  }
  if (envelope?.format !== FORMAT || !Number.isInteger(envelope.formatVersion) || envelope.formatVersion < 1) throw new Error("This is not an .aero file");
  if (envelope.formatVersion > FORMAT_VERSION) throw new Error("This file was saved by a newer version of the app");
  const key = await deriveKey(password, fromB64(envelope.kdf.salt), envelope.kdf.iterations);
  let plain: ArrayBuffer;
  try {
    plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(envelope.cipher.iv) as BufferSource }, key, fromB64(envelope.data) as BufferSource);
  } catch {
    throw new Error("Wrong password, or the file has been changed");
  }
  return { state: JSON.parse(dec.decode(plain)), envelope };
}
