import type {
  AccountView,
  CardView,
  ClaimResult,
  RankView,
  RelicView,
  SlimTx,
  StatsView,
  WeeklyView,
} from "../../chain/src/ledger";
import type { Wallet } from "./wallet";

export type {
  AccountView,
  CardView,
  ClaimResult,
  RankView,
  RelicView,
  SlimTx,
  StatsView,
  WeeklyView,
};

/** `code` is "offline" when the coin server can't be reached. */
export class CoinError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
let clockOffset = 0;

async function call(path: string, init?: RequestInit): Promise<unknown> {
  let response: Response, body: { error?: string; message?: string; now?: number };
  try {
    response = await fetch(path, init);
    // A static host answers with a page instead of JSON: no coin server there.
    body = await response.json();
  } catch {
    throw new CoinError("offline", "The coin server is offline.");
  }
  if (response.ok) return body;
  if (body.error === "clock" && body.now) clockOffset = body.now - Date.now();
  throw new CoinError(
    response.status >= 500 ? "offline" : (body.error ?? "offline"),
    body.message ?? "The coin server is offline.",
  );
}
export const get = <T>(path: string) => call(path) as Promise<T>;

/** A signed request, retried once if only this device's clock was wrong. */
export async function post<T>(
  wallet: Wallet,
  path: string,
  body: object,
  extra: object = {},
): Promise<T> {
  const text = JSON.stringify(body);
  const send = async () => {
    const auth = await wallet.sign(path, text, Date.now() + clockOffset);
    return call(path, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        address: auth.address,
        ts: auth.ts,
        body: text,
        sig: auth.sig,
        ...extra,
      }),
    }) as Promise<T>;
  };
  try {
    return await send();
  } catch (error) {
    if ((error as CoinError).code !== "clock") throw error;
    return send();
  }
}

let last: Promise<unknown> = Promise.resolve();
/**
 * An action that uses the account's next number, so it can only happen once.
 * Actions run one at a time; if another tab used the number, try the next.
 */
export function act<T>(
  wallet: Wallet,
  path: string,
  body: object,
  extra?: object,
): Promise<T> {
  const run = async () => {
    for (let attempt = 0; ; attempt++) {
      const { nonce } = await get<AccountView>(`/api/account/${wallet.address}`);
      try {
        return await post<T>(wallet, path, { ...body, nonce: nonce + 1 }, extra);
      } catch (error) {
        if ((error as CoinError).code !== "nonce" || attempt) throw error;
      }
    }
  };
  const result = last.then(run, run);
  last = result.catch(() => {});
  return result;
}
