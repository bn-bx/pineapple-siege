import { sha256 } from "./encoding";

/** Amounts are whole pips everywhere; 1 SPPC is 100 pips. */
export const PIPS = 100;
export const CAP = 21_000_000 * PIPS;
export const DAILY_LOGIN = 5 * PIPS;
export const FIRST_REWARD = 10 * PIPS;
export const POSTCARD_FEE = 5 * PIPS;
export const MARKET_FEE = 0.05;
export const DECREE_REWARD = 50 * PIPS;
export const RELICS_PER_DAY = 2;
export const POSTCARDS_PER_DAY = 3;
export const MAX_POSTCARD_IMAGES = 4000;
export const MAX_IMAGE_BYTES = 150_000;
export const CAPTION_LENGTH = 80;
export const REPORTS_TO_HIDE = 3;
export const WALLETS_PER_IP_PER_DAY = 20;
export const BLOCK_SECONDS = 60;
export const CLOCK_WINDOW_MS = 120_000;

export type SiteKind =
  | "castle"
  | "small-castle"
  | "town"
  | "hamlet"
  | "bridge"
  | "other";
export const SITE_REWARD: Record<SiteKind, number> = {
  castle: 15 * PIPS,
  "small-castle": 6 * PIPS,
  town: 5 * PIPS,
  hamlet: 3 * PIPS,
  bridge: 1 * PIPS,
  other: 2 * PIPS,
};
export const isSiteKind = (value: unknown): value is SiteKind =>
  typeof value === "string" && Object.hasOwn(SITE_REWARD, value);
export const EYE_REWARD = 10 * PIPS;
export const RAGE_REWARD = 20 * PIPS;
export const MONSTER_REWARD = 20;
export const FLY_REWARD = 10;
export const FULL_PAY_KILLS = 50;
/** Site indices beyond this are not real. */
export const MAX_SITE_INDEX = 1000;

/**
 * Most a wallet is paid for in a clock hour, however many sessions it opens.
 * Far above real play (an island has about 56 sites); it bounds faked claims.
 */
export const HOURLY = { sites: 300, eyes: 30, rages: 30, kills: 5400 };

/** How much a session can plausibly have done after `seconds` of play. */
export const siteBudget = (seconds: number) =>
  Math.floor(25 + (seconds / 60) * 12);
export const killBudget = (seconds: number) =>
  Math.floor(200 + (seconds / 60) * 90);

/** Pips for this many kills, given how many already paid today. */
export function killReward(monsters: number, flies: number, before: number) {
  let total = 0,
    count = before;
  for (const [kills, each] of [
    [monsters, MONSTER_REWARD],
    [flies, FLY_REWARD],
  ]) {
    const full = Math.min(kills, Math.max(0, FULL_PAY_KILLS - count));
    total += full * each + ((kills - full) * each) / 2;
    count += kills;
  }
  return total;
}

/**
 * Halvings passed with `circulating` pips in existence: the first at half the
 * cap, then at three quarters, and so on.
 */
export function halvings(circulating: number): number {
  let n = 0,
    left = CAP - circulating;
  while (n < 40 && left * 2 ** (n + 1) <= CAP) n++;
  return n;
}
/** Circulating pips at which halving number `n` (from 1) happens. */
export const halvingAt = (n: number) => CAP - CAP / 2 ** n;

export const dayOf = (ms: number) => Math.floor(ms / 86_400_000);
export const hourOf = (ms: number) => Math.floor(ms / 3_600_000);
/** Weeks start on Monday, 00:00 UTC. */
export const weekOf = (ms: number) => Math.floor((dayOf(ms) + 3) / 7);
export const weekStart = (week: number) => (week * 7 - 3) * 86_400_000;

export type Metric =
  | "castles"
  | "towns"
  | "sites"
  | "monsters"
  | "flies"
  | "rage"
  | "hell"
  | "bridges";
export interface Decree {
  metric: Metric;
  goal: number;
  text: string;
}
export const DECREES: readonly Decree[] = [
  { metric: "castles", goal: 5, text: "Level 5 castles" },
  { metric: "monsters", goal: 150, text: "Defeat 150 monsters" },
  { metric: "rage", goal: 3, text: "Anger the God on 3 islands" },
  { metric: "towns", goal: 4, text: "Level 4 towns" },
  { metric: "flies", goal: 40, text: "Swat 40 giant flies" },
  { metric: "sites", goal: 25, text: "Level 25 sites of any kind" },
  { metric: "bridges", goal: 3, text: "Bring down 3 bridges" },
  { metric: "hell", goal: 3, text: "Go through the toilet 3 times" },
];
export const decreeOf = (week: number) =>
  DECREES[((week % DECREES.length) + DECREES.length) % DECREES.length];

/** Everyone's shared island for a week, as a playable PS8 island code. */
export function islandOfWeek(week: number): string {
  const h = sha256(`sppc-island-v1:${week}`);
  let seed = "";
  for (let i = 0; i < 4; i++) seed += h[i].toString(16).padStart(2, "0");
  return `PS8-${seed.toUpperCase()}`;
}
export const ISLAND = /^PS8-[0-9A-F]{8}$/;

export interface Badge {
  id: string;
  name: string;
  detail: string;
}
/** Lifetime counters kept with each account; every one comes from the chain. */
export interface Counters {
  castles: number;
  towns: number;
  sites: number;
  monsters: number;
  flies: number;
  rages: number;
  hell: number;
  decrees: number;
  forged: number;
  postcards: number;
  relicTypes: number;
}
const BADGES: [string, string, string, (c: Counters) => boolean][] = [
  ["castle-crusher", "Castle Crusher", "Leveled 100 castles", (c) => c.castles >= 100],
  ["town-planner", "Town Planner", "Leveled 50 towns", (c) => c.towns >= 50],
  ["devout", "Devout", "Angered the Pineapple God", (c) => c.rages >= 1],
  ["heretic", "Heretic", "Angered the God on 25 islands", (c) => c.rages >= 25],
  ["exterminator", "Exterminator", "Defeated 1,000 monsters", (c) => c.monsters >= 1000],
  ["fly-swatter", "Fly Swatter", "Swatted 250 flies", (c) => c.flies >= 250],
  ["plumber", "Plumber", "Went through the toilet 10 times", (c) => c.hell >= 10],
  ["collector", "Collector", "Found or received 10 kinds of relic", (c) => c.relicTypes >= 10],
  ["blacksmith", "Blacksmith", "Forged a relic", (c) => c.forged >= 1],
  ["obedient", "Obedient", "Fulfilled 5 decrees", (c) => c.decrees >= 5],
  ["photographer", "Photographer", "Minted 10 postcards", (c) => c.postcards >= 10],
];
export const badgesOf = (c: Counters): Badge[] =>
  BADGES.filter(([, , , earned]) => earned(c)).map(([id, name, detail]) => ({
    id,
    name,
    detail,
  }));

/** "12.5" from 1250; whole coins have no decimals. */
export function formatCoins(pips: number): string {
  const sign = pips < 0 ? "-" : "",
    n = Math.abs(pips),
    rest = n % PIPS;
  return (
    sign +
    Math.floor(n / PIPS).toLocaleString("en-US") +
    (rest ? `.${String(rest).padStart(2, "0")}` : "")
  );
}
/** Pips from what a player typed, or undefined if it is not an amount. */
export function parseCoins(text: string): number | undefined {
  const m = /^(\d{1,9})(?:\.(\d{1,2}))?$/.exec(text.trim().replaceAll(",", ""));
  if (!m) return undefined;
  const pips = Number(m[1]) * PIPS + Number((m[2] ?? "").padEnd(2, "0"));
  return pips > 0 ? pips : undefined;
}
