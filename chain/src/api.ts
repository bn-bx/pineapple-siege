import { signedText, verifyAuth, type Auth } from "../../src/coin/core/chain";
import { fromBase64, hashHex, hex, keyOf, utf8 } from "../../src/coin/core/encoding";
import * as R from "../../src/coin/core/rules";
import { Ledger, Refused, type ClaimBatch } from "./ledger";

/** Room for a 150 KB image in base64 plus its caption and signature. */
const MAX_BODY = 220_000;
const json = (value: unknown, status = 200, cache = 0) =>
  new Response(JSON.stringify(value), {
    status,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": cache ? `public, max-age=${cache}` : "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
const count = (value: unknown, most: number) =>
  Number.isSafeInteger(value) && (value as number) >= 0
    ? Math.min(value as number, most)
    : 0;

/** Checks the shape of a claim; the ledger decides what it is worth. */
export function readBatch(b: Record<string, unknown>): ClaimBatch {
  const bad = () => new Refused("request", "That request is malformed.");
  if (
    typeof b.session !== "string" ||
    typeof b.batch !== "string" ||
    !/^[0-9a-f-]{8,40}$/.test(b.batch) ||
    typeof b.island !== "string" ||
    !R.ISLAND.test(b.island) ||
    (b.realm !== "surface" && b.realm !== "hell") ||
    !Array.isArray(b.sites) ||
    b.sites.length > 200
  )
    throw bad();
  const sites = b.sites.map((s): [number, R.SiteKind] => {
    if (!Array.isArray(s) || !Number.isInteger(s[0]) || s[0] < 0 || s[0] >= R.MAX_SITE_INDEX || !R.isSiteKind(s[1]))
      throw bad();
    return [s[0], s[1]];
  });
  return {
    session: b.session,
    batch: b.batch,
    island: b.island,
    realm: b.realm,
    sites,
    eye: b.eye === true,
    rage: b.rage === true,
    monsters: count(b.monsters, 5000),
    flies: count(b.flies, 5000),
    hell: count(b.hell, 100),
    christmas: b.christmas === true,
  };
}
/** The image format from its first bytes, whatever the sender called it. */
export function imageType(data: Uint8Array): "webp" | "jpg" | undefined {
  const text = (from: number, to: number) =>
    String.fromCharCode(...data.subarray(from, to));
  if (text(0, 4) === "RIFF" && text(8, 12) === "WEBP") return "webp";
  if (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return "jpg";
  return undefined;
}

async function admin(request: Request, secret?: string) {
  const given = request.headers.get("Authorization")?.replace(/^Bearer /, "");
  // Compare hashes, so timing says nothing about the secret.
  if (!secret || !given || hashHex(given) !== hashHex(secret))
    throw new Refused("admin", "Not allowed.");
}

export interface ApiOptions {
  adminSecret?: string;
  now?: () => number;
}
/** Answers every /api and /cards request against one ledger. */
export async function handle(
  request: Request,
  ledger: Ledger,
  options: ApiOptions = {},
): Promise<Response> {
  const now = options.now ?? Date.now;
  const url = new URL(request.url),
    path = url.pathname.replace(/\/$/, "");
  try {
    if (request.method === "GET") return await read(request, url, path, ledger, options);
    if (request.method !== "POST") return json({ error: "method" }, 405);
    if (Number(request.headers.get("Content-Length") ?? 0) > MAX_BODY)
      return json({ error: "size", message: "That is too large." }, 413);
    const text = await request.text();
    if (text.length > MAX_BODY)
      return json({ error: "size", message: "That is too large." }, 413);
    let sent: Record<string, unknown>;
    let auth: Auth, body: Record<string, unknown>;
    try {
      sent = JSON.parse(text);
      if (path === "/api/admin/moderate") {
        await admin(request, options.adminSecret);
        if (sent.action !== "remove" && sent.action !== "clear")
          throw new Refused("request", "Unknown action.");
        return json(ledger.moderate(sent.postcard, sent.action));
      }
      const { address, ts, body: signed, sig } = sent as Record<string, string>;
      if (typeof signed !== "string" || typeof sig !== "string" || !keyOf(address))
        throw Error();
      auth = { address, ts: Number(ts), path, body: signed, sig };
      body = JSON.parse(signed);
      if (!body || typeof body !== "object") throw Error();
    } catch (error) {
      if (error instanceof Refused) throw error;
      throw new Refused("request", "That request is malformed.");
    }
    if (!(Math.abs(now() - auth.ts) <= R.CLOCK_WINDOW_MS))
      return json({ error: "clock", now: now(), message: "Your clock is off." }, 400);
    if (!(await verifyAuth(auth)))
      throw new Refused("signature", "The signature does not match.");
    return json(await write(request, path, auth, body, sent, ledger));
  } catch (error) {
    if (error instanceof Refused)
      return json(
        { error: error.code, message: error.message },
        error.code === "admin" ? 403 : 400,
      );
    console.error(error);
    return json({ error: "server", message: "Something went wrong." }, 500);
  }
}
async function write(
  request: Request,
  path: string,
  auth: Auth,
  b: Record<string, unknown>,
  sent: Record<string, unknown>,
  ledger: Ledger,
): Promise<unknown> {
  switch (path) {
    case "/api/session": {
      const ip = request.headers.get("CF-Connecting-IP") ?? "local";
      return ledger.startSession(auth.address, hashHex(`sppc-ip:${ip}`));
    }
    case "/api/claim":
      return ledger.claim(auth.address, readBatch(b));
    case "/api/transfer":
      return ledger.transfer(auth, b.to, b.amount, b.nonce);
    case "/api/relic/gift":
      return ledger.giftRelic(auth, b.relic, b.to, b.nonce);
    case "/api/relic/list":
      return ledger.listRelic(auth, b.relic, b.price, b.nonce);
    case "/api/relic/unlist":
      return ledger.unlistRelic(auth, b.relic, b.nonce);
    case "/api/relic/buy":
      return ledger.buyRelic(auth, b.relic, b.price, b.nonce);
    case "/api/relic/forge":
      return ledger.forge(auth, b.type, b.relics, b.nonce);
    case "/api/postcard": {
      let data: Uint8Array<ArrayBuffer>;
      try {
        data = fromBase64(String(sent.image));
      } catch {
        throw new Refused("image", "That photo could not be read.");
      }
      const caption = String(sent.caption ?? "").trim();
      const ext = imageType(data);
      if (!ext || data.length > R.MAX_IMAGE_BYTES)
        throw new Refused("image", "That photo is too large or not a photo.");
      if ([...caption].length > R.CAPTION_LENGTH || b.caption !== hashHex(caption))
        throw new Refused("caption", "That caption can't be used.");
      if (typeof b.island !== "string" || !R.ISLAND.test(b.island))
        throw new Refused("request", "That island code is unknown.");
      const image = hex(new Uint8Array(await crypto.subtle.digest("SHA-256", data)));
      if (b.image !== image)
        throw new Refused("image", "The photo does not match its signature.");
      return ledger.mintPostcard(auth, { image, ext, data, caption, island: b.island }, b.nonce);
    }
    case "/api/postcard/send":
      return ledger.sendPostcard(auth, b.postcard, b.to, b.nonce);
    case "/api/postcard/tip":
      return ledger.tipPostcard(auth, b.postcard, b.amount, b.nonce);
    case "/api/postcard/report":
      return ledger.reportPostcard(auth.address, b.postcard);
  }
  throw new Refused("request", "There is nothing here.");
}
async function read(
  request: Request,
  url: URL,
  path: string,
  ledger: Ledger,
  options: ApiOptions,
): Promise<Response> {
  const card = /^\/cards\/([0-9a-f]{64})\.(webp|jpg)$/.exec(path);
  if (card) {
    const asAdmin = request.headers.has("Authorization");
    if (asAdmin) await admin(request, options.adminSecret);
    const image = ledger.image(card[1], asAdmin);
    if (!image || image.ext !== card[2]) return json({ error: "missing" }, 404);
    return new Response(image.data as Uint8Array<ArrayBuffer>, {
      headers: {
        "Content-Type": image.ext === "webp" ? "image/webp" : "image/jpeg",
        "Cache-Control": asAdmin ? "no-store" : "public, max-age=3600",
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
      },
    });
  }
  const [, , route, value] = path.split("/");
  const found = (item: unknown, cache = 30) =>
    item ? json(item, 200, cache) : json({ error: "missing", message: "Not found." }, 404);
  switch (route) {
    case "account":
      return keyOf(value) ? json(ledger.account(value)) : found(undefined);
    case "leaderboard":
      return json(
        ledger.leaderboard(url.searchParams.get("by") === "balance" ? "balance" : "lifetime"),
        200,
        300,
      );
    case "stats":
      return json(ledger.stats(), 200, 60);
    case "weekly":
      return json(ledger.weekly(), 200, 60);
    case "market":
      return json(ledger.market(), 200, 15);
    case "relic":
      return found(ledger.relicView(Number(value)));
    case "postcards": {
      const sort = url.searchParams.get("sort");
      return json(ledger.gallery(sort === "top" || sort === "week" ? sort : "new"), 200, 60);
    }
    case "postcard": {
      const row = ledger.postcard(Number(value));
      return found(row && (row.status === "ok" || row.status === "cleared") && ledger.cardView(row), 60);
    }
    case "blocks": {
      const before = Number(url.searchParams.get("before"));
      return json(ledger.blocks(before > 0 ? before : undefined), 200, 30);
    }
    case "chain":
      return json(ledger.chain(count(Number(url.searchParams.get("from")), 1e9)), 200, 30);
    case "block":
      return found(ledger.block(Number(value)), 300);
    case "tx":
      return found(ledger.tx(value ?? ""));
    case "admin":
      await admin(request, options.adminSecret);
      return json(ledger.reported());
  }
  return found(undefined);
}
/** Used by tests and the client to build a signed request. */
export const signingBytes = (auth: Omit<Auth, "sig">) => utf8(signedText(auth));
