import { DatabaseSync } from "node:sqlite";
import { Ledger, type Sql, type SqlValue } from "../chain/src/ledger";
import { handle } from "../chain/src/api";
import { signedText } from "../src/coin/core/chain";
import { addressOf, toBase64, utf8 } from "../src/coin/core/encoding";

export function openSql() {
  const db = new DatabaseSync(":memory:");
  const sql: Sql = {
    all: <T>(query: string, ...params: SqlValue[]) =>
      db.prepare(query).all(...(params as never[])) as T[],
    transaction: (run) => {
      db.exec("BEGIN");
      try {
        const result = run();
        db.exec("COMMIT");
        return result;
      } catch (error) {
        db.exec("ROLLBACK");
        throw error;
      }
    },
  };
  return { db, sql };
}
export async function makeWallet() {
  const pair = (await crypto.subtle.generateKey("Ed25519", true, [
    "sign",
    "verify",
  ])) as CryptoKeyPair;
  const address = addressOf(
    new Uint8Array(await crypto.subtle.exportKey("raw", pair.publicKey)),
  );
  return { address, key: pair.privateKey, nonce: 0 };
}
export type TestWallet = Awaited<ReturnType<typeof makeWallet>>;

/** A server on an in-memory database with a clock and dice the test controls. */
export function makeServer() {
  const { db, sql } = openSql();
  const world = { now: Date.UTC(2026, 11, 22, 12), dice: 0.999 };
  const ledger = new Ledger(sql, () => world.now, () => world.dice);
  const send = (request: Request) =>
    handle(request, ledger, { now: () => world.now, adminSecret: "hunter2" });
  return {
    db,
    ledger,
    world,
    send,
    async get(path: string, headers = {}) {
      const r = await send(new Request(`https://x${path}`, { headers }));
      return { status: r.status, body: await r.json() };
    },
    async signed(wallet: TestWallet, path: string, body: object, extra = {}) {
      const text = JSON.stringify(body);
      const auth = { address: wallet.address, ts: world.now, path, body: text };
      const sig = toBase64(
        new Uint8Array(
          await crypto.subtle.sign("Ed25519", wallet.key, utf8(signedText(auth))),
        ),
      );
      return new Request(`https://x${path}`, {
        method: "POST",
        headers: { "CF-Connecting-IP": "1.2.3.4" },
        body: JSON.stringify({ address: auth.address, ts: auth.ts, body: text, sig, ...extra }),
      });
    },
    async post(wallet: TestWallet, path: string, body: object, extra = {}) {
      const r = await send(await this.signed(wallet, path, body, extra));
      return { status: r.status, body: await r.json() };
    },
    /** An action that needs the wallet's next nonce. */
    async act(wallet: TestWallet, path: string, body: object, extra = {}) {
      const r = await this.post(wallet, path, { ...body, nonce: wallet.nonce + 1 }, extra);
      if (r.status === 200) wallet.nonce++;
      return r;
    },
    async play(wallet: TestWallet, batch: object) {
      const session = (await this.post(wallet, "/api/session", {})).body.session;
      return (
        await this.post(wallet, "/api/claim", {
          session,
          batch: crypto.randomUUID(),
          island: "PS8-0000ABCD",
          realm: "surface",
          sites: [],
          ...batch,
        })
      ).body;
    },
  };
}
