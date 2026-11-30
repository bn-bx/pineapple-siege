import { expect, it } from "vitest";
import { Market, normalizeMarket, type MarketBank } from "../src/economy/market";
import { generateContract } from "../src/economy/contracts";
import { seeded } from "../src/economy/collectibles";
import {
  CAUSES,
  CAUSE_IDS,
  CRASH_COOLDOWN,
  SHOCK,
  STOCKS,
  TICKERS,
  type Ticker,
} from "../src/economy/stocks";
import type { WorldData } from "../src/types";

function setup(cash = 100_000, random: () => number = seeded(7)) {
  const log = {
    cash,
    notices: [] as string[],
    earned: [] as string[],
    awards: 0,
    profits: [] as number[],
    pushed: [] as [Ticker, number][],
  };
  const bank: MarketBank = {
    balance: () => log.cash,
    move: (n) => void (log.cash += n),
    award: (n) => void ((log.cash += n), (log.awards += n)),
    notice: (text) => void log.notices.push(text),
    earned: (id) => void log.earned.push(id),
    closed: (n) => void log.profits.push(n),
    pushed: (t, n) => void log.pushed.push([t, n]),
  };
  const market = new Market(normalizeMarket(undefined), bank, random);
  return { market, log, state: market.state };
}
/** No noise, news, booms or swans. */
const still = () => 0.25;
const quiet = (cash?: number) => {
  const s = setup(cash, still);
  // cos(π/2) makes gauss() zero; news and fund trades are also off.
  const step = (n = 1, flying = false) => {
    for (let i = 0; i < n; i++) {
      s.market.step(flying);
      for (const t of TICKERS) s.state.stocks[t].drift = 0;
    }
  };
  return { ...s, step };
};

it("is deterministic and bounded over a long run", () => {
  const a = setup(),
    b = setup();
  for (let i = 0; i < 100_000; i++) {
    a.market.step(false);
    b.market.step(false);
    for (const t of TICKERS) {
      const p = a.market.price(t);
      if (a.state.stocks[t].delisted) expect(p).toBe(0);
      else {
        if (!(p >= STOCKS[t].base * 0.0199 && p <= STOCKS[t].base * 8.001))
          throw new Error(`${t} ${p}`);
      }
    }
  }
  expect(a.state).toEqual(b.state);
});

it("fades shocks, tires of repeats and respects the cap", () => {
  const { market, state, step } = quiet();
  const first = market.shock("CSTL", SHOCK.grandCastle);
  const second = market.shock("CSTL", SHOCK.grandCastle);
  expect(Math.abs(second)).toBeLessThan(Math.abs(first) * 0.6);
  for (let i = 0; i < 200; i++) market.shock("CSTL", -0.3);
  expect(state.stocks.CSTL.impact).toBeGreaterThanOrEqual(-0.6);
  const deep = state.stocks.CSTL.impact;
  step(120);
  expect(state.stocks.CSTL.impact).toBeCloseTo(deep / 2, 2);
});

it("buys and sells with a fee each way", () => {
  const { market, log } = quiet();
  expect(market.trade("CSTL", "buy", 10)).toBeUndefined();
  expect(log.cash).toBe(100_000 - 1224);
  expect(market.trade("CSTL", "short", 1)).toBeTypeOf("string");
  expect(market.trade("CSTL", "sell", 11)).toBeTypeOf("string");
  market.trade("CSTL", "sell", 4);
  expect(market.state.positions.CSTL).toMatchObject({ shares: 6 });
  market.trade("CSTL", "sell", 6);
  expect(market.state.positions.CSTL).toBeUndefined();
  expect(log.cash).toBeGreaterThanOrEqual(100_000 - 50);
  expect(log.cash).toBeLessThan(100_000 - 40);
});

it("pays a short when the price falls", () => {
  const { market, log } = quiet();
  market.trade("CSTL", "short", 80);
  market.shock("CSTL", SHOCK.grandCastle);
  market.trade("CSTL", "cover", 80);
  const profit = log.cash - 100_000;
  expect(profit).toBeGreaterThan(1500);
  expect(profit).toBeLessThan(2200);
  expect(log.profits[0]).toBeCloseTo(profit, 0);
});

it("never loses more than a short put in, and squeezes it out", () => {
  const { market, log, state, step } = quiet();
  market.trade("CRTE", "short", 100);
  const paid = 100_000 - log.cash;
  state.stocks.CRTE.drift = 1;
  state.stocks.CRTE.impact = 0.6;
  market.step(false);
  expect(state.positions.CRTE).toBeUndefined();
  expect(log.cash).toBeGreaterThanOrEqual(100_000 - paid);
  step();
});

it("rejects bad trades without changing anything", () => {
  const { market, log, state } = quiet(500);
  for (const n of [0, -1, 1.5, NaN, Infinity])
    expect(market.trade("CSTL", "buy", n)).toBeTypeOf("string");
  expect(market.trade("CSTL", "buy", 10)).toBeTypeOf("string");
  expect(market.trade("NOPE" as Ticker, "buy", 1)).toBeTypeOf("string");
  expect(market.trade("CSTL", "sell", 1)).toBeTypeOf("string");
  expect(log.cash).toBe(500);
  expect(state.positions).toEqual({});
});

it("limits trades only by cash, in any phase, and keeps huge positions", () => {
  for (const phase of ["normal", "panic", "recession", "depression", "recovery"] as const) {
    const { market, state, log } = quiet(1e9);
    state.cycle.phase = phase;
    expect(market.trade("CSTL", "buy", 4_000_000)).toBeUndefined();
    expect(market.trade("HOME", "buy", 4_000_000)).toBeUndefined();
    expect(log.cash).toBeLessThan(2e8);
    expect(market.trade("DOLE", "buy", 4_000_000)).toContain("Need");
    expect(normalizeMarket(JSON.parse(JSON.stringify(state))).positions).toEqual(
      state.positions,
    );
  }
});

it("adds the same regulator heat to the same return at any size", () => {
  const heat = [80, 80_000].map((shares) => {
    const { market, state } = quiet(1e9);
    market.trade("CSTL", "short", shares);
    market.shock("CSTL", SHOCK.grandCastle);
    market.closeAll();
    return state.heat.level;
  });
  expect(heat[1]).toBeCloseTo(heat[0], 0);
  expect(heat[1]).toBeLessThan(100);
});

it("loses money on average when traded at random", () => {
  let total = 0;
  const random = seeded(99);
  for (let run = 0; run < 60; run++) {
    const { market, log } = setup(100_000, seeded(run + 1));
    for (let i = 0; i < 20; i++) {
      const t = TICKERS[Math.floor(random() * 8)];
      market.trade(t, random() < 0.5 ? "buy" : "short", Math.floor(4000 / Math.max(1, market.price(t))));
      for (let k = 0; k < 20; k++) market.step(false);
      market.closeAll();
    }
    total += log.cash - 100_000;
  }
  expect(total / 60).toBeLessThan(0);
});

it("bounds a destroy-and-trade loop", () => {
  const { market, log, step } = quiet();
  // A grand castle every two minutes, which is far more than an island has.
  for (let i = 0; i < 15; i++) {
    market.trade("CSTL", "short", Math.floor(9800 / market.price("CSTL")));
    market.shock("CSTL", SHOCK.grandCastle);
    market.closeAll();
    market.trade("CSTL", "buy", Math.floor(9800 / market.price("CSTL")));
    step(120);
    market.closeAll();
  }
  expect((log.cash - 100_000) / 30).toBeLessThan(600);
});

it("fines a player who profits from a crash they caused", () => {
  const { market, log, step } = quiet();
  for (const t of ["HOME", "MIXR", "CSTL"] as const)
    market.trade(t, "short", Math.floor(9800 / market.price(t)));
  market.stress(70, "nuclear");
  step(40);
  market.closeAll();
  expect(log.notices.some((n) => n.includes("Regulator fines"))).toBe(true);
  expect(log.cash).toBeGreaterThan(100_000 * 0.75);
  expect(market.state.heat.level).toBeLessThan(100);
});

it("names each crash for what caused it", () => {
  for (const cause of CAUSE_IDS) {
    if (cause === "swan") continue;
    const { market, state, log } = quiet();
    market.stress(70, cause);
    market.step(false);
    expect(state.cycle).toMatchObject({ phase: "panic", cause, halt: 10 });
    expect(log.notices.at(-1)).toContain(CAUSES[cause].name);
    expect(state.records.crashes).toBe(CAUSES[cause].player ? 1 : 0);
  }
});

it("runs panic, recession, depression and recovery in order", () => {
  const { market, state, log, step } = quiet();
  market.trade("HOME", "buy", 50);
  market.stress(70, "nuclear");
  step();
  expect(market.trade("CSTL", "buy", 1)).toContain("halted");
  step(11);
  expect(state.cycle.halt).toBe(0);
  step(20);
  expect(state.cycle.phase).toBe("recession");
  expect(market.trade("CSTL", "short", 1)).toContain("banned");
  expect(market.earnings()).toBe(0.85);
  market.stress(100, "nuclear");
  step();
  expect(state.cycle.phase).toBe("depression");
  expect(market.earnings()).toBe(0.7);
  expect(market.prices()).toBe(1.25);
  let guard = 0;
  while (state.cycle.phase === "depression" && guard++ < 900) step();
  expect(state.cycle.phase).toBe("recovery");
  expect(state.records.survived).toBe(1);
  expect(state.cycle.cooldown).toBe(CRASH_COOLDOWN);
  expect(TICKERS.filter((t) => state.stocks[t].generation === 1)).toHaveLength(1);
  expect(log.notices.some((n) => n.includes("bankrupt"))).toBe(true);
  const stress = state.cycle.stress;
  market.stress(20, "nuclear");
  expect(state.cycle.stress - stress).toBeCloseTo(5);
  step(301);
  expect(state.cycle.phase).toBe("normal");
  expect(market.earnings()).toBe(1);
});

it("wipes out longs and pays shorts in full when a company fails", () => {
  for (const side of ["buy", "short"] as const) {
    const { market, state, log } = quiet();
    state.stocks.GRUB.drift = -0.9;
    market.trade("GRUB", side, 100);
    const after = log.cash;
    state.cycle.phase = "depression";
    state.cycle.depth = 2;
    state.cycle.left = 200;
    state.cycle.failing = true;
    market.step(false);
    expect(state.stocks.GRUB.delisted).toBe(true);
    expect(market.price("GRUB")).toBe(0);
    expect(state.positions.GRUB).toBeUndefined();
    if (side === "buy") expect(log.cash).toBe(after);
    else expect(log.cash).toBeGreaterThan(100_000 + 1500);
  }
});

it("bounds the profit from farming a full crash", () => {
  const { market, log, state, step } = quiet();
  for (const t of ["HOME", "MIXR", "CSTL"] as const)
    market.trade(t, "short", Math.floor(9800 / market.price(t)));
  market.stress(70, "nuclear");
  step(32);
  market.stress(100, "nuclear");
  step();
  for (let i = 0; i < 900 && state.cycle.phase === "depression"; i++) {
    step();
    if (state.cycle.left === 245) market.closeAll();
  }
  const shorts = log.cash - 100_000;
  expect(shorts).toBeGreaterThan(5000);
  expect(shorts).toBeLessThan(25_000);
});

it("fills stops and targets once, but never in a halt", () => {
  const { market, state, log } = quiet();
  market.trade("CSTL", "buy", 10);
  expect(market.setOrders("CSTL", 130)).toBe(false);
  expect(market.setOrders("CSTL", 100, 150)).toBe(true);
  state.cycle.phase = "panic";
  state.cycle.left = 30;
  state.cycle.halt = 3;
  state.stocks.CSTL.drift = -0.5;
  market.step(false);
  expect(state.positions.CSTL).toBeDefined();
  market.step(false);
  market.step(false);
  expect(state.positions.CSTL).toBeUndefined();
  const fills = log.notices.filter((n) => n.includes("stop filled"));
  expect(fills).toHaveLength(1);
  market.step(false);
  expect(log.notices.filter((n) => n.includes("filled"))).toHaveLength(1);
  market.setAlert("HOME", 81);
  state.stocks.HOME.drift = 0.3;
  market.step(false);
  expect(log.notices.some((n) => n.startsWith("HOME reached"))).toBe(true);
  expect(state.stocks.HOME.alert).toBeUndefined();
});

it("pays dividends only in flight and grants perks to large holders", () => {
  const { market, state, log, step } = quiet();
  market.trade("BOOM", "buy", 40);
  const cash = log.cash;
  step(200, false);
  expect(log.cash).toBe(cash);
  expect(market.perk("BOOM")).toBe(true);
  step(60, true);
  expect(log.cash).toBeGreaterThan(cash);
  expect(state.records.dividends).toBe(log.cash - cash);
  market.closeAll();
  expect(market.perk("BOOM")).toBe(false);
  market.trade("BOOM", "buy", 5);
  step(120);
  expect(market.perk("BOOM")).toBe(false);
});

it("sells one tip at a time and resolves it", () => {
  const { market, state, log, step } = quiet();
  expect(market.buyTip()).toBeUndefined();
  expect(log.cash).toBe(99_600);
  expect(market.buyTip()).toBeTypeOf("string");
  step(121);
  expect(state.tip).toBeUndefined();
});

it("bankrupts the rival fund and pays the bounty once", () => {
  const { market, state, log } = quiet();
  state.fund.cash = 10_000;
  state.fund.playerLoss = 50_000;
  market.step(false);
  expect(log.awards).toBe(4000);
  expect(state.fund.away).toBeGreaterThan(0);
  state.fund.away = 0;
  state.fund.cash = 100;
  market.step(false);
  expect(log.awards).toBe(4000);
});

it("restores valid state and repairs corrupt state", () => {
  const { market, state } = setup();
  market.trade("CSTL", "buy", 5);
  market.trade("HOME", "short", 5);
  market.buyTip();
  market.stress(70, "housing");
  for (let i = 0; i < 50; i++) market.step(true);
  expect(normalizeMarket(JSON.parse(JSON.stringify(state)))).toEqual(
    JSON.parse(JSON.stringify(state)),
  );
  const fresh = normalizeMarket(undefined);
  for (const bad of [null, 5, "x", [], { stocks: 4, cycle: [], positions: { CSTL: { shares: NaN } }, fund: { positions: [{ ticker: "?" }] } }])
    expect(normalizeMarket(bad)).toEqual(fresh);
});

it("offers at most one market contract, only when possible", () => {
  const context = {
    world: { sites: [] } as unknown as WorldData,
    standingSites: [],
    goldRemaining: 0,
    active: [] as ("push" | "tradeProfit")[],
    market: { pushable: [{ ticker: "MNST" as const, up: false, percent: 6 }], open: true },
  };
  const kinds = new Set<string>();
  for (let i = 0; i < 200; i++) kinds.add(generateContract(context, 1, i).kind);
  expect(kinds.has("push")).toBe(true);
  expect(kinds.has("tradeProfit")).toBe(true);
  for (let i = 0; i < 200; i++) {
    const c = generateContract({ ...context, active: ["push"] }, 1, i);
    expect(["push", "tradeProfit"]).not.toContain(c.kind);
  }
});
