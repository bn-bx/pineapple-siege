import { canonical, fromBase64, hashHex, keyOf, utf8 } from "./encoding";
import { CAP } from "./rules";

/** The player's signature over the request that caused a transaction. */
export interface Auth {
  address: string;
  ts: number;
  path: string;
  /** The exact signed JSON text. */
  body: string;
  sig: string;
}
export type TxKind =
  | "reward"
  | "transfer"
  | "relic_mint"
  | "relic_gift"
  | "relic_list"
  | "relic_unlist"
  | "relic_sale"
  | "relic_forge"
  | "postcard_mint"
  | "postcard_send"
  | "postcard_tip"
  | "moderate";
export interface Tx {
  id: number;
  kind: TxKind;
  from: string | null;
  to: string | null;
  /** Pips moved from `from` (or minted) to `to`. */
  amount: number;
  /** Pips burned on top of, or out of, the amount; see `applyTx`. */
  fee: number;
  data: Record<string, unknown>;
  time: number;
  auth: Auth | null;
  hash: string;
}
export interface Block {
  height: number;
  prev: string;
  root: string;
  time: number;
  first: number;
  count: number;
  hash: string;
}
export const txHash = (tx: Omit<Tx, "hash">) => {
  const { id, kind, from, to, amount, fee, data, time, auth } = tx;
  return hashHex(
    canonical({ id, kind, from, to, amount, fee, data, time, auth }),
  );
};
export const blockHash = (b: Omit<Block, "hash">) => {
  const { height, prev, root, time, first, count } = b;
  return hashHex(canonical({ height, prev, root, time, first, count }));
};
export function merkleRoot(hashes: string[]): string {
  if (!hashes.length) return hashHex("");
  let level = hashes;
  while (level.length > 1) {
    const next: string[] = [];
    for (let i = 0; i < level.length; i += 2)
      next.push(hashHex(level[i] + (level[i + 1] ?? level[i])));
    level = next;
  }
  return level[0];
}
const genesis: Omit<Block, "hash"> = {
  height: 0,
  prev: "0".repeat(64),
  root: hashHex("Sweet Pickled Pineapple Coin. No real money, only brine."),
  time: 0,
  first: 1,
  count: 0,
};
export const GENESIS: Block = { ...genesis, hash: blockHash(genesis) };

export const signedText = (a: Omit<Auth, "sig">) =>
  `sppc-v1\n${a.path}\n${a.address}\n${a.ts}\n${hashHex(a.body)}`;
export async function verifyAuth(auth: Auth): Promise<boolean> {
  const raw = keyOf(auth.address);
  if (!raw) return false;
  try {
    const key = await crypto.subtle.importKey("raw", raw, "Ed25519", false, [
      "verify",
    ]);
    return await crypto.subtle.verify(
      "Ed25519",
      key,
      fromBase64(auth.sig),
      utf8(signedText(auth)),
    );
  } catch {
    return false;
  }
}

/** Kinds that only the server can create. */
const UNSIGNED = new Set<TxKind>(["reward", "relic_mint", "moderate"]);

/** Who must have signed a transaction, or undefined for a server one. */
const signerOf = (tx: Tx) => (UNSIGNED.has(tx.kind) ? undefined : tx.from);

/** The signed request must actually ask for what the transaction does. */
function matchesRequest(tx: Tx): boolean {
  const auth = tx.auth!;
  let b: Record<string, unknown>;
  try {
    b = JSON.parse(auth.body);
  } catch {
    return false;
  }
  const d = tx.data;
  switch (tx.kind) {
    case "transfer":
      return auth.path === "/api/transfer" && b.to === tx.to && b.amount === tx.amount;
    case "relic_gift":
      return auth.path === "/api/relic/gift" && b.to === tx.to && b.relic === d.relic;
    case "relic_list":
      return auth.path === "/api/relic/list" && b.relic === d.relic && b.price === d.price;
    case "relic_unlist":
      return auth.path === "/api/relic/unlist" && b.relic === d.relic;
    case "relic_sale":
      return (
        auth.path === "/api/relic/buy" &&
        b.relic === d.relic &&
        b.price === tx.amount + tx.fee
      );
    case "relic_forge":
      return (
        auth.path === "/api/relic/forge" &&
        b.type === d.type &&
        canonical(b.relics) === canonical(d.used)
      );
    case "postcard_mint":
      return (
        auth.path === "/api/postcard" &&
        b.image === d.image &&
        b.caption === d.caption &&
        b.island === d.island
      );
    case "postcard_send":
      return auth.path === "/api/postcard/send" && b.to === tx.to && b.postcard === d.postcard;
    case "postcard_tip":
      return (
        auth.path === "/api/postcard/tip" &&
        b.postcard === d.postcard &&
        b.amount === tx.amount
      );
    default:
      return false;
  }
}

export interface Replay {
  balances: Map<string, number>;
  relics: Map<number, string>;
  postcards: Map<number, string>;
  nonces: Map<string, number>;
  circulating: number;
}
export const newReplay = (): Replay => ({
  balances: new Map(),
  relics: new Map(),
  postcards: new Map(),
  nonces: new Map(),
  circulating: 0,
});
/** Replays one transaction, returning what is wrong with it, if anything. */
export function applyTx(state: Replay, tx: Tx): string | undefined {
  if (
    !Number.isSafeInteger(tx.amount) ||
    !Number.isSafeInteger(tx.fee) ||
    tx.amount < 0 ||
    tx.fee < 0
  )
    return "has an invalid amount";
  const move = (address: string | null, amount: number) => {
    if (!address || !amount) return;
    state.balances.set(address, (state.balances.get(address) ?? 0) + amount);
  };
  if (tx.kind === "reward") {
    move(tx.to, tx.amount);
    state.circulating += tx.amount;
    if (state.circulating > CAP) return "mints past the coin cap";
  } else if (tx.amount || tx.fee) {
    if ((state.balances.get(tx.from ?? "") ?? 0) < tx.amount + tx.fee)
      return "spends more than the sender had";
    move(tx.from, -tx.amount - tx.fee);
    move(tx.to, tx.amount);
    state.circulating -= tx.fee;
  }
  if (tx.auth && !UNSIGNED.has(tx.kind)) {
    const nonce = Number(JSON.parse(tx.auth.body).nonce);
    if (nonce !== (state.nonces.get(tx.from!) ?? 0) + 1)
      return "is out of order for its sender";
    state.nonces.set(tx.from!, nonce);
  }
  const relic = tx.data.relic as number,
    card = tx.data.postcard as number;
  switch (tx.kind) {
    case "relic_mint":
      if (state.relics.has(relic)) return "mints a relic twice";
      state.relics.set(relic, tx.to!);
      break;
    case "relic_forge":
      for (const used of tx.data.used as number[]) {
        if (state.relics.get(used) !== tx.from)
          return "forges with a relic the sender did not own";
        state.relics.delete(used);
      }
      state.relics.set(relic, tx.from!);
      break;
    case "relic_gift":
    case "relic_list":
    case "relic_unlist":
      if (state.relics.get(relic) !== tx.from)
        return "moves a relic the sender did not own";
      if (tx.kind === "relic_gift") state.relics.set(relic, tx.to!);
      break;
    case "relic_sale":
      if (state.relics.get(relic) !== tx.to)
        return "sells a relic the seller did not own";
      state.relics.set(relic, tx.from!);
      break;
    case "postcard_mint":
      state.postcards.set(card, tx.from!);
      break;
    case "postcard_send":
      if (state.postcards.get(card) !== tx.from)
        return "sends a postcard the sender did not own";
      state.postcards.set(card, tx.to!);
  }
  return undefined;
}

export interface ChainPart {
  blocks: Block[];
  txs: Tx[];
}
/**
 * Checks a chain from genesis: hashes, links, Merkle roots, player signatures,
 * and that nobody spent coins or moved items they did not have.
 */
export async function verifyChain(
  parts: AsyncIterable<ChainPart> | Iterable<ChainPart>,
  progress: (height: number) => void = () => {},
): Promise<{ ok: boolean; blocks: number; txs: number; error?: string; state: Replay }> {
  const state = newReplay();
  let previous = GENESIS,
    next = 1,
    txs = 0;
  const fail = (error: string) => ({
    ok: false,
    blocks: previous.height,
    txs,
    error,
    state,
  });
  for await (const part of parts) {
    const byId = new Map(part.txs.map((t) => [t.id, t]));
    for (const block of part.blocks) {
      if (block.height === 0) {
        if (block.hash !== GENESIS.hash) return fail("The first block is wrong");
        continue;
      }
      const name = `Block ${block.height}`;
      if (block.height !== previous.height + 1 || block.prev !== previous.hash)
        return fail(`${name} does not follow block ${previous.height}`);
      if (blockHash(block) !== block.hash) return fail(`${name} was altered`);
      if (block.first !== next) return fail(`${name} skips transactions`);
      const hashes: string[] = [];
      for (let id = block.first; id < block.first + block.count; id++) {
        const tx = byId.get(id);
        if (!tx) return fail(`${name} is missing transaction ${id}`);
        const what = `Transaction ${id}`;
        if (txHash(tx) !== tx.hash) return fail(`${what} was altered`);
        const signer = signerOf(tx);
        if (signer !== undefined) {
          if (
            !tx.auth ||
            tx.auth.address !== signer ||
            !matchesRequest(tx) ||
            !(await verifyAuth(tx.auth))
          )
            return fail(`${what} is not signed by its sender`);
        }
        const problem = applyTx(state, tx);
        if (problem) return fail(`${what} ${problem}`);
        hashes.push(tx.hash);
        txs++;
      }
      if (merkleRoot(hashes) !== block.root)
        return fail(`${name}'s transactions do not match it`);
      next = block.first + block.count;
      previous = block;
      progress(block.height);
    }
  }
  return { ok: true, blocks: previous.height, txs, state };
}
