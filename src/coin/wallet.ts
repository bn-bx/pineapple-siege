import { signedText, type Auth } from "./core/chain";
import { addressOf, toBase64, utf8 } from "./core/encoding";
import { nameOf } from "./core/names";

const DB = "sppc-wallet",
  STORE = "keys",
  SLOT = "main";
const BACKUP = "sppc-backup-1:";
interface StoredKey {
  d: string;
  x: string;
}
export interface Wallet {
  address: string;
  name: string;
  sign(path: string, body: string, ts: number): Promise<Auth>;
  /** Everything needed to restore this wallet on another device. */
  backup(): string;
}

function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const open = indexedDB.open(DB, 1);
    open.onupgradeneeded = () => open.result.createObjectStore(STORE);
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
}
async function store<T>(
  mode: IDBTransactionMode,
  run: (s: IDBObjectStore, done: (value: T) => void) => void,
): Promise<T> {
  const db = await database();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      let value: T;
      run(tx.objectStore(STORE), (v) => (value = v));
      tx.oncomplete = () => resolve(value);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

const bytes = (url: string) =>
  Uint8Array.from(atob(url.replaceAll("-", "+").replaceAll("_", "/")), (c) =>
    c.charCodeAt(0),
  );
async function fromKey(key: StoredKey): Promise<Wallet> {
  const jwk = { kty: "OKP", crv: "Ed25519", ...key };
  const secret = await crypto.subtle.importKey("jwk", jwk, "Ed25519", false, [
    "sign",
  ]);
  const address = addressOf(bytes(key.x));
  return {
    address,
    name: nameOf(address),
    async sign(path, body, ts) {
      const auth = { address, ts, path, body };
      const sig = await crypto.subtle.sign(
        "Ed25519",
        secret,
        utf8(signedText(auth)),
      );
      return { ...auth, sig: toBase64(new Uint8Array(sig)) };
    },
    backup: () => `${BACKUP}${key.d}.${key.x}`,
  };
}
async function newKey(): Promise<StoredKey> {
  const pair = (await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const jwk = await crypto.subtle.exportKey("jwk", pair.privateKey);
  return { d: jwk.d!, x: jwk.x! };
}

/** This browser's wallet, created on first use. Rejects if unsupported. */
export async function openWallet(): Promise<Wallet> {
  const known = await store<StoredKey | undefined>("readonly", (s, done) => {
    const get = s.get(SLOT);
    get.onsuccess = () => done(get.result);
  });
  if (known) return fromKey(known);
  const fresh = await newKey();
  // Another tab may have won the race; whichever was stored first is the wallet.
  const kept = await store<StoredKey>("readwrite", (s, done) => {
    const get = s.get(SLOT);
    get.onsuccess = () => {
      if (!get.result) s.put(fresh, SLOT);
      done(get.result ?? fresh);
    };
  });
  // Ask the browser not to clear the key when it is short of space.
  void navigator.storage?.persist?.().catch(() => false);
  return fromKey(kept);
}

/** Replaces this browser's wallet with a backed-up one. */
export async function restoreWallet(text: string): Promise<Wallet> {
  const m = /^sppc-backup-1:([\w-]{43})\.([\w-]{43})$/.exec(text.trim());
  if (!m) throw Error("That is not an SPPC backup.");
  const key = { d: m[1], x: m[2] };
  let wallet: Wallet;
  try {
    wallet = await fromKey(key);
    const { verifyAuth } = await import("./core/chain");
    // Both halves of the key must belong together.
    if (!(await verifyAuth(await wallet.sign("/test", "{}", 0)))) throw Error();
  } catch {
    throw Error("That backup is damaged.");
  }
  await store<void>("readwrite", (s, done) => {
    s.put(key, SLOT);
    done();
  });
  return wallet;
}
