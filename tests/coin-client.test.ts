import { describe, expect, it } from "vitest";
import { Rewards, CLAIM_INTERVAL_MS } from "../src/coin/rewards";
import { CoinError, type ClaimResult } from "../src/coin/api";
import { RELICS } from "../src/coin/core/relics";
import { hasIcon } from "../src/coin/relic-icons";
import { stillOwned } from "../src/coin/worn";
import { Achievements } from "../src/sim/achievements";
import type { AchievementMessage, Entity, WorldData } from "../src/types";

function setup(saved?: string) {
  const s = {
    now: 1_000_000,
    saved: saved ?? null as string | null,
    down: false,
    full: false,
    refused: "",
    expired: false,
    calls: [] as { path: string; body: any }[],
    paid: 0,
    online: undefined as boolean | undefined,
  };
  const rewards = new Rewards({
    now: () => s.now,
    storage: { getItem: () => s.saved, setItem: (_, v) => void (s.saved = v) },
    post: async <T>(path: string, body: any) => {
      if (s.down) throw new CoinError("offline", "off");
      s.calls.push({ path, body });
      if (path === "/api/session") {
        if (s.full) throw new CoinError("limit", "Too many");
        s.expired = false;
        return { session: `s${s.calls.length}`, login: 0, balance: 0 } as T;
      }
      if (s.expired) throw new CoinError("session", "ended");
      return { paid: 1, balance: 1, relics: [], decree: 0 } as unknown as T;
    },
    opened() {},
    paid: (_: ClaimResult) => void s.paid++,
    online: (v) => void (s.online = v),
    refused: (reason) => void (s.refused = reason),
  });
  const claims = () => s.calls.filter((c) => c.path === "/api/claim").map((c) => c.body);
  return { s, rewards, claims };
}
const site = (n: number) => ({ type: "achievement", kind: "site", site: n, siteKind: "castle" }) as const;
const monster = { type: "achievement", kind: "monster" } as const;

describe("reward queue", () => {
  it("batches play and sends it about every three minutes", async () => {
    const { s, rewards, claims } = setup();
    await rewards.start();
    rewards.record(site(4), "PS8-00000001", "surface", false);
    for (let i = 0; i < 30; i++) rewards.record(monster, "PS8-00000001", "surface", false);
    rewards.tick();
    expect(claims()).toHaveLength(0);
    s.now += CLAIM_INTERVAL_MS;
    rewards.tick();
    await rewards.flush();
    expect(claims()).toMatchObject([{ session: "s1", sites: [[4, "castle"]], monsters: 30 }]);
    expect(rewards.waiting).toBe(false);
  });
  it("keeps the two realms apart", async () => {
    const { rewards, claims } = setup();
    rewards.record(site(1), "PS8-00000001", "surface", false);
    rewards.record(site(1), "PS8-00000001", "hell", false);
    await rewards.flush();
    await rewards.flush();
    expect(claims().map((c) => c.realm)).toEqual(["surface", "hell"]);
  });
  it("survives an outage and a reload with the same batch id", async () => {
    const a = setup();
    a.s.down = true;
    a.rewards.record(site(1), "PS8-00000001", "surface", false);
    await a.rewards.flush();
    expect(a.s.online).toBe(false);
    a.rewards.record(site(2), "PS8-00000001", "surface", false);
    await a.rewards.flush();
    const waiting = JSON.parse(a.s.saved!);
    expect(waiting).toHaveLength(2);
    const b = setup(a.s.saved!);
    await b.rewards.start();
    expect(b.claims().map((c) => c.batch)).toEqual(waiting.map((w: { batch: string }) => w.batch));
    expect(JSON.parse(b.s.saved!)).toEqual([]);
    expect(b.s.online).toBe(true);
  });
  it("keeps rewards and says why when a new wallet is refused", async () => {
    const { s, rewards, claims } = setup();
    s.full = true;
    rewards.record(site(1), "PS8-00000001", "surface", false);
    await rewards.flush();
    expect(s.refused).toBe("Too many");
    s.full = false;
    await rewards.flush();
    expect(claims()).toHaveLength(1);
  });
  it("opens a new session once if another tab ended it", async () => {
    const { s, rewards, claims } = setup();
    await rewards.start();
    s.expired = true;
    rewards.record(site(1), "PS8-00000001", "surface", false);
    await rewards.flush();
    expect(claims()).toHaveLength(2);
    expect(claims()[0].batch).toBe(claims()[1].batch);
    expect(s.paid).toBe(1);
  });
});

describe("relic looks", () => {
  it("draws every relic, and takes off what was sold", () => {
    for (const r of RELICS) expect(hasIcon(r.id), r.id).toBe(true);
    expect(stillOwned({ jet: "castle-banner", god: "god-crown" }, new Set(["god-crown"]))).toEqual({ god: "god-crown" });
  });
});

describe("achievements", () => {
  const block = (id: number, assembly: string) => ({ id, kind: "block", assembly }) as Entity;
  const entities = [
    ...Array.from({ length: 10 }, (_, i) => block(i, "keep")),
    ...Array.from({ length: 5 }, (_, i) => block(10 + i, "span")),
    block(20, "statue"),
  ];
  const world = {
    entities,
    sites: [
      { kind: "castle", assemblies: ["keep"] },
      { kind: "crossing", assemblies: ["span"] },
      { kind: "pineapple-god", assemblies: ["statue"] },
    ],
  } as unknown as WorldData;
  const watch = (removed: number[] = []) => {
    const seen: AchievementMessage[] = [];
    return { seen, a: new Achievements(world, new Set(removed), (m) => seen.push(m)) };
  };
  it("reports a site once, when 80% of it is gone", () => {
    const { seen, a } = watch();
    for (let i = 0; i < 7; i++) a.removed(entities[i]);
    expect(seen).toEqual([]);
    for (let i = 7; i < 10; i++) a.removed(entities[i]);
    expect(seen).toEqual([{ type: "achievement", kind: "site", site: 0, siteKind: "castle" }]);
    for (let i = 10; i < 15; i++) a.removed(entities[i]);
    expect(seen).toHaveLength(2);
    expect(seen[1]).toMatchObject({ siteKind: "bridge" });
  });
  it("says nothing about damage already in the save", () => {
    const { seen, a } = watch([0, 1, 2, 3, 4, 5, 6, 7]);
    a.removed(entities[8]);
    expect(seen).toEqual([]);
  });
  it("reports the God's eye once and never the statue as a site", () => {
    const { seen, a } = watch();
    a.removed(entities[15], "eye");
    a.removed(entities[15], "eye");
    expect(seen).toEqual([{ type: "achievement", kind: "eye" }]);
  });
});
