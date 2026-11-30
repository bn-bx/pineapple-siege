/**
 * The live-service storefront: gems, Pineapple Crates, the daily streak and
 * the death-screen flash sale. Satire throughout; nothing costs real money.
 */
import type { CrateResult } from "../economy/earnings";
import {
  CRATE_GEMS,
  CRATE_ODDS,
  DAILY_REWARDS,
  DUST_PER_GEM,
  GEM_BUNDLES,
  MAX_CRATES,
  PITY_CRATES,
  REVIVE_BUNDLE,
  formatBucks,
  inflate,
  itemById,
  wasPrice,
  type Rarity,
} from "../economy/pricing";
import type { Wallet } from "../economy/wallet";
import type { GameCommand } from "../types";

export interface PremiumHost {
  send: (command: GameCommand) => void;
  respawn: () => void;
}
let host: PremiumHost | undefined;
let wallet: Wallet | undefined;
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T | null;

const RARITY_NAMES: Record<Rarity, string> = {
  common: "Common",
  rare: "Rare",
  epic: "Epic",
  legendary: "LEGENDARY",
};

/** Local calendar day number, for the login streak. */
export function today(now = new Date()) {
  return Math.floor(
    (now.getTime() - now.getTimezoneOffset() * 60_000) / 86_400_000,
  );
}

export function bindPremium(premiumHost: PremiumHost) {
  host = premiumHost;
  const bundles = $("shopGemBundles");
  if (bundles && !bundles.childElementCount)
    for (const b of GEM_BUNDLES) {
      const item = document.createElement("li");
      item.className = "shop-buy gem-bundle";
      const text = document.createElement("div");
      const title = document.createElement("span");
      title.textContent = `💎 ${b.gems} Golden Gems`;
      text.append(title);
      if (b.tag) {
        const tag = document.createElement("mark");
        tag.textContent = b.tag;
        text.append(tag);
      }
      const button = document.createElement("button");
      button.type = "button";
      button.id = `bundle-${b.id}`;
      button.onclick = () => host?.send({ type: "buyGems", id: b.id });
      item.append(text, button);
      bundles.append(item);
    }
  const crate = $<HTMLButtonElement>("openCrate");
  if (crate)
    crate.onclick = () => host?.send({ type: "openCrate", count: crateCount });
  const less = $<HTMLButtonElement>("crateLess");
  if (less) less.onclick = () => setCrateCount(crateCount - 1);
  const more = $<HTMLButtonElement>("crateMore");
  if (more) more.onclick = () => setCrateCount(crateCount + 1);
  const slider = $<HTMLInputElement>("crateSlider");
  if (slider) {
    slider.max = String(MAX_CRATES);
    slider.oninput = () => setCrateCount(slider.valueAsNumber);
  }
  const max = $<HTMLButtonElement>("crateMax");
  if (max) max.onclick = () => setCrateCount(affordableCrates());
  const dust = $<HTMLButtonElement>("exchangeDust");
  if (dust) dust.onclick = () => host?.send({ type: "exchangeDust" });
  const odds = $("crateOdds");
  if (odds)
    odds.textContent =
      "Drop rates: " +
      (Object.keys(CRATE_ODDS) as Rarity[])
        .map((r) => `${RARITY_NAMES[r]} ${(CRATE_ODDS[r] * 100).toFixed(1)}%`)
        .join(" · ") +
      `. Duplicates convert to Pineapple Dust. Epic or better guaranteed within ${PITY_CRATES} crates. Crates have no cash value. Gems are non-refundable. Fun is not guaranteed.`;
  const buy = $<HTMLButtonElement>("flashBuy");
  if (buy)
    buy.onclick = () => {
      host?.send({ type: "revive" });
      host?.respawn();
      flash.declined = true;
    };
  const decline = $<HTMLButtonElement>("flashDecline");
  if (decline)
    decline.onclick = () => {
      flash.declined = true;
      $("flashSale")!.hidden = true;
    };
}

export function renderPremium(w: Wallet) {
  wallet = w;
  const set = (id: string, text: string) => {
    const el = $(id);
    if (el) el.textContent = text;
  };
  set("shopGems", `💎 ${w.gems}`);
  set("shopDust", `${w.dust.toLocaleString("en-US")} dust`);
  for (const b of GEM_BUNDLES) {
    const button = $<HTMLButtonElement>(`bundle-${b.id}`);
    if (!button) continue;
    const price = inflate(b.price, w.lifetime);
    const was = document.createElement("s");
    was.textContent = formatBucks(wasPrice(price));
    button.replaceChildren(was, ` ${formatBucks(price)}`);
    button.disabled = w.balance < price;
  }
  renderCrates();
  set(
    "cratePity",
    `Epic or better GUARANTEED in ${PITY_CRATES - w.pity} crates! You're so close!`,
  );
  const dust = $<HTMLButtonElement>("exchangeDust");
  if (dust) {
    dust.disabled = w.dust < DUST_PER_GEM;
    dust.textContent = `Dust Exchange: ${DUST_PER_GEM.toLocaleString("en-US")} dust → 💎 1`;
  }
  set(
    "shopStreak",
    w.streak.count
      ? `🔥 Day ${w.streak.count} login streak. Don't break it!`
      : "",
  );
}

/** Crates the player can afford to open together right now. */
const affordableCrates = () =>
  Math.min(MAX_CRATES, Math.floor((wallet?.gems ?? 0) / CRATE_GEMS));

/** The quantity picked in the shop. */
let crateCount = 1;
function setCrateCount(count: number) {
  crateCount = Math.max(1, Math.min(MAX_CRATES, count));
  renderCrates();
}

function renderCrates() {
  const gems = wallet?.gems ?? 0,
    cost = crateCount * CRATE_GEMS;
  const count = $("crateCount");
  if (count) count.textContent = `×${crateCount}`;
  const slider = $<HTMLInputElement>("crateSlider");
  if (slider) slider.value = String(crateCount);
  const disable = (id: string, disabled: boolean) => {
    const button = $<HTMLButtonElement>(id);
    if (button) button.disabled = disabled;
  };
  disable("crateLess", crateCount <= 1);
  disable("crateMore", crateCount >= MAX_CRATES);
  disable("crateMax", affordableCrates() < 1);
  const open = $<HTMLButtonElement>("openCrate");
  if (!open) return;
  open.disabled = gems < cost;
  const what = crateCount === 1 ? "crate" : `${crateCount} crates`;
  open.textContent =
    gems < cost
      ? `Open ${what} · 💎 ${cost} (need ${cost - gems} more!)`
      : `Open ${crateCount === 1 ? "Pineapple Crate" : `${crateCount} Pineapple Crates`} · 💎 ${cost}`;
}

const REEL_TILES = 48,
  REEL_LANDING = 40;
/** Share of losing reels that stop a hair away from a legendary. */
const NEAR_MISS = 0.2;

/** A reel's tiles and where in the landing tile (0..1) the pointer stops. */
export function reelLayout(
  rarity: Rarity,
  random: () => number = Math.random,
): { tiles: Rarity[]; stop: number } {
  const tiles = Array.from({ length: REEL_TILES }, (): Rarity => {
    const r = random() * 100;
    return r < 3 ? "legendary" : r < 15 ? "epic" : r < 40 ? "rare" : "common";
  });
  tiles[REEL_LANDING] = rarity;
  let stop = 0.15 + 0.7 * random();
  if (rarity !== "legendary") {
    const before = REEL_LANDING - 1,
      after = REEL_LANDING + 1;
    // Only deliberate near misses put a legendary beside the pointer.
    for (const i of [before, after])
      if (tiles[i] === "legendary") tiles[i] = "common";
    if (random() < NEAR_MISS) {
      // Either just short of the legendary or just past it.
      const past = random() < 0.5;
      tiles[past ? before : after] = "legendary";
      stop = past ? 0.07 : 0.93;
    }
  }
  return { tiles, stop };
}

/** One spinning crate reel. */
function crateReel(result: CrateResult) {
  const { tiles, stop } = reelLayout(result.rarity),
    reel = document.createElement("div");
  reel.className = "crate-reel";
  const strip = document.createElement("div");
  strip.className = "crate-strip";
  for (const rarity of tiles) {
    const tile = document.createElement("i");
    tile.className = `tile ${rarity}`;
    tile.textContent = rarity === "legendary" ? "💎" : "🍍";
    strip.append(tile);
  }
  const pointer = document.createElement("b");
  pointer.className = "crate-pointer";
  reel.append(strip, pointer);
  const spin = (seconds: number) => {
    const tile = strip.children[REEL_LANDING] as HTMLElement;
    const target =
      tile.offsetLeft + tile.offsetWidth * stop - reel.clientWidth / 2;
    strip.style.transition = seconds
      ? `transform ${seconds}s cubic-bezier(0.05, 0.7, 0.1, 1)`
      : "none";
    strip.style.transform = `translateX(${-target}px)`;
  };
  return { reel, spin };
}

/**
 * A different spin time in seconds for each reel, in random order. Each reel
 * gets its own slice of the spread, so no two ever stop together.
 */
export function spinTimes(count: number, random: () => number = Math.random) {
  if (count === 1) return [5.2];
  const spread = Math.min(4, 0.4 * count);
  const times = Array.from(
    { length: count },
    (_, i) => 4.6 + (spread * (i + 0.2 + 0.6 * random())) / count,
  );
  for (let i = count - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [times[i], times[j]] = [times[j], times[i]];
  }
  return times;
}

/** What a crate paid out; `equipped` is false if a later prize replaced it. */
function prizeText(result: CrateResult, equipped: boolean) {
  if (result.duplicate)
    return `${result.label} (duplicate) → ${result.dust} Pineapple Dust`;
  if (result.bucks) return `${result.label}: ${formatBucks(result.bucks)}`;
  if (result.dust) return `${result.label} ×${result.dust}`;
  return `${result.label} unlocked${equipped ? " and equipped" : ""}!`;
}

/** Spins one reel per opened crate, all at once. */
export function showCrates(results: CrateResult[]) {
  if (!results.length) return;
  const dialog = modal();
  const many = results.length > 1;
  dialog.classList.toggle("wide", results.length > 4 && results.length <= 10);
  dialog.classList.toggle("dense", results.length > 10);
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const slotOf = (r: CrateResult) =>
    r.itemId && !r.duplicate ? itemById(r.itemId)?.slot : undefined;
  const title = document.createElement("h2");
  title.textContent = many
    ? `Opening ${results.length} Pineapple Crates…`
    : "Opening Pineapple Crate…";
  const reels = document.createElement("div");
  reels.className = many ? "crate-reels many" : "crate-reels";
  const times = spinTimes(results.length);
  const rows = results.map((result, i) => {
    const { reel, spin } = crateReel(result);
    const prize = document.createElement("p");
    prize.className = "crate-prize";
    const row = document.createElement("div");
    row.append(reel, prize);
    reels.append(row);
    const seconds = reduced ? 0 : times[i];
    const slot = slotOf(result);
    const equipped = !results.slice(i + 1).some((r) => slotOf(r) === slot);
    const reveal = () => {
      prize.textContent = prize.title = prizeText(result, equipped);
      prize.dataset.rarity = result.rarity;
    };
    return { spin, seconds, reveal };
  });
  const close = document.createElement("button");
  close.type = "button";
  close.textContent = many ? "Collect all" : "Collect";
  close.disabled = true;
  close.onclick = () => dialog.close();
  const again = document.createElement("button");
  again.type = "button";
  again.className = "secondary";
  again.disabled = true;
  // Offers the same batch again, or as much of it as the gems allow.
  let next = results.length;
  const offer = () => {
    again.textContent =
      next === 1
        ? `Open another · 💎 ${CRATE_GEMS}`
        : `Open ${next} more · 💎 ${next * CRATE_GEMS}`;
  };
  offer();
  again.onclick = () => {
    dialog.close();
    host?.send({ type: "openCrate", count: next });
  };
  const actions = document.createElement("div");
  actions.className = "crate-actions";
  actions.append(close, again);
  dialog.replaceChildren(title, reels, actions);
  dialog.showModal();
  requestAnimationFrame(() => {
    for (const row of rows) row.spin(row.seconds);
  });
  const delay = (seconds: number) => (reduced ? 200 : seconds * 1000 + 200);
  for (const row of rows) setTimeout(row.reveal, delay(row.seconds));
  setTimeout(
    () => {
      const order: Rarity[] = ["common", "rare", "epic", "legendary"];
      const best = order[Math.max(...results.map((r) => order.indexOf(r.rarity)))];
      title.textContent =
        best === "legendary"
          ? "✨ LEGENDARY! ✨"
          : best === "common"
            ? "So close!"
            : `${RARITY_NAMES[best]}!`;
      close.disabled = false;
      next = Math.min(results.length, affordableCrates());
      again.disabled = next < 1;
      if (next < 1) again.textContent = "Out of gems? Get more in the Shop!";
      else offer();
    },
    delay(Math.max(...rows.map((r) => r.seconds))),
  );
}

export function showDaily(count: number, bucks: number, gems: number) {
  const dialog = modal();
  const title = document.createElement("h2");
  title.textContent = `🔥 Day ${count} login streak!`;
  const reward = document.createElement("p");
  reward.className = "crate-prize";
  reward.textContent = bucks ? `+${formatBucks(bucks)}` : `+💎 ${gems}`;
  const days = document.createElement("ol");
  days.className = "daily-days";
  DAILY_REWARDS.forEach((r, i) => {
    const day = document.createElement("li");
    day.className = i + 1 < count ? "done" : i + 1 === count ? "today" : "";
    day.textContent =
      `Day ${i + 1}\n` +
      ("bucks" in r ? formatBucks(r.bucks) : `💎 ${r.gems}`);
    days.append(day);
  });
  const warning = document.createElement("p");
  warning.className = "help-note";
  warning.textContent =
    "Come back tomorrow! Miss a single day and your streak resets to Day 1. Forever.";
  const ok = document.createElement("button");
  ok.type = "button";
  ok.textContent = "I'll be back. I promise.";
  ok.onclick = () => dialog.close();
  dialog.replaceChildren(title, reward, days, warning, ok);
  dialog.showModal();
}

/** The death-screen flash sale and its endlessly renewing countdown. */
const flash = { shownAt: 0, declined: false, visible: false };
export function updateFlashSale(dead: boolean, balance: number, lifetime: number) {
  const sale = $("flashSale");
  if (!sale || !host) return;
  if (!dead) {
    flash.visible = flash.declined = false;
    sale.hidden = true;
    return;
  }
  if (!flash.visible) {
    flash.visible = true;
    flash.shownAt = performance.now();
  }
  sale.hidden = flash.declined;
  const left =
    REVIVE_BUNDLE.seconds -
    (Math.floor((performance.now() - flash.shownAt) / 1000) %
      (REVIVE_BUNDLE.seconds + 1));
  const price = inflate(REVIVE_BUNDLE.price, lifetime);
  const set = (id: string, text: string) => {
    const el = $(id);
    if (el && el.textContent !== text) el.textContent = text;
  };
  set("flashWas", formatBucks(inflate(REVIVE_BUNDLE.was, lifetime)));
  set("flashPrice", formatBucks(price));
  set("flashTimer", `0:${String(left).padStart(2, "0")}`);
  const buy = $<HTMLButtonElement>("flashBuy");
  if (buy) buy.disabled = balance < price;
}

function modal() {
  let dialog = $<HTMLDialogElement>("premiumModal");
  if (!dialog) {
    dialog = document.createElement("dialog");
    dialog.id = "premiumModal";
    dialog.className = "premium-modal";
    document.body.append(dialog);
  }
  if (dialog.open) dialog.close();
  dialog.classList.remove("wide", "dense");
  return dialog;
}
