/** Pineapple Stock Exchange: the stock list and every tuning number. */
export const TICKERS = [
  "CSTL",
  "HOME",
  "GRUB",
  "MIXR",
  "BOOM",
  "MNST",
  "DOLE",
  "CRTE",
] as const;
export type Ticker = (typeof TICKERS)[number];
export const isTicker = (v: unknown): v is Ticker =>
  (TICKERS as readonly unknown[]).includes(v);

export interface Stock {
  name: string;
  base: number;
  /** How strongly the whole market moves this stock. */
  beta: number;
  /** Random movement per second. */
  volatility: number;
  up: string;
  down: string;
  perk: string;
}
export const STOCKS: Record<Ticker, Stock> = {
  CSTL: { name: "Bastion Holdings", base: 120, beta: 1.2, volatility: 0.0045, up: "Time to rebuild", down: "Castles and watchtowers leveled, stone broken", perk: "Shield service lasts 10 s longer" },
  HOME: { name: "Hamlet Realty", base: 80, beta: 1.5, volatility: 0.004, up: "Time to rebuild", down: "Towns and hamlets leveled", perk: "Repair and Shield services −25%" },
  GRUB: { name: "Breadbasket Farms", base: 45, beta: 0.6, volatility: 0.0035, up: "Time to regrow", down: "Farms, mills, logging and harbors leveled, wood broken", perk: "Slow hull repair after 10 s undamaged" },
  MIXR: { name: "Readymix Concrete", base: 65, beta: 1.4, volatility: 0.005, up: "Anything leveled needs rebuilding", down: "Peace and quiet", perk: "Truck kills pay +20%" },
  BOOM: { name: "Kaboom Ordnance", base: 150, beta: 0.5, volatility: 0.005, up: "Bucks spent on ammo and gadgets", down: "Quiet skies", perk: "Paid ammo −8%" },
  MNST: { name: "Monstrous Industries", base: 95, beta: 0.8, volatility: 0.006, up: "Monster Wave service", down: "Monsters, flies and jets defeated", perk: "Monster bounties +10%" },
  DOLE: { name: "Divine Pineapple", base: 200, beta: 1, volatility: 0.0045, up: "Golden pineapples collected", down: "The Pineapple God angered or blinded", perk: "Golden pineapples pay +20%" },
  CRTE: { name: "Crate & Gamble", base: 30, beta: -0.3, volatility: 0.007, up: "Crates opened", down: "Self-control", perk: "Every 10th crate returns 5 gems" },
};

export const TRADE_FEE = 0.02;
export const STOCK_CAP = 10_000;
export const TOTAL_CAP = 30_000;
/** A long stake of this much at cost, held this long, grants its perk. */
export const PERK_STAKE = 5000;
export const PERK_SECONDS = 60;
export const DIVIDEND = 0.004;
export const DIVIDEND_SECONDS = 60;

/** Player and news shocks fade with this half-life; they tire with use. */
export const IMPACT_HALF_LIFE = 120;
export const IMPACT_CAP = 0.6;
export const FATIGUE_HALF_LIFE = 600;
export const FATIGUE_RATE = 4;
export const DRIFT_HALF_LIFE = 3600;
export const DRIFT_CAP = 1;
export const PRICE_FLOOR = 0.02;
export const PRICE_CEILING = 8;

/** Log-price shocks caused by play. */
export const SHOCK = {
  grandCastle: -0.25,
  castle: -0.15,
  watchtower: -0.06,
  town: -0.12,
  hamlet: -0.08,
  farm: -0.06,
  rebuild: 0.04,
  stone: -0.00004,
  wood: -0.00004,
  monster: -0.01,
  fly: -0.004,
  wave: 0.08,
  ammoPerBuck: 0.00004,
  gold: 0.02,
  god: -0.3,
  eye: -0.1,
  crate: 0.004,
} as const;

export const STRESS = {
  nuke: 6,
  laser: 10,
  town: 8,
  grandCastle: 15,
  god: 30,
  crateBatch: 5,
  crateBatchSize: 20,
  contract: -8,
  gold: -3,
  bailout: -40,
  bubbleLevel: 1.35,
  bubblePerSecond: 0.1,
  fundFailure: 15,
  halfLife: 300,
  panicAt: 60,
  depressionAt: 85,
} as const;

export type Phase =
  | "normal"
  | "boom"
  | "panic"
  | "recession"
  | "depression"
  | "recovery";
export const PHASES: Phase[] = [
  "normal",
  "boom",
  "panic",
  "recession",
  "depression",
  "recovery",
];
export const CAUSES = {
  god: { name: "Pineapple Monday", leader: "DOLE", player: true, headline: "The God is furious. So are your investments." },
  housing: { name: "Housing Collapse", leader: "HOME", player: true, headline: "Analysts note houses work better standing." },
  crates: { name: "Crate Bubble", leader: "CRTE", player: true, headline: "Crates found to contain mostly dust." },
  nuclear: { name: "Nuclear Winter", leader: "GRUB", player: true, headline: "Harvest forecast: glowing." },
  bubble: { name: "The Great Pineapple Bubble", leader: "MIXR", player: false, headline: "Number stops going up." },
  fund: { name: "Seed Capital Collapse", leader: "BOOM", player: false, headline: "Too big to fail, failing." },
  swan: { name: "Black Swan", leader: "CSTL", player: false, headline: "A black swan has been taken in for questioning." },
} as const satisfies Record<
  string,
  { name: string; leader: Ticker; player: boolean; headline: string }
>;
export type Cause = keyof typeof CAUSES;
export const CAUSE_IDS = Object.keys(CAUSES) as Cause[];

export const PANIC_SECONDS = 30;
export const HALT_SECONDS = 10;
export const RECOVERY_SECONDS = 300;
export const CRASH_COOLDOWN = 900;
export const SWAN_PER_SECOND = 1 / 2700;
export const SWAN_GRACE = 600;
export const BOOM_PER_SECOND = 1 / 1200;

export const TIP_PRICE = 400;
export const TIP_TRUE = 0.7;
export const TIP_SECONDS = 120;
export const HEAT_HALF_LIFE = 600;
/** Flagged profit that adds one point of regulator heat. */
export const HEAT_PER_BUCKS = 40;
export const TIP_HEAT = 10;

export const FUND_CAPITAL = 60_000;
export const FUND_BOUNTY = 4000;
export const FUND_CONSOLATION = 500;
export const FUND_RETURN_SECONDS = 1200;
export const FUND_NAMES = [
  "Seed Capital",
  "Rind & Partners",
  "Core Holdings",
  "Juicy Returns",
];

/** Idle headlines: [ticker, log shock, text]. */
export const HEADLINES: [Ticker, number, string][] = [
  ["CSTL", -0.07, "Bastion Holdings denies castles are flammable"],
  ["CSTL", 0.06, "Moats back in fashion, says Bastion"],
  ["HOME", 0.06, "Hamlet Realty: thatch is the new marble"],
  ["HOME", -0.07, "Buyers object to crater views"],
  ["GRUB", 0.05, "Bumper turnip crop delights nobody"],
  ["GRUB", -0.06, "Breadbasket recalls loaves containing shrapnel"],
  ["MIXR", 0.07, "Readymix wins contract to pave the sea"],
  ["MIXR", -0.06, "Concrete found to be hard to eat"],
  ["BOOM", 0.07, "Kaboom unveils larger kaboom"],
  ["BOOM", -0.07, "Kaboom test range declared too quiet"],
  ["MNST", 0.08, "Monstrous Industries hires with its teeth"],
  ["MNST", -0.07, "Monster union demands dental"],
  ["DOLE", 0.06, "Pilgrims report a nice aroma"],
  ["DOLE", -0.06, "Heretics favor mango"],
  ["CRTE", 0.09, "Crate & Gamble: this one feels lucky"],
  ["CRTE", -0.09, "Study links crates to dust"],
];

/** Earned cosmetics and what unlocks them. */
export const TROPHIES = [
  { id: "jet-bull", text: "₱50,000 total trading profit" },
  { id: "truck-bear", text: "Cause three market crashes" },
  { id: "trail-ticker", text: "Make 25 profitable trades" },
  { id: "hud-wallstreet", text: "Survive a depression holding a position" },
] as const;
