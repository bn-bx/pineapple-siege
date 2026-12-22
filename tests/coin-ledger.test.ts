import { describe, expect, it } from "vitest";
import { hashHex, hex, sha256, toBase64 } from "../src/coin/core/encoding";
import { verifyChain, type ChainPart } from "../src/coin/core/chain";
import * as R from "../src/coin/core/rules";
import { makeServer, makeWallet, type TestWallet } from "./coin-helpers";

type Server = ReturnType<typeof makeServer>;
const SPPC = (n: number) => n * R.PIPS;
const castle = (i: number) => [i, "castle"];
/** A wallet with coins: the login, a first castle and the castle itself. */
async function funded(server: Server) {
  const wallet = await makeWallet();
  await server.play(wallet, { sites: [castle(1)] });
  return wallet;
}
const view = async (s: Server, w: TestWallet) =>
  (await s.get(`/api/account/${w.address}`)).body;
const photo = (n: number) => {
  const data = new Uint8Array(200).fill(n);
  data.set([0xff, 0xd8, 0xff]);
  return data;
};
async function mint(s: Server, w: TestWallet, n: number, caption = "Boom") {
  const data = photo(n);
  return s.act(
    w,
    "/api/postcard",
    { image: hex(sha256(data)), caption: hashHex(caption), island: "PS8-0000ABCD" },
    { image: toBase64(data), caption },
  );
}
function parts(s: Server): ChainPart[] {
  const out: ChainPart[] = [];
  for (let from = 0; ; ) {
    const part = JSON.parse(JSON.stringify(s.ledger.chain(from)));
    if (!part.blocks.length) return out;
    out.push(part);
    from = part.blocks.at(-1).height + 1;
  }
}

describe("earning", () => {
  it("pays the login once a day and each site once", async () => {
    const s = makeServer(),
      w = await makeWallet();
    const first = await s.play(w, { sites: [castle(1), [2, "town"]] });
    // 15 + 5, and 10 for each of the two firsts; the login was 5.
    expect(first.paid).toBe(SPPC(40));
    expect(first.balance).toBe(SPPC(45));
    const again = await s.play(w, { sites: [castle(1), castle(3)] });
    expect(again.paid).toBe(SPPC(15));
    expect(again.balance).toBe(SPPC(60));
    s.world.now += 86_400_000;
    expect((await s.play(w, {})).balance).toBe(SPPC(65));
  });
  it("never pays the same batch twice", async () => {
    const s = makeServer(),
      w = await makeWallet();
    const { session } = (await s.post(w, "/api/session", {})).body;
    const batch = {
      session, batch: "aaaaaaaa-1", island: "PS8-0000ABCD", realm: "surface",
      sites: [], monsters: 20,
    };
    const one = await s.post(w, "/api/claim", { ...batch, batch: "aaaaaaaa1" });
    const two = await s.post(w, "/api/claim", { ...batch, batch: "aaaaaaaa1" });
    expect(one.body.paid).toBe(SPPC(14));
    expect(two.body).toMatchObject({ paid: 0, balance: one.body.balance });
  });
  it("has no daily limit on earnings", async () => {
    const s = makeServer(),
      w = await makeWallet();
    const r = await s.play(w, { sites: Array.from({ length: 12 }, (_, i) => castle(i)) });
    // Login, twelve castles and the first-castle bonus.
    expect(r.paid).toBe(SPPC(190));
    expect((await s.play(w, { sites: [castle(50)] })).paid).toBe(SPPC(15));
    s.world.now += 86_400_000;
    expect((await s.play(w, { sites: [castle(51)] })).paid).toBe(SPPC(15));
  });
  it("ignores more kills and sites than a session has time for", async () => {
    const s = makeServer(),
      w = await makeWallet();
    await s.play(w, { monsters: 5000, sites: Array.from({ length: 200 }, (_, i) => [i, "other"]) });
    const c = s.ledger.stats().totals;
    expect(c.monsters).toBe(R.killBudget(0));
    expect(c.sites).toBe(R.siteBudget(0));
  });
  it("limits each wallet by the hour, even across sessions and islands", async () => {
    const s = makeServer(),
      w = await makeWallet(),
      other = await makeWallet();
    const cheat = (i: number, wallet = w) =>
      s.play(wallet, {
        island: `PS8-${i.toString(16).toUpperCase().padStart(8, "0")}`,
        sites: Array.from({ length: 25 }, (_, n) => castle(n)),
        eye: true,
        rage: true,
        monsters: 200,
      });
    for (let i = 0; i < 40; i++) await cheat(i);
    const c = s.ledger.stats().totals;
    expect(c).toMatchObject({ sites: R.HOURLY.sites, rages: R.HOURLY.rages, monsters: R.HOURLY.kills });
    expect((await cheat(41)).paid).toBe(0);
    expect((await cheat(41, other)).paid).toBeGreaterThan(0);
    // What was over the limit is not marked as claimed, so it can pay later.
    s.world.now += 3_600_000;
    const next = await cheat(41);
    expect(next.paid).toBe(SPPC(25 * 15 + 10 + 20 + 20));
  });
  it("refuses ended sessions, bad signatures and old requests", async () => {
    const s = makeServer(),
      w = await makeWallet(),
      other = await makeWallet();
    await s.play(w, {});
    const claim = { session: "nope", batch: "bbbbbbbb", island: "PS8-0000ABCD", realm: "surface", sites: [] };
    expect((await s.post(w, "/api/claim", claim)).body.error).toBe("session");
    expect((await s.post({ ...w, key: other.key }, "/api/session", {})).body.error).toBe("signature");
    const old = await s.signed(w, "/api/session", {});
    s.world.now += R.CLOCK_WINDOW_MS + 1;
    expect(await (await s.send(old)).json()).toMatchObject({ error: "clock", now: s.world.now });
  });
  it("limits new wallets from one connection", async () => {
    const s = makeServer();
    for (let i = 0; i < R.WALLETS_PER_IP_PER_DAY; i++)
      expect((await s.post(await makeWallet(), "/api/session", {})).status).toBe(200);
    expect((await s.post(await makeWallet(), "/api/session", {})).body.error).toBe("limit");
  });
  it("mints exactly up to the cap, halving on the way", async () => {
    const s = makeServer(),
      w = await makeWallet();
    const set = (circulating: number) => {
      const meta = JSON.parse(s.db.prepare("SELECT state FROM meta").get()!.state as string);
      s.db.prepare("UPDATE meta SET state = ?").run(
        JSON.stringify({ ...meta, circulating, halvings: R.halvings(circulating) }),
      );
    };
    set(R.CAP / 2);
    await s.post(w, "/api/session", {});
    expect((await view(s, w)).balance).toBe(R.DAILY_LOGIN / 2);
    s.world.now += 86_400_000;
    set(R.CAP - 3);
    await s.post(w, "/api/session", {});
    expect(s.ledger.stats().circulating).toBeLessThanOrEqual(R.CAP);
    set(R.CAP);
    s.world.now += 86_400_000;
    const before = (await view(s, w)).balance;
    await s.post(w, "/api/session", {});
    expect((await view(s, w)).balance).toBe(before);
  });
  it("writes about ten rows for a batch", async () => {
    const s = makeServer(),
      w = await funded(s);
    // Every changed row, plus one for each index entry it adds.
    const changes = () => Number(s.db.prepare("SELECT total_changes() AS n").get()!.n);
    const { session } = (await s.post(w, "/api/session", {})).body;
    const before = changes();
    await s.post(w, "/api/claim", {
      session, batch: "cccccccc", island: "PS8-0000ABCD", realm: "surface",
      sites: [castle(9)], monsters: 5,
    });
    const rows = changes() - before;
    expect(rows).toBe(4); // transaction, account, island and totals
    expect(rows + 2 /* tx indexes */ + 1 /* alarm */ + 2 /* block */).toBeLessThanOrEqual(10);
  });
});

describe("the Weekly Decree and Island of the Week", () => {
  it("pays a bonus and a seal once a week", async () => {
    const s = makeServer(),
      w = await makeWallet();
    // Find a week that asks for castles.
    while (R.decreeOf(R.weekOf(s.world.now)).metric !== "castles") s.world.now += 7 * 86_400_000;
    const r = await s.play(w, { sites: [1, 2, 3, 4, 5].map(castle) });
    expect(r.decree).toBe(R.DECREE_REWARD);
    expect(r.relics.map((x: { type: string }) => x.type)).toEqual(["decree-seal"]);
    expect((await s.play(w, { sites: [6, 7, 8, 9, 10].map(castle) })).decree).toBe(0);
    expect((await view(s, w)).decree).toEqual({ progress: 10, done: true });
  });
  it("scores only the shared island", async () => {
    const s = makeServer(),
      w = await makeWallet();
    await s.play(w, { sites: [castle(1)] });
    expect((await s.get("/api/weekly")).body.scores).toEqual([]);
    await s.play(w, { sites: [castle(1)], island: s.ledger.weekly().island });
    expect((await s.get("/api/weekly")).body.scores).toMatchObject([{ address: w.address, score: SPPC(15) }]);
  });
});

describe("sending", () => {
  it("moves coins without touching lifetime earnings", async () => {
    const s = makeServer(),
      a = await funded(s),
      b = await makeWallet();
    expect((await s.act(a, "/api/transfer", { to: b.address, amount: SPPC(12) })).status).toBe(200);
    expect(await view(s, a)).toMatchObject({ balance: SPPC(18), earned: SPPC(30), nonce: 1 });
    expect(await view(s, b)).toMatchObject({ balance: SPPC(12), earned: 0 });
    const boards = await s.get("/api/leaderboard?by=balance");
    expect(boards.body.map((r: { address: string }) => r.address)).toEqual([a.address, b.address]);
    expect((await s.get("/api/leaderboard?by=lifetime")).body).toHaveLength(1);
  });
  it("refuses overspending, replays, bad addresses and odd amounts", async () => {
    const s = makeServer(),
      a = await funded(s),
      b = await makeWallet();
    const error = async (body: object) => (await s.act(a, "/api/transfer", body)).body.error;
    expect(await error({ to: b.address, amount: SPPC(1000) })).toBe("balance");
    expect(await error({ to: a.address, amount: 1 })).toBe("address");
    expect(await error({ to: b.address.slice(0, -1), amount: 1 })).toBe("address");
    for (const amount of [0, -5, 1.5, "7", null, 1e300])
      expect(await error({ to: b.address, amount })).toBe("amount");
    const request = await s.signed(a, "/api/transfer", { to: b.address, amount: 100, nonce: 1 });
    expect((await s.send(request.clone())).status).toBe(200);
    expect(await (await s.send(request)).json()).toMatchObject({ error: "nonce" });
    expect((await view(s, b)).balance).toBe(100);
  });
});

describe("relics", () => {
  /** A wallet holding a Castle Banner. */
  async function withRelic(s: Server) {
    const w = await makeWallet();
    s.world.dice = 0.05;
    const r = await s.play(w, { sites: [castle(1)] });
    s.world.dice = 0.999;
    return { w, id: r.relics[0].relic as number };
  }
  it("gives at most two a day and respects the supply", async () => {
    const s = makeServer(),
      w = await makeWallet();
    s.world.dice = 0;
    const r = await s.play(w, { sites: [castle(1), castle(2), castle(3)], rage: true, eye: true });
    expect(r.relics).toHaveLength(R.RELICS_PER_DAY);
    const meta = JSON.parse(s.db.prepare("SELECT state FROM meta").get()!.state as string);
    meta.serials["god-crown"] = 100;
    meta.serials["golden-plunger"] = 50;
    s.db.prepare("UPDATE meta SET state = ?").run(JSON.stringify(meta));
    const v = await makeWallet();
    const types = (await s.play(v, { rage: true, sites: [castle(1)] })).relics.map((x: { type: string }) => x.type);
    expect(types).toEqual(["castle-banner"]);
  });
  it("sells for the listed price and burns five percent", async () => {
    const s = makeServer(),
      { w: seller, id } = await withRelic(s),
      buyer = await funded(s);
    const before = { seller: (await view(s, seller)).balance, supply: s.ledger.stats().circulating };
    expect((await s.act(buyer, "/api/relic/buy", { relic: id, price: SPPC(10) })).body.error).toBe("listing");
    expect((await s.act(buyer, "/api/relic/list", { relic: id, price: SPPC(10) })).body.error).toBe("owner");
    await s.act(seller, "/api/relic/list", { relic: id, price: SPPC(10) });
    expect((await s.get("/api/market")).body).toMatchObject([{ id, price: SPPC(10) }]);
    expect((await s.act(buyer, "/api/relic/buy", { relic: id, price: SPPC(9) })).body.error).toBe("listing");
    expect((await s.act(buyer, "/api/relic/buy", { relic: id, price: SPPC(10) })).status).toBe(200);
    expect((await view(s, seller)).balance).toBe(before.seller + 950);
    expect((await view(s, buyer)).balance).toBe(SPPC(20));
    expect(s.ledger.stats().circulating).toBe(before.supply - 50);
    expect((await s.get(`/api/relic/${id}`)).body).toMatchObject({ owner: buyer.address, price: null });
    expect((await s.act(seller, "/api/relic/gift", { relic: id, to: buyer.address })).body.error).toBe("owner");
  });
  it("changes nothing when the buyer can't pay", async () => {
    const s = makeServer(),
      { w: seller, id } = await withRelic(s),
      buyer = await funded(s);
    await s.act(seller, "/api/relic/list", { relic: id, price: SPPC(500) });
    expect((await s.act(buyer, "/api/relic/buy", { relic: id, price: SPPC(500) })).body.error).toBe("balance");
    expect(await view(s, buyer)).toMatchObject({ balance: SPPC(30), nonce: 0, relics: [] });
    await s.act(seller, "/api/relic/unlist", { relic: id });
    expect((await s.get("/api/market")).body).toEqual([]);
  });
  it("forges from the right relics only", async () => {
    const s = makeServer(),
      w = await makeWallet();
    s.world.dice = 0.07;
    for (let i = 0; i < 3; i++) {
      await s.play(w, { sites: [[i, "town"]] });
      s.world.now += 86_400_000;
    }
    const bells = (await view(s, w)).relics.map((r: { id: number }) => r.id);
    expect(bells).toHaveLength(3);
    const forge = (relics: unknown) => s.act(w, "/api/relic/forge", { type: "cathedral-bell", relics });
    expect((await forge(bells.slice(1))).body.error).toBe("forge");
    expect((await forge([bells[0], bells[0], bells[1]])).body.error).toBe("forge");
    expect((await s.act(w, "/api/relic/forge", { type: "royal-standard", relics: bells })).body.error).toBe("forge");
    expect((await forge(bells)).status).toBe(200);
    const after = await view(s, w);
    expect(after.relics).toMatchObject([{ type: "cathedral-bell", serial: 1 }]);
    expect(after.badges.map((b: { id: string }) => b.id)).toContain("blacksmith");
    expect((await forge(bells)).body.error).toBe("owner");
  });
});

describe("postcards", () => {
  it("mints, sends and tips", async () => {
    const s = makeServer(),
      a = await funded(s),
      b = await funded(s);
    const card = (await mint(s, a, 1, "Bye, castle <b>")).body;
    expect((await view(s, a)).balance).toBe(SPPC(25));
    expect(s.ledger.stats().burned).toBe(R.POSTCARD_FEE);
    expect(JSON.stringify(s.ledger.tx(String(card.id)))).not.toContain("Bye");
    const shown = (await s.get(`/api/postcard/${card.postcard}`)).body;
    expect(shown.caption).toBe("Bye, castle <b>");
    const image = await s.send(new Request(`https://x/cards/${shown.image}`));
    expect(image.headers.get("Content-Type")).toBe("image/jpeg");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(photo(1));
    expect((await s.act(b, "/api/postcard/tip", { postcard: card.postcard, amount: SPPC(2) })).status).toBe(200);
    expect((await s.act(a, "/api/postcard/tip", { postcard: card.postcard, amount: 1 })).body.error).toBe("address");
    await s.act(a, "/api/postcard/send", { postcard: card.postcard, to: b.address });
    expect((await view(s, b)).postcards).toMatchObject([{ author: a.address, tips: SPPC(2) }]);
    expect((await s.get("/api/postcards?sort=top")).body).toHaveLength(1);
    expect((await s.get("/api/postcards?sort=week")).body).toHaveLength(0);
  });
  it("refuses files that aren't photos, copies and a fourth a day", async () => {
    const s = makeServer(),
      w = await funded(s);
    const send = (data: Uint8Array, image = hex(sha256(data))) =>
      s.act(w, "/api/postcard", { image, caption: hashHex(""), island: "PS8-0000ABCD" }, { image: toBase64(data), caption: "" });
    expect((await send(new TextEncoder().encode("<svg onload=alert(1)>"))).body.error).toBe("image");
    const big = new Uint8Array(R.MAX_IMAGE_BYTES + 1);
    big.set([0xff, 0xd8, 0xff]);
    expect((await send(big)).body.error).toBe("image");
    expect((await send(photo(1), "0".repeat(64))).body.error).toBe("image");
    expect((await mint(s, w, 1, "x".repeat(81))).body.error).toBe("caption");
    expect((await mint(s, w, 1)).status).toBe(200);
    expect((await mint(s, w, 1)).body.error).toBe("postcard");
    await mint(s, w, 2);
    await mint(s, w, 3);
    expect((await mint(s, w, 4)).body.error).toBe("limit");
    expect((await view(s, w)).balance).toBe(SPPC(15));
  });
  it("hides after three reports until the owner decides", async () => {
    const s = makeServer(),
      a = await funded(s),
      id = (await mint(s, a, 1)).body.postcard,
      image = (await s.get(`/api/postcard/${id}`)).body.image;
    const reporters = [await funded(s), await funded(s), await funded(s)];
    const report = (w: TestWallet) => s.post(w, "/api/postcard/report", { postcard: id });
    for (let i = 0; i < 3; i++) await report(reporters[0]);
    expect((await s.get(`/api/postcard/${id}`)).status).toBe(200);
    expect((await report(await makeWallet())).body.error).toBe("unknown");
    await report(reporters[1]);
    await report(reporters[2]);
    expect((await s.get(`/api/postcard/${id}`)).status).toBe(404);
    expect((await s.send(new Request(`https://x/cards/${image}`))).status).toBe(404);
    expect((await s.get("/api/admin/reported")).status).toBe(403);
    const admin = { Authorization: "Bearer hunter2" };
    expect((await s.get("/api/admin/reported", admin)).body).toMatchObject([{ id, reports: 3 }]);
    expect((await s.send(new Request(`https://x/cards/${image}`, { headers: admin }))).status).toBe(200);
    const moderate = (action: string, headers = admin) =>
      s.send(new Request("https://x/api/admin/moderate", { method: "POST", headers, body: JSON.stringify({ postcard: id, action }) }));
    expect((await moderate("remove", { Authorization: "Bearer no" })).status).toBe(403);
    await moderate("clear");
    expect((await s.get(`/api/postcard/${id}`)).status).toBe(200);
    await moderate("remove");
    expect((await s.get(`/api/postcard/${id}`)).status).toBe(404);
    expect(s.db.prepare("SELECT count(*) AS n FROM images").get()!.n).toBe(0);
    expect((await mint(s, a, 1)).body.error).toBe("postcard");
  });
});

describe("the chain", () => {
  async function busy() {
    const s = makeServer(),
      a = await makeWallet(),
      b = await funded(s);
    s.world.dice = 0.05;
    const relic = (await s.play(a, { sites: [castle(1)] })).relics[0].relic;
    s.world.dice = 0.999;
    s.ledger.seal();
    await s.act(a, "/api/transfer", { to: b.address, amount: SPPC(3) });
    await s.act(a, "/api/relic/list", { relic, price: SPPC(4) });
    await s.act(b, "/api/relic/buy", { relic, price: SPPC(4) });
    s.world.now += 60_000;
    s.ledger.seal();
    const card = (await mint(s, a, 9)).body.postcard;
    await s.act(b, "/api/postcard/tip", { postcard: card, amount: 50 });
    await s.act(a, "/api/postcard/send", { postcard: card, to: b.address });
    await s.act(b, "/api/relic/gift", { relic, to: a.address });
    s.ledger.seal();
    return { s, a, b };
  }
  it("verifies, and replays to the server's own balances", async () => {
    const { s, a, b } = await busy();
    expect(s.ledger.seal()).toBeUndefined();
    const result = await verifyChain(parts(s));
    expect(result).toMatchObject({ ok: true, blocks: 3 });
    for (const w of [a, b])
      expect(result.state.balances.get(w.address)).toBe((await view(s, w)).balance);
    expect(result.state.circulating).toBe(s.ledger.stats().circulating);
  });
  it("notices any change to history", async () => {
    const { s, b } = await busy();
    const broken = async (change: (p: ChainPart) => void) => {
      const copy = parts(s);
      change(copy[0]);
      return (await verifyChain(copy)).error;
    };
    const transfer = (p: ChainPart) => p.txs.find((t) => t.kind === "transfer")!;
    expect(await broken((p) => (transfer(p).amount = 1))).toMatch(/was altered/);
    expect(await broken((p) => (p.blocks[0].time++))).toMatch(/was altered/);
    expect(await broken((p) => p.blocks.splice(1, 1))).toMatch(/does not follow/);
    expect(await broken((p) => p.txs.splice(2, 1))).toMatch(/missing/);
    // Even a server that recomputes every hash can't forge a player's transfer.
    const { txHash, blockHash, merkleRoot } = await import("../src/coin/core/chain");
    const rebuilt = await broken((p) => {
      const t = transfer(p);
      t.to = b.address;
      t.amount = 2999;
      t.hash = txHash(t);
      let prev = "";
      for (const block of p.blocks) {
        if (prev) block.prev = prev;
        block.root = merkleRoot(p.txs.filter((x) => x.id >= block.first && x.id < block.first + block.count).map((x) => x.hash));
        prev = block.hash = blockHash(block);
      }
    });
    expect(rebuilt).toMatch(/not signed by its sender/);
  });
});
