import { BLOCK_SECONDS } from "../../src/coin/core/rules";
import { handle } from "./api";
import { forward, type ChainNamespace } from "./edge";
import { Ledger, type Sql, type SqlValue } from "./ledger";

/** The few Durable Object APIs used here. */
interface Storage {
  sql: { exec(query: string, ...params: SqlValue[]): { toArray(): unknown[] } };
  transactionSync<T>(run: () => T): T;
  getAlarm(): Promise<number | null>;
  setAlarm(at: number): Promise<void>;
}
interface Env {
  CHAIN: ChainNamespace;
  ADMIN_SECRET?: string;
}
const random = () =>
  crypto.getRandomValues(new Uint32Array(1))[0] / 0x1_0000_0000;

/**
 * The whole chain, in one Durable Object. Ledger writes are synchronous, so
 * each request's changes land together and in order.
 */
export class Chain {
  private ledger: Ledger;
  constructor(
    private state: { storage: Storage },
    private env: Env,
  ) {
    const storage = state.storage;
    const sql: Sql = {
      all: <T>(query: string, ...params: SqlValue[]) =>
        storage.sql
          .exec(
            query,
            ...params.map((p) =>
              p instanceof Uint8Array ? (p.slice().buffer as ArrayBuffer) : p,
            ),
          )
          .toArray() as T[],
      transaction: (run) => storage.transactionSync(run),
    };
    this.ledger = new Ledger(sql, Date.now, random);
  }
  async fetch(request: Request): Promise<Response> {
    const response = await handle(request, this.ledger, {
      adminSecret: this.env.ADMIN_SECRET,
    });
    if (request.method === "POST" && this.ledger.hasPending())
      await this.scheduleBlock();
    return response;
  }
  private async scheduleBlock() {
    if ((await this.state.storage.getAlarm()) === null)
      await this.state.storage.setAlarm(Date.now() + BLOCK_SECONDS * 1000);
  }
  async alarm() {
    this.ledger.seal();
  }
}

/** Not on the public internet; `wrangler dev` uses it as the local API. */
export default {
  fetch: (request: Request, env: Env) => forward(request, env.CHAIN),
};
