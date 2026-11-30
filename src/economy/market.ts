import {
  BOOM_PER_SECOND,
  CAUSES,
  CAUSE_IDS,
  CRASH_COOLDOWN,
  DIVIDEND,
  DIVIDEND_SECONDS,
  DRIFT_CAP,
  DRIFT_HALF_LIFE,
  FATIGUE_HALF_LIFE,
  FATIGUE_RATE,
  FUND_BOUNTY,
  FUND_CAPITAL,
  FUND_CONSOLATION,
  FUND_NAMES,
  FUND_RETURN_SECONDS,
  HALT_SECONDS,
  HEADLINES,
  HEAT_HALF_LIFE,
  HEAT_PER_BUCKS,
  IMPACT_CAP,
  IMPACT_HALF_LIFE,
  PANIC_SECONDS,
  PERK_SECONDS,
  PERK_STAKE,
  PHASES,
  PRICE_CEILING,
  PRICE_FLOOR,
  RECOVERY_SECONDS,
  STOCKS,
  STOCK_CAP,
  STRESS,
  SWAN_GRACE,
  SWAN_PER_SECOND,
  TICKERS,
  TIP_HEAT,
  TIP_PRICE,
  TIP_SECONDS,
  TIP_TRUE,
  TOTAL_CAP,
  TRADE_FEE,
  isTicker,
  type Cause,
  type Phase,
  type Ticker,
} from "./stocks";

export interface StockState {
  drift: number;
  impact: number;
  /** The player-caused part of `impact`. */
  player: number;
  fatigue: number;
  /** This stock's copy of the market factor, which it chases. */
  factor: number;
  delisted: boolean;
  /** Relaunched this cycle: ignores the market until it normalizes. */
  fresh: boolean;
  /** How many times the company has been relaunched. */
  generation: number;
  alert?: { price: number; above: boolean };
}
export interface Position {
  /** Negative when short. */
  shares: number;
  /** Everything paid in, fees and collateral included. */
  cost: number;
  entry: number;
  /** Collateral still held for a short. */
  collateral: number;
  /** Player-caused log price level when opened. */
  level: number;
  /** Opened while a tip on this stock was live. */
  tipped: boolean;
  /** Seconds the stake has been large enough for its perk. */
  held: number;
  stop?: number;
  take?: number;
}
export interface Cycle {
  phase: Phase;
  /** Seconds left in the phase; 0 when open-ended. */
  left: number;
  stress: number;
  cause?: Cause;
  /** Stress by source, which names the crash. */
  sources: Partial<Record<Cause, number>>;
  factor: number;
  target: number;
  cooldown: number;
  halt: number;
  /** Deepest phase this crash reached: 0 none, 1 recession, 2 depression. */
  depth: number;
  /** Seconds the market has existed. */
  age: number;
  /** A company still has to fail in this depression. */
  failing: boolean;
}
export interface Records {
  peak: number;
  best: number;
  realized: number;
  wins: number;
  crashes: number;
  survived: number;
  dividends: number;
}
export interface Fund {
  name: number;
  cash: number;
  positions: { ticker: Ticker; shares: number; entry: number }[];
  timer: number;
  /** Seconds until a bankrupt fund returns. */
  away: number;
  /** Seconds until its bounty can be paid again. */
  bounty: number;
  playerLoss: number;
}
export interface Tip {
  ticker: Ticker;
  up: boolean;
  due: number;
  size: number;
  /** What actually happens: 1 as tipped, 0 nothing, -1 the opposite. */
  outcome: number;
}
export interface MarketState {
  stocks: Record<Ticker, StockState>;
  positions: Partial<Record<Ticker, Position>>;
  cycle: Cycle;
  records: Records;
  fund: Fund;
  heat: { level: number; flagged: { age: number; amount: number }[] };
  tip?: Tip;
  dividend: number;
}

export interface NewsItem {
  id: number;
  text: string;
  ticker?: Ticker;
  /** Log price change, when the news moved a price. */
  change?: number;
  mine?: boolean;
}
export type NoticeKind =
  | "trade"
  | "reject"
  | "fill"
  | "alert"
  | "crash"
  | "delist"
  | "info";

/** What the market needs from the wallet. */
export interface MarketBank {
  balance(): number;
  /** Moves cash; `gain` is the realized profit it contains, if any. */
  move(amount: number, label: string, gain?: number): void;
  award(amount: number, label: string): void;
  notice(text: string, kind: NoticeKind): void;
  earned(id: string): void;
  /** A position closed with this realized profit or loss. */
  closed(profit: number): void;
  /** The player moved a stock by this much (log price). */
  pushed(ticker: Ticker, amount: number): void;
}

export interface MarketView {
  stocks: {
    id: Ticker;
    name: string;
    price: number;
    delisted: boolean;
    /** Direction the player just moved it, for a flash. */
    moved: number;
    alert?: number;
    perk: boolean;
    position?: {
      shares: number;
      cost: number;
      entry: number;
      value: number;
      profit: number;
      stop?: number;
      take?: number;
    };
  }[];
  index: number;
  phase: Phase;
  left: number;
  stress: number;
  crash?: string;
  halt: number;
  shortBan: boolean;
  stockCap: number;
  totalCap: number;
  exposure: number;
  netWorth: number;
  unrealized: number;
  heat: number;
  tip?: { ticker: Ticker; up: boolean; due: number };
  fund: {
    name: string;
    worth: number;
    away: number;
    positions: { ticker: Ticker; short: boolean; value: number }[];
  };
  records: Records;
  news: NewsItem[];
}

const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const fade = (halfLife: number) => 2 ** (-1 / halfLife);
const num = (v: unknown, fallback: number, lo: number, hi: number) =>
  typeof v === "number" && Number.isFinite(v) ? clamp(v, lo, hi) : fallback;
const obj = (v: unknown): Record<string, unknown> =>
  v && typeof v === "object" ? (v as Record<string, unknown>) : {};

const freshStock = (): StockState => ({
  drift: 0,
  impact: 0,
  player: 0,
  fatigue: 0,
  factor: 0,
  delisted: false,
  fresh: false,
  generation: 0,
});
const freshFund = (name = 0): Fund => ({
  name,
  cash: FUND_CAPITAL,
  positions: [],
  timer: 60,
  away: 0,
  bounty: 0,
  playerLoss: 0,
});

/** Accepts anything from storage and returns a valid market. */
export function normalizeMarket(value: unknown): MarketState {
  const v = obj(value);
  const stocks = {} as Record<Ticker, StockState>;
  const positions: MarketState["positions"] = {};
  for (const t of TICKERS) {
    const s = obj(obj(v.stocks)[t]);
    const alert = obj(s.alert);
    stocks[t] = {
      drift: num(s.drift, 0, -DRIFT_CAP, DRIFT_CAP),
      impact: num(s.impact, 0, -IMPACT_CAP, IMPACT_CAP),
      player: num(s.player, 0, -IMPACT_CAP, IMPACT_CAP),
      fatigue: num(s.fatigue, 0, 0, 100),
      factor: num(s.factor, 0, -3, 2),
      delisted: s.delisted === true,
      fresh: s.fresh === true,
      generation: Math.floor(num(s.generation, 0, 0, 1e6)),
    };
    const price = num(alert.price, 0, 0, 1e6);
    if (price > 0) stocks[t].alert = { price, above: alert.above === true };
    const p = obj(obj(v.positions)[t]);
    const shares = Math.trunc(num(p.shares, 0, -1e7, 1e7));
    const entry = num(p.entry, 0, 0, 1e6);
    if (!shares || !entry) continue;
    const cost = num(p.cost, 0, 0, 1e7);
    positions[t] = {
      shares,
      entry,
      cost,
      collateral: shares < 0 ? num(p.collateral, 0, 0, cost) : 0,
      level: num(p.level, 0, -5, 5),
      tipped: p.tipped === true,
      held: num(p.held, 0, 0, 1e9),
    };
    const stop = num(p.stop, 0, 0, 1e6),
      take = num(p.take, 0, 0, 1e6);
    if (stop > 0) positions[t]!.stop = stop;
    if (take > 0) positions[t]!.take = take;
  }
  const c = obj(v.cycle),
    r = obj(v.records),
    f = obj(v.fund),
    h = obj(v.heat),
    tip = obj(v.tip);
  const phase = PHASES.includes(c.phase as Phase) ? (c.phase as Phase) : "normal";
  const sources: Cycle["sources"] = {};
  for (const id of CAUSE_IDS) {
    const n = num(obj(c.sources)[id], 0, 0, 1000);
    if (n) sources[id] = n;
  }
  const state: MarketState = {
    stocks,
    positions,
    cycle: {
      phase,
      left: num(c.left, 0, 0, 3600),
      stress: num(c.stress, 0, 0, 100),
      sources,
      factor: num(c.factor, 0, -3, 2),
      target: num(c.target, 0, -3, 2),
      cooldown: num(c.cooldown, 0, 0, CRASH_COOLDOWN),
      halt: num(c.halt, 0, 0, HALT_SECONDS),
      depth: Math.floor(num(c.depth, 0, 0, 2)),
      age: num(c.age, 0, 0, 1e12),
      failing: c.failing === true,
    },
    records: {
      peak: num(r.peak, 0, 0, 1e12),
      best: num(r.best, 0, 0, 1e12),
      realized: num(r.realized, 0, -1e12, 1e12),
      wins: Math.floor(num(r.wins, 0, 0, 1e9)),
      crashes: Math.floor(num(r.crashes, 0, 0, 1e9)),
      survived: Math.floor(num(r.survived, 0, 0, 1e9)),
      dividends: num(r.dividends, 0, 0, 1e12),
    },
    fund: {
      name: Math.floor(num(f.name, 0, 0, 1e6)),
      cash: num(f.cash, FUND_CAPITAL, -1e7, 1e7),
      positions: (Array.isArray(f.positions) ? f.positions : [])
        .map(obj)
        .filter((p) => isTicker(p.ticker))
        .slice(0, 3)
        .map((p) => ({
          ticker: p.ticker as Ticker,
          shares: num(p.shares, 0, -1e6, 1e6),
          entry: num(p.entry, 1, 0.01, 1e6),
        })),
      timer: num(f.timer, 60, 0, 600),
      away: num(f.away, 0, 0, FUND_RETURN_SECONDS),
      bounty: num(f.bounty, 0, 0, FUND_RETURN_SECONDS),
      playerLoss: num(f.playerLoss, 0, -1e7, 1e7),
    },
    heat: {
      level: num(h.level, 0, 0, 100),
      flagged: (Array.isArray(h.flagged) ? h.flagged : [])
        .map(obj)
        .slice(-50)
        .map((x) => ({
          age: num(x.age, 600, 0, 600),
          amount: num(x.amount, 0, 0, 1e6),
        })),
    },
    dividend: num(v.dividend, 0, 0, DIVIDEND_SECONDS),
  };
  if (CAUSE_IDS.includes(c.cause as Cause)) state.cycle.cause = c.cause as Cause;
  if (isTicker(tip.ticker))
    state.tip = {
      ticker: tip.ticker,
      up: tip.up === true,
      due: num(tip.due, 0, 0, TIP_SECONDS),
      size: num(tip.size, 0.12, 0, 0.18),
      outcome: Math.round(num(tip.outcome, 0, -1, 1)),
    };
  return state;
}

/** The simulated exchange. Steps once per second; owns no wallet itself. */
export class Market {
  private news: NewsItem[] = [];
  private newsId = 0;
  private moved: Partial<Record<Ticker, number>> = {};

  constructor(
    readonly state: MarketState,
    private bank: MarketBank,
    private random: () => number = Math.random,
  ) {}

  private gauss() {
    return (
      Math.sqrt(-2 * Math.log(1 - this.random())) *
      Math.cos(2 * Math.PI * this.random())
    );
  }
  private pick<T>(list: readonly T[]) {
    return list[Math.min(list.length - 1, Math.floor(this.random() * list.length))];
  }
  companyName(t: Ticker) {
    return "New ".repeat(Math.min(2, this.state.stocks[t].generation)) + STOCKS[t].name;
  }
  price(t: Ticker) {
    const s = this.state.stocks[t],
      stock = STOCKS[t];
    if (s.delisted) return 0;
    return (
      stock.base *
      clamp(
        Math.exp(s.drift + s.impact + stock.beta * s.factor),
        PRICE_FLOOR,
        PRICE_CEILING,
      )
    );
  }
  /** Average price relative to base. */
  level() {
    return (
      TICKERS.reduce((n, t) => n + this.price(t) / STOCKS[t].base, 0) /
      TICKERS.length
    );
  }
  /** A boom stays unannounced until prices have visibly risen. */
  visiblePhase(): Phase {
    const c = this.state.cycle;
    return c.phase === "boom" && this.level() < 1.25 ? "normal" : c.phase;
  }
  get crashed() {
    return ["panic", "recession", "depression"].includes(this.state.cycle.phase);
  }
  get shortBan() {
    return ["recession", "depression"].includes(this.state.cycle.phase);
  }
  /** Tighter limits in a downturn: there is little credit to be had. */
  private capScale() {
    const c = this.state.cycle;
    if (c.phase === "panic" || c.phase === "recession") return 0.5;
    if (c.phase === "depression") return 0.2;
    if (c.phase === "recovery") return c.depth === 2 ? 0.15 : 0.25;
    return 1;
  }
  private recovering() {
    const c = this.state.cycle;
    return c.phase === "recovery" ? clamp(c.left / RECOVERY_SECONDS, 0, 1) : 0;
  }
  /** Multiplier on everything the player earns. */
  earnings() {
    const c = this.state.cycle;
    if (c.phase === "recession") return 0.85;
    if (c.phase === "depression") return 0.7;
    if (c.phase === "recovery")
      return 1 - (c.depth === 2 ? 0.3 : 0.15) * this.recovering();
    return this.visiblePhase() === "boom" ? 1.1 : 1;
  }
  /** Multiplier on ammo, gadgets and services. */
  prices() {
    const c = this.state.cycle;
    if (c.phase === "recession") return 1.1;
    if (c.phase === "depression") return 1.25;
    if (c.phase === "recovery")
      return 1 + (c.depth === 2 ? 0.25 : 0.1) * this.recovering();
    return 1;
  }
  /** Ammo follows Kaboom's share price by up to 15% either way. */
  ammo() {
    const ratio = this.price("BOOM") / STOCKS.BOOM.base;
    return 1 + 0.15 * clamp((ratio - 1) / 0.5, -1, 1);
  }
  perk(t: Ticker) {
    const p = this.state.positions[t];
    return (
      !!p &&
      p.shares > 0 &&
      p.cost >= PERK_STAKE &&
      p.held >= PERK_SECONDS &&
      !this.state.stocks[t].delisted
    );
  }

  addNews(text: string, ticker?: Ticker, change?: number, mine?: boolean) {
    this.news.unshift({ id: ++this.newsId, text, ticker, change, mine });
    this.news.length = Math.min(this.news.length, 20);
  }

  /** Moves a stock; returns the log change that actually happened. */
  shock(t: Ticker, amount: number, player = true, text?: string) {
    const s = this.state.stocks[t];
    if (s.delisted || !amount) return 0;
    const headroom =
      Math.sign(amount) === Math.sign(s.impact)
        ? Math.max(0, 1 - Math.abs(s.impact) / IMPACT_CAP)
        : 1;
    let change = (amount * headroom) / (1 + s.fatigue);
    s.fatigue += Math.abs(amount) * FATIGUE_RATE;
    const before = s.impact;
    s.impact = clamp(s.impact + change, -IMPACT_CAP, IMPACT_CAP);
    change = s.impact - before;
    if (player) {
      s.player = clamp(s.player + change, -IMPACT_CAP, IMPACT_CAP);
      this.moved[t] = (this.moved[t] ?? 0) + change;
      this.bank.pushed(t, change);
      for (const p of this.state.fund.positions)
        if (p.ticker === t)
          this.state.fund.playerLoss -= p.shares * this.price(t) * change;
    }
    if (text) this.addNews(text, t, change, player);
    return change;
  }
  /** Company news: mostly lasting, so it cannot be farmed by fading it. */
  private jolt(t: Ticker, amount: number, text: string) {
    const s = this.state.stocks[t];
    if (s.delisted) return;
    s.drift = clamp(s.drift + amount * 0.6, -DRIFT_CAP, DRIFT_CAP);
    s.impact = clamp(s.impact + amount * 0.4, -IMPACT_CAP, IMPACT_CAP);
    this.addNews(text, t, amount);
  }

  stress(amount: number, cause?: Cause) {
    const c = this.state.cycle;
    if (amount > 0 && (c.cooldown > 0 || c.phase === "recovery")) amount *= 0.25;
    c.stress = clamp(c.stress + amount, 0, 100);
    if (amount > 0 && cause) c.sources[cause] = (c.sources[cause] ?? 0) + amount;
  }

  // --- Trading -------------------------------------------------------------

  /** What closing the whole position would return now. */
  value(t: Ticker, p = this.state.positions[t]) {
    if (!p) return 0;
    const n = Math.abs(p.shares),
      price = this.price(t),
      fee = n * price * TRADE_FEE;
    return Math.max(
      0,
      p.shares > 0 ? n * price - fee : p.collateral + (p.entry - price) * n - fee,
    );
  }
  exposure() {
    return Object.values(this.state.positions).reduce((n, p) => n + p.cost, 0);
  }
  netWorth() {
    return (
      this.bank.balance() +
      TICKERS.reduce((n, t) => n + this.value(t), 0)
    );
  }
  /** The player-caused part of a stock's log price. */
  private playerLevel(t: Ticker) {
    const s = this.state.stocks[t],
      c = this.state.cycle;
    const mine = c.cause && CAUSES[c.cause].player && c.phase !== "normal";
    return s.player + (mine ? STOCKS[t].beta * s.factor : 0);
  }

  /** Executes at the current price; returns why not, or undefined if done. */
  trade(
    t: Ticker,
    side: "buy" | "sell" | "short" | "cover",
    shares: number,
  ): string | undefined {
    const reason = this.tryTrade(t, side, shares);
    if (reason) this.bank.notice(reason, "reject");
    return reason;
  }
  private tryTrade(
    t: Ticker,
    side: "buy" | "sell" | "short" | "cover",
    shares: number,
  ): string | undefined {
    if (!isTicker(t) || !Number.isInteger(shares) || shares < 1)
      return "Choose at least one share.";
    const c = this.state.cycle,
      s = this.state.stocks[t],
      position = this.state.positions[t],
      price = this.price(t);
    if (s.delisted) return `${t} has been delisted.`;
    if (c.halt > 0) return `Trading is halted for ${Math.ceil(c.halt)} s.`;
    if (side === "sell" || side === "cover") {
      const held =
        side === "sell"
          ? Math.max(0, position?.shares ?? 0)
          : Math.max(0, -(position?.shares ?? 0));
      if (!held) return side === "sell" ? `You own no ${t}.` : `You are not short ${t}.`;
      if (shares > held) return `You only have ${held} shares.`;
      this.close(t, shares, `${side === "sell" ? "SOLD" : "COVERED"} ${shares} ${t}`);
      this.bank.notice(
        `${side === "sell" ? "Sold" : "Covered"} ${shares} ${t} at ₱${price.toFixed(2)}`,
        "trade",
      );
      return undefined;
    }
    if (side === "short" && this.shortBan) return "Short selling is banned.";
    if (position && position.shares > 0 !== (side === "buy"))
      return `Close your ${position.shares > 0 ? "shares" : "short"} in ${t} first.`;
    const cost = Math.ceil(shares * price * (1 + TRADE_FEE));
    const scale = this.capScale();
    if ((position?.cost ?? 0) + cost > STOCK_CAP * scale)
      return `Limit of ₱${(STOCK_CAP * scale).toLocaleString("en-US")} per stock.`;
    if (this.exposure() + cost > TOTAL_CAP * scale)
      return `Limit of ₱${(TOTAL_CAP * scale).toLocaleString("en-US")} in total.`;
    if (this.bank.balance() < cost)
      return `Need ₱${cost.toLocaleString("en-US")}.`;
    const n = side === "buy" ? shares : -shares,
      old = position ? Math.abs(position.shares) : 0,
      share = shares / (old + shares);
    const p: Position = (this.state.positions[t] = {
      ...position,
      shares: (position?.shares ?? 0) + n,
      cost: (position?.cost ?? 0) + cost,
      entry: (position?.entry ?? 0) * (1 - share) + price * share,
      collateral:
        side === "short" ? (position?.collateral ?? 0) + shares * price : 0,
      level: (position?.level ?? 0) * (1 - share) + this.playerLevel(t) * share,
      tipped: position?.tipped || this.state.tip?.ticker === t,
      held: position?.held ?? 0,
    });
    if (old) delete p.stop, delete p.take;
    this.bank.move(
      -cost,
      side === "buy" ? `${shares} ${t} SHARES` : `SHORT OF ${shares} ${t}`,
    );
    this.bank.notice(
      `${side === "buy" ? "Bought" : "Shorted"} ${shares} ${t} at ₱${price.toFixed(2)}`,
      "trade",
    );
    return undefined;
  }

  /** Closes `shares` of a position at the current price, less the fee. */
  private close(t: Ticker, shares: number, label: string) {
    const p = this.state.positions[t]!;
    const part = Math.min(1, shares / Math.abs(p.shares));
    const paid = Math.floor(this.value(t) * part);
    const profit = paid - p.cost * part;
    // How much of the move was the player's own doing.
    const direction = Math.sign(p.shares);
    const move = direction * Math.log(Math.max(1e-6, this.price(t)) / p.entry);
    const mine = direction * (this.playerLevel(t) - p.level);
    const tipped = p.tipped;
    if (part >= 1) delete this.state.positions[t];
    else {
      p.shares -= direction * shares;
      p.cost *= 1 - part;
      p.collateral *= 1 - part;
    }
    this.bank.move(paid, label, Math.max(0, Math.floor(profit)));
    this.settle(profit);
    if (profit > 0) {
      this.state.heat.level += tipped ? TIP_HEAT : 0;
      const share = move > 0 ? clamp(mine / move, 0, 1) : 0;
      this.flag(profit * share);
    }
    return profit;
  }
  private settle(profit: number) {
    const r = this.state.records;
    r.realized += profit;
    if (profit > 0) {
      r.wins++;
      r.best = Math.max(r.best, profit);
    }
    if (r.realized >= 50_000) this.bank.earned("jet-bull");
    if (r.wins >= 25) this.bank.earned("trail-ticker");
    this.bank.closed(profit);
  }
  closeAll() {
    if (this.state.cycle.halt > 0) {
      this.bank.notice("Trading is halted.", "reject");
      return;
    }
    for (const t of TICKERS) {
      const p = this.state.positions[t];
      if (p && !this.state.stocks[t].delisted)
        this.close(t, Math.abs(p.shares), `CLOSED ${t}`);
    }
    this.bank.notice("All positions closed.", "trade");
  }
  setOrders(t: Ticker, stop?: number, take?: number) {
    const p = this.state.positions[t];
    if (!p) return false;
    const price = this.price(t),
      long = p.shares > 0;
    const ok = (v: number | undefined, below: boolean) =>
      v === undefined ||
      (Number.isFinite(v) && v > 0 && (below ? v < price : v > price));
    if (!ok(stop, long) || !ok(take, !long)) {
      this.bank.notice(
        long
          ? "Stop must be below the price and target above it."
          : "For a short, stop must be above the price and target below it.",
        "reject",
      );
      return false;
    }
    delete p.stop;
    delete p.take;
    if (stop !== undefined) p.stop = stop;
    if (take !== undefined) p.take = take;
    return true;
  }
  setAlert(t: Ticker, price?: number) {
    const s = this.state.stocks[t];
    if (price === undefined || !Number.isFinite(price) || price <= 0)
      delete s.alert;
    else s.alert = { price, above: price > this.price(t) };
  }
  private runOrders() {
    for (const t of TICKERS) {
      const p = this.state.positions[t],
        s = this.state.stocks[t],
        price = this.price(t);
      if (s.alert && (s.alert.above ? price >= s.alert.price : price <= s.alert.price)) {
        this.bank.notice(`${t} reached ₱${price.toFixed(2)}`, "alert");
        delete s.alert;
      }
      if (!p || s.delisted) continue;
      const n = Math.abs(p.shares);
      // A short that has used up its collateral is closed, halt or not.
      if (
        p.shares < 0 &&
        (price >= 2 * p.entry || p.collateral + (p.entry - price) * n <= 0)
      ) {
        this.close(t, n, `${t} SHORT SQUEEZED`);
        this.bank.notice(`Your ${t} short was squeezed out.`, "fill");
        continue;
      }
      if (this.state.cycle.halt > 0) continue;
      const long = p.shares > 0;
      const stopped = p.stop !== undefined && (long ? price <= p.stop : price >= p.stop);
      const taken = p.take !== undefined && (long ? price >= p.take : price <= p.take);
      if (!stopped && !taken) continue;
      const profit = this.close(t, n, `${t} ${stopped ? "STOP" : "TARGET"} FILLED`);
      const text = `${t} ${stopped ? "stop" : "target"} filled at ₱${price.toFixed(2)} (${profit >= 0 ? "+" : "−"}₱${Math.abs(Math.round(profit)).toLocaleString("en-US")})`;
      this.bank.notice(text, "fill");
      this.addNews(text, t);
    }
  }

  // --- Regulator -----------------------------------------------------------

  private flag(amount: number) {
    const h = this.state.heat;
    const before = h.level;
    if (amount >= 1) {
      h.flagged.push({ age: 0, amount });
      h.flagged.splice(0, Math.max(0, h.flagged.length - 50));
      h.level += amount / HEAT_PER_BUCKS;
    }
    for (const mark of [50, 80])
      if (before < mark && h.level >= mark && h.level < 100)
        this.bank.notice(
          mark === 50
            ? "The regulator is watching your trades."
            : "The regulator is at your door. Trade clean for a while.",
          "info",
        );
    if (h.level < 100) return;
    const fine = Math.floor(
      Math.min(
        h.flagged.reduce((n, f) => n + f.amount, 0) * 0.5,
        this.bank.balance() * 0.25,
      ),
    );
    h.level = 40;
    h.flagged = [];
    if (fine <= 0) return;
    this.bank.move(-fine, "REGULATOR FINE");
    const text = `Regulator fines you ₱${fine.toLocaleString("en-US")} for market manipulation`;
    this.addNews(text, undefined, undefined, true);
    this.bank.notice(text, "fill");
  }
  buyTip() {
    if (this.state.tip) return "You already have a tip.";
    if (this.state.cycle.halt > 0) return "Trading is halted.";
    if (this.bank.balance() < TIP_PRICE) return `Need ₱${TIP_PRICE}.`;
    const live = TICKERS.filter((t) => !this.state.stocks[t].delisted);
    const roll = this.random();
    this.state.tip = {
      ticker: this.pick(live),
      up: this.random() < 0.5,
      due: 45 + this.random() * (TIP_SECONDS - 45),
      size: 0.12 + this.random() * 0.06,
      outcome: roll < TIP_TRUE ? 1 : roll < TIP_TRUE + (1 - TIP_TRUE) / 2 ? 0 : -1,
    };
    this.bank.move(-TIP_PRICE, "INSIDER TIP");
    return undefined;
  }

  // --- Crash cycle ---------------------------------------------------------

  private enter(phase: Phase, left: number, target: number) {
    Object.assign(this.state.cycle, { phase, left, target });
  }
  panic(cause: Cause) {
    const c = this.state.cycle,
      event = CAUSES[cause];
    c.cause = cause;
    c.depth = 1;
    c.halt = HALT_SECONDS;
    this.enter(
      "panic",
      PANIC_SECONDS,
      Math.max(-1.2, c.factor + Math.log(0.6 + this.random() * 0.15)),
    );
    if (event.player && ++this.state.records.crashes >= 3)
      this.bank.earned("truck-bear");
    this.addNews(`${event.name}! ${event.headline}`, event.leader, undefined, event.player);
    this.bank.notice(`${event.name}! Trading halted for ${HALT_SECONDS} s.`, "crash");
  }
  private recover() {
    const c = this.state.cycle;
    if (c.phase === "depression") {
      this.state.records.survived++;
      if (Object.keys(this.state.positions).length)
        this.bank.earned("hud-wallstreet");
    }
    for (const t of TICKERS) {
      const s = this.state.stocks[t];
      if (!s.delisted) continue;
      const generation = s.generation + 1;
      this.state.stocks[t] = { ...freshStock(), fresh: true, generation };
      this.addNews(`${this.companyName(t)} relists at ₱${STOCKS[t].base}`, t);
    }
    c.failing = false;
    c.cooldown = CRASH_COOLDOWN;
    c.sources = {};
    c.stress = Math.min(c.stress, 30);
    this.enter("recovery", RECOVERY_SECONDS, 0);
    this.bank.notice("The recovery begins.", "info");
  }
  /** A paid rescue; only useful in a downturn. */
  bailout() {
    if (!this.crashed) return false;
    const c = this.state.cycle;
    this.stress(STRESS.bailout);
    this.addNews("Bailout approved. Executives thank you from their yachts.", undefined, undefined, true);
    if (c.phase === "depression") c.left *= 0.5;
    else this.recover();
    return true;
  }
  /** The weakest company fails: longs lose everything, shorts are paid in full. */
  private delist() {
    const ranked = TICKERS.filter((t) => !this.state.stocks[t].delisted).sort(
      (a, b) =>
        this.price(a) / STOCKS[a].base - this.price(b) / STOCKS[b].base,
    );
    const t = ranked[0];
    if (!t) return;
    const name = this.companyName(t);
    this.state.stocks[t].delisted = true;
    delete this.state.stocks[t].alert;
    const p = this.state.positions[t];
    if (p) {
      const paid =
        p.shares < 0 ? Math.floor(p.collateral + p.entry * -p.shares) : 0;
      const profit = paid - p.cost;
      delete this.state.positions[t];
      this.bank.move(paid, `${t} DELISTED`, Math.max(0, Math.floor(profit)));
      this.settle(profit);
    }
    this.addNews(`${name} files for bankruptcy`, t);
    this.bank.notice(`${name} (${t}) has gone bankrupt.`, "delist");
  }
  private stepCycle() {
    const c = this.state.cycle;
    c.age++;
    c.halt = Math.max(0, c.halt - 1);
    c.cooldown = Math.max(0, c.cooldown - 1);
    c.stress *= fade(STRESS.halfLife);
    for (const id of CAUSE_IDS)
      if (c.sources[id]) c.sources[id]! *= fade(STRESS.halfLife);
    if (this.level() > STRESS.bubbleLevel)
      this.stress(STRESS.bubblePerSecond, "bubble");
    if (c.left > 0) c.left = Math.max(0, c.left - 1);
    const calm = c.phase === "normal" || c.phase === "boom";
    if (calm) {
      if (c.stress >= STRESS.panicAt) {
        const cause = CAUSE_IDS.reduce((a, b) =>
          (c.sources[b] ?? 0) > (c.sources[a] ?? 0) ? b : a,
        );
        this.panic((c.sources[cause] ?? 0) > 0 ? cause : "swan");
      } else if (
        c.age > SWAN_GRACE &&
        !c.cooldown &&
        this.random() < SWAN_PER_SECOND
      )
        this.panic("swan");
      else if (
        c.phase === "normal" &&
        c.stress < 20 &&
        (this.level() > 1.4 || this.random() < BOOM_PER_SECOND)
      )
        this.enter("boom", 240 + this.random() * 240, 0.2 + this.random() * 0.3);
      else if (c.phase === "boom" && !c.left) this.enter("normal", 0, 0);
    } else if (c.phase === "panic") {
      if (!c.left) {
        this.enter("recession", 240 + this.random() * 120, Math.log(0.5));
        this.bank.notice("Recession. Short selling is banned.", "info");
      }
    } else if (c.phase === "recession") {
      if (c.stress >= STRESS.depressionAt) {
        c.depth = 2;
        c.failing = true;
        this.enter("depression", 360 + this.random() * 240, Math.log(0.2));
        this.addNews("Depression declared. Barrels now formal wear.");
        this.bank.notice("A depression has begun.", "crash");
      } else if (!c.left) this.recover();
    } else if (c.phase === "depression") {
      if (c.failing && c.left < 240) {
        c.failing = false;
        this.delist();
      }
      if (!c.left) this.recover();
    } else if (!c.left) {
      c.depth = 0;
      delete c.cause;
      for (const t of TICKERS) this.state.stocks[t].fresh = false;
      this.enter("normal", 0, 0);
    }
    const speed = {
      normal: 120,
      boom: 150,
      panic: 8,
      recession: 60,
      depression: 120,
      recovery: 90,
    }[c.phase];
    c.factor = clamp(
      c.factor +
        (c.target - c.factor) / speed +
        this.gauss() * (c.phase === "panic" ? 0.018 : 0.002),
      -2,
      1,
    );
  }

  // --- Rival fund ----------------------------------------------------------

  fundWorth() {
    const f = this.state.fund;
    return f.positions.reduce(
      (n, p) => n + p.shares * (this.price(p.ticker) - p.entry),
      f.cash,
    );
  }
  private stepFund() {
    const f = this.state.fund;
    f.bounty = Math.max(0, f.bounty - 1);
    if (f.away > 0) {
      if ((f.away = Math.max(0, f.away - 1)) > 0) return;
      Object.assign(f, freshFund(f.name + 1), { bounty: f.bounty });
      this.addNews(`${this.fundName()} opens for business`);
      return;
    }
    const worth = this.fundWorth();
    if (worth < FUND_CAPITAL * 0.25) {
      const mine = f.playerLoss >= (FUND_CAPITAL - worth) * 0.5;
      this.addNews(`${this.fundName()} collapses`, undefined, undefined, mine);
      this.bank.notice(`${this.fundName()} is bankrupt!`, "delist");
      for (const p of f.positions)
        this.shock(p.ticker, -0.08 * Math.sign(p.shares), false);
      this.stress(STRESS.fundFailure, "fund");
      if (!f.bounty) {
        f.bounty = FUND_RETURN_SECONDS;
        this.bank.award(
          mine ? FUND_BOUNTY : FUND_CONSOLATION,
          mine ? "HEDGE FUND BANKRUPTED" : "HEDGE FUND FAILED",
        );
      }
      f.positions = [];
      f.cash = 0;
      f.playerLoss = 0;
      f.away = FUND_RETURN_SECONDS;
      return;
    }
    if (worth > FUND_CAPITAL * 2.5) this.stress(1 / 30, "fund");
    if (--f.timer > 0 || this.state.cycle.halt > 0) return;
    f.timer = 120 + this.random() * 120;
    // Drop the worst or a random position, then open another at 2× leverage.
    f.positions = f.positions.filter((p) => {
      const keep = !this.state.stocks[p.ticker].delisted && this.random() < 0.6;
      if (!keep) f.cash += p.shares * (this.price(p.ticker) - p.entry);
      return keep;
    });
    const open = TICKERS.filter(
      (t) =>
        !this.state.stocks[t].delisted &&
        !f.positions.some((p) => p.ticker === t),
    );
    if (f.positions.length >= 3 || !open.length) return;
    const t = this.pick(open),
      s = this.state.stocks[t];
    const momentum = s.drift + s.impact + s.factor >= 0 ? 1 : -1;
    const direction = this.random() < 0.7 ? momentum : -momentum;
    const price = this.price(t);
    f.positions.push({
      ticker: t,
      shares: (direction * Math.max(5000, worth) * 0.67) / price,
      entry: price,
    });
    this.shock(t, 0.02 * direction, false);
    this.addNews(
      `${this.fundName()} ${direction > 0 ? "buys" : "shorts"} ${t}`,
      t,
    );
  }
  fundName() {
    return FUND_NAMES[this.state.fund.name % FUND_NAMES.length];
  }

  // --- Time ----------------------------------------------------------------

  /** One second of market time; `flying` is false while paused. */
  step(flying: boolean) {
    this.stepCycle();
    const c = this.state.cycle,
      impactFade = fade(IMPACT_HALF_LIFE),
      noise = c.phase === "panic" ? 3 : 1;
    TICKERS.forEach((t, i) => {
      const s = this.state.stocks[t];
      if (s.delisted) return;
      s.drift = clamp(
        s.drift * fade(DRIFT_HALF_LIFE) +
          this.gauss() * STOCKS[t].volatility * noise,
        -DRIFT_CAP,
        DRIFT_CAP,
      );
      s.impact *= impactFade;
      s.player *= impactFade;
      s.fatigue *= fade(FATIGUE_HALF_LIFE);
      const leads = c.cause && CAUSES[c.cause].leader === t;
      const lag = leads ? 1.5 : c.phase === "recovery" ? 8 + i * 6 : 4 + i;
      if (!s.fresh) s.factor += (c.factor - s.factor) / lag;
    });
    if (this.random() < 1 / 90) {
      const [t, size, text] = this.pick(HEADLINES);
      this.jolt(t, size * (0.7 + this.random() * 0.6), text);
    }
    const tip = this.state.tip;
    if (tip && (tip.due -= 1) <= 0) {
      delete this.state.tip;
      const sign = (tip.up ? 1 : -1) * tip.outcome;
      if (sign)
        this.jolt(
          tip.ticker,
          sign * tip.size,
          `${this.companyName(tip.ticker)} ${sign > 0 ? "beats" : "misses"} expectations`,
        );
      this.bank.notice(
        tip.outcome === 1 ? "Your tip came good." : "Your tip was nonsense.",
        "info",
      );
    }
    const h = this.state.heat;
    h.level *= fade(HEAT_HALF_LIFE);
    for (const f of h.flagged) f.age++;
    h.flagged = h.flagged.filter((f) => f.age < 600);
    this.stepFund();
    this.runOrders();
    for (const t of TICKERS) {
      const p = this.state.positions[t];
      if (p) p.held = p.shares > 0 && p.cost >= PERK_STAKE ? p.held + 1 : 0;
    }
    if (flying && ++this.state.dividend >= DIVIDEND_SECONDS) {
      this.state.dividend = 0;
      this.payDividends();
    }
    this.state.records.peak = Math.max(this.state.records.peak, this.netWorth());
  }
  private payDividends() {
    const c = this.state.cycle;
    const rate =
      c.phase === "depression" ? 0 : c.phase === "recession" ? DIVIDEND / 2 : DIVIDEND;
    let paid = 0;
    for (const t of TICKERS) {
      const p = this.state.positions[t];
      if (!p || this.state.stocks[t].delisted) continue;
      const amount = Math.abs(p.shares) * this.price(t) * rate;
      if (p.shares > 0) paid += amount;
      else p.collateral = Math.max(0, p.collateral - amount);
    }
    paid = Math.floor(paid);
    if (!paid) return;
    this.state.records.dividends += paid;
    this.bank.move(paid, "DIVIDENDS", paid);
  }

  view(): MarketView {
    const c = this.state.cycle,
      scale = this.capScale();
    let unrealized = 0;
    const stocks = TICKERS.map((t) => {
      const s = this.state.stocks[t],
        p = this.state.positions[t],
        value = this.value(t);
      if (p) unrealized += value - p.cost;
      return {
        id: t,
        name: this.companyName(t),
        price: this.price(t),
        delisted: s.delisted,
        moved: this.moved[t] ?? 0,
        alert: s.alert?.price,
        perk: this.perk(t),
        position: p && {
          shares: p.shares,
          cost: p.cost,
          entry: p.entry,
          value,
          profit: value - p.cost,
          stop: p.stop,
          take: p.take,
        },
      };
    });
    this.moved = {};
    const f = this.state.fund;
    return {
      stocks,
      index: this.level() * 1000,
      phase: this.visiblePhase(),
      left: c.phase === "boom" ? 0 : c.left,
      stress: c.stress,
      crash: c.cause && CAUSES[c.cause].name,
      halt: c.halt,
      shortBan: this.shortBan,
      stockCap: STOCK_CAP * scale,
      totalCap: TOTAL_CAP * scale,
      exposure: this.exposure(),
      netWorth: this.netWorth(),
      unrealized,
      heat: this.state.heat.level,
      tip: this.state.tip && {
        ticker: this.state.tip.ticker,
        up: this.state.tip.up,
        due: this.state.tip.due,
      },
      fund: {
        name: this.fundName(),
        worth: this.fundWorth(),
        away: f.away,
        positions: f.positions.map((p) => ({
          ticker: p.ticker,
          short: p.shares < 0,
          value: Math.abs(p.shares) * this.price(p.ticker),
        })),
      },
      records: { ...this.state.records },
      news: this.news.map((n) => ({ ...n })),
    };
  }
}
