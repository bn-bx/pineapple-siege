import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  addressOf,
  canonical,
  fromBase64,
  hashHex,
  keyOf,
  toBase64,
} from "../src/coin/core/encoding";
import { ADJECTIVES, NOUNS, nameOf } from "../src/coin/core/names";
import { merkleRoot } from "../src/coin/core/chain";
import { RELICS, rollDrops } from "../src/coin/core/relics";
import * as R from "../src/coin/core/rules";
import { generationRequest, parsePlayableIslandCode } from "../src/world/generator.mjs";

const address = (fill: number) => addressOf(new Uint8Array(32).fill(fill));

describe("coin encoding", () => {
  it("hashes exactly like SHA-256 at every padding boundary", () => {
    for (const n of [0, 1, 3, 55, 56, 57, 63, 64, 65, 119, 120, 128, 1000]) {
      const data = new Uint8Array(n).map((_, i) => (i * 7 + n) & 255);
      expect(hashHex(data)).toBe(createHash("sha256").update(data).digest("hex"));
    }
  });
  it("gives equal values equal text", () => {
    expect(canonical({ b: 1, a: [{ d: null, c: "é" }] })).toBe(
      canonical({ a: [{ c: "é", d: null }], b: 1 }),
    );
  });
  it("round-trips addresses and refuses typos", () => {
    const key = crypto.getRandomValues(new Uint8Array(32)),
      a = addressOf(key);
    expect(a).toMatch(/^sppc1[a-z2-7]{55}$/);
    expect(keyOf(a)).toEqual(key);
    const typo = a.slice(0, 20) + (a[20] === "a" ? "b" : "a") + a.slice(21);
    expect(keyOf(typo)).toBeUndefined();
    expect(keyOf("hello")).toBeUndefined();
    expect(fromBase64(toBase64(key))).toEqual(key);
  });
});

describe("usernames", () => {
  it("has frozen lists of 128 different words", () => {
    for (const list of [ADJECTIVES, NOUNS]) {
      expect(list.length).toBe(128);
      expect(new Set(list).size).toBe(128);
    }
    // Changing a list renames every player. Add a new name version instead.
    expect(hashHex([...ADJECTIVES, ...NOUNS].join(" "))).toMatchInlineSnapshot(`"3f9538778ba6481e4df728583ff98aad85417f3091105e18c8975c09398b03f7"`);
  });
  it("always gives a key the same name", () => {
    expect([1, 2, 3].map((n) => nameOf(address(n)))).toMatchInlineSnapshot(`
      [
        "Sleepy Cannon 3407",
        "Blessed Gingerbread 7853",
        "Leafy Stocking 9626",
      ]
    `);
  });
});

describe("rules", () => {
  it("halves rewards as the pool empties", () => {
    expect(R.halvings(0)).toBe(0);
    expect(R.halvings(R.CAP / 2 - 1)).toBe(0);
    expect(R.halvings(R.CAP / 2)).toBe(1);
    expect(R.halvings(R.CAP * 0.75)).toBe(2);
    expect(R.halvingAt(1)).toBe(10_500_000 * R.PIPS);
    expect(R.halvingAt(2)).toBe(15_750_000 * R.PIPS);
    expect(R.halvings(R.CAP)).toBe(40);
  });
  it("pays half for kills after the fiftieth", () => {
    expect(R.killReward(50, 0, 0)).toBe(1000);
    expect(R.killReward(60, 0, 0)).toBe(1100);
    expect(R.killReward(0, 10, 50)).toBe(50);
    expect(R.killReward(45, 10, 0)).toBe(900 + 50 + 25);
  });
  it("starts weeks on Monday", () => {
    const monday = Date.UTC(2026, 11, 21);
    expect(R.weekOf(monday)).toBe(R.weekOf(monday - 1) + 1);
    expect(R.weekStart(R.weekOf(monday))).toBe(monday);
  });
  it("names a playable island every week", () => {
    for (let week = 2900; week < 3100; week++) {
      const code = R.islandOfWeek(week);
      expect(code).toMatch(R.ISLAND);
      expect(generationRequest(parsePlayableIslandCode(code)).seed).toBeGreaterThanOrEqual(0);
    }
  });
  it("reads and writes amounts", () => {
    expect(R.formatCoins(1234550)).toBe("12,345.50");
    expect(R.formatCoins(500)).toBe("5");
    expect(R.parseCoins("1,000.5")).toBe(100050);
    for (const bad of ["0", "-1", "1.234", "", "abc", "1e5"])
      expect(R.parseCoins(bad)).toBeUndefined();
  });
  it("uses the block's transactions for its root", () => {
    expect(merkleRoot(["a", "b", "c"])).not.toBe(merkleRoot(["a", "c", "b"]));
    expect(merkleRoot(["a"])).toBe("a");
  });
});

describe("relics", () => {
  it("drops at about the published rates", () => {
    let seed = 7;
    const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    const found: Record<string, number> = {};
    const n = 40000;
    for (let i = 0; i < n; i++)
      for (const id of rollDrops(
        { castles: 1, towns: 1, eye: true, rage: true, monsters: 10, christmas: true },
        random,
      ))
        found[id] = (found[id] ?? 0) + 1;
    for (const [id, rate] of [
      ["eye-shard", 0.25],
      ["god-crown", 0.05],
      ["castle-banner", 0.1],
      ["town-bell", 0.08],
      ["santa-hat", 0.02],
      ["monster-tooth", 0.01],
    ] as const)
      expect(Math.abs(found[id] / n - rate)).toBeLessThan(rate * 0.2);
  });
  it("only forges from relics that exist", () => {
    for (const r of RELICS)
      if (r.forge) expect(RELICS.some((x) => x.id === r.forge!.from)).toBe(true);
  });
});
