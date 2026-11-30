import type {
  Entity,
  StatueRole,
  Vec3,
  WeaponId,
  WorkerMessage,
  WorldData,
} from "../types";
import { Market, type MarketView } from "./market";
import { SHOCK, STRESS, type Ticker } from "./stocks";
import {
  AMMO_COST,
  BOUNTY,
  COMBO_WINDOW,
  DESTRUCTION_REPORT_INTERVAL,
  GOLD_ALL_BONUS,
  GOLD_PAYOUT,
  STONE_MATERIALS,
  MAGNET_RADIUS,
  COMMON_PRIZES,
  CRATE_GEMS,
  CRATE_ODDS,
  CRATE_POOL,
  DAILY_REWARDS,
  DUPLICATE_DUST,
  DUST_PER_GEM,
  MAX_CRATES,
  GEM_BUNDLES,
  PITY_CRATES,
  REVIVE_BUNDLE,
  inflate,
  type GemBundleId,
  type Rarity,
  itemById,
  type ItemSlot,
  type ShopItem,
  MATERIAL_PAYOUT,
  SITE_LEVELED_FRACTION,
  SITE_LEVELED_PAYOUT,
  SERVICES,
  STATUE_PAYOUT,
  UPGRADES,
  UPGRADE_TIERS,
  comboMultiplier,
  upgradeBonus,
  upgradePrice,
  type ServiceId,
  type UpgradeId,
} from "./pricing";
import {
  islandKey,
  normalizeWallet,
  type IslandProgress,
  type Wallet,
} from "./wallet";
import { GOLD_PICKUP_RADIUS, goldenPineapples } from "./collectibles";
import {
  ACTIVE_CONTRACTS,
  generateContract,
  type Contract,
  type ContractKind,
} from "./contracts";

export interface CrateResult {
  rarity: Rarity;
  label: string;
  itemId?: string;
  duplicate?: boolean;
  dust?: number;
  bucks?: number;
}

export interface EconomyView {
  balance: number;
  /** Total ever earned; drives Dynamic Pricing™. */
  lifetime: number;
  /** Current kill chain length; 0 when no combo is running. */
  combo: number;
  /** Seconds left before the combo lapses. */
  comboTime: number;
  /** Per-shot cost of each weapon after discounts. */
  costs: Record<WeaponId, number>;
  contracts: Contract[];
  gold: { collected: number; total: number };
  /** The equipped gadget and seconds until it can be used again. */
  gadget?: { id: string; name: string; use: number; cooldown: number };
  /** Where an active decoy pineapple sits. */
  decoy?: Vec3;
}

const WALLET_REPORT_INTERVAL = 0.25;
/** Drifting share prices alone are stored at most this often (seconds). */
const MARKET_STORE_INTERVAL = 5;
/** Perk multipliers. */
const PERK = { ammo: 0.92, service: 0.75, truck: 1.2, monster: 1.1, gold: 1.2, gems: 5 };
/** Bounds on an ammo price after every discount and surcharge. */
const AMMO_BOUNDS = [0.45, 1.4];
const SITE_STOCK: Record<string, [Ticker, number]> = {
  castle: ["CSTL", SHOCK.grandCastle],
  "small-castle": ["CSTL", SHOCK.castle],
  watchtower: ["CSTL", SHOCK.watchtower],
  town: ["HOME", SHOCK.town],
  hamlet: ["HOME", SHOCK.hamlet],
  farm: ["GRUB", SHOCK.farm],
  windmill: ["GRUB", SHOCK.farm],
  watermill: ["GRUB", SHOCK.farm],
  logging: ["GRUB", SHOCK.farm],
  harbor: ["GRUB", SHOCK.farm],
};

/** Everything the page shows about the market, sent about once a second. */
export interface MarketReport extends MarketView {
  ammo: Record<WeaponId, number>;
  services: Record<ServiceId, number>;
}

/**
 * Worker-side owner of the pineapple-bucks wallet. Destruction, kills and
 * firing all happen in the simulation, so earning and spending are decided
 * here and mirrored to the page through `wallet` messages.
 */
export class Economy {
  readonly wallet: Wallet;
  private siteOf = new Map<number, number>();
  private siteTotal: number[] = [];
  private siteRemoved: number[] = [];
  private siteLeveled: boolean[] = [];
  private pooled = 0;
  private pooledAt?: Vec3;
  private poolClock = 0;
  private walletClock = 0;
  private walletDirty = true;
  private chain = 0;
  private chainTime = 0;
  /** Golden pineapple positions on this island. */
  readonly gold: Vec3[];
  private island: IslandProgress;
  private gadgetCooldown = 0;
  readonly market: Market;
  private marketClock = 0;
  /** Fractions of a percent not yet counted toward push contracts. */
  private pushCarry: Partial<Record<string, number>> = {};

  constructor(
    private world: WorldData,
    removed: ReadonlySet<number>,
    wallet: Wallet,
    private emit: (message: WorkerMessage) => void,
    marketRandom: () => number = Math.random,
  ) {
    this.wallet = normalizeWallet(wallet);
    this.market = new Market(
      this.wallet.market,
      {
        balance: () => this.wallet.balance,
        move: (amount, label, gain = 0) => {
          this.wallet.balance += amount;
          this.wallet.lifetime += gain;
          this.walletDirty = true;
          if (amount) this.emit({ type: "earn", amount, label });
        },
        award: (amount, label) => void this.award(amount, label),
        notice: (text, kind) => this.emit({ type: "marketNotice", text, kind }),
        earned: (id) => this.grant(id),
        closed: (profit) => this.advance("tradeProfit", Math.round(profit)),
        pushed: (ticker, amount) => this.countPush(ticker, amount),
      },
      marketRandom,
    );
    const siteByAssembly = new Map<string, number>();
    world.sites.forEach((site, index) => {
      if (site.kind === "pineapple-god") return;
      for (const a of site.assemblies) siteByAssembly.set(a, index);
      this.siteTotal[index] = 0;
      this.siteRemoved[index] = 0;
    });
    for (const e of world.entities) {
      if (e.kind !== "block") continue;
      const site = siteByAssembly.get(e.assembly);
      if (site === undefined) continue;
      this.siteOf.set(e.id, site);
      this.siteTotal[site]++;
      if (removed.has(e.id)) this.siteRemoved[site]++;
    }
    world.sites.forEach((_, index) => {
      this.siteLeveled[index] =
        !this.siteTotal[index] ||
        this.siteRemoved[index] / this.siteTotal[index] >=
          SITE_LEVELED_FRACTION;
    });
    this.gold = goldenPineapples(world);
    const key = islandKey(world);
    this.island = this.wallet.islands[key] ??= {
      gold: [],
      contracts: [],
      counter: 0,
    };
    this.island.gold = this.island.gold.filter((i) => i < this.gold.length);
    // Drop contracts that can no longer be completed on this island.
    this.island.contracts = this.island.contracts.filter(
      (c) =>
        c.kind !== "level" ||
        (c.site !== undefined && this.standingSites().includes(c.site)),
    );
    this.fillContracts();
  }

  private standingSites() {
    const standing: number[] = [];
    this.world.sites.forEach((s, index) => {
      const kind = s.kind === "hamlet" && s.town ? "town" : s.kind;
      if (!this.siteLeveled[index] && SITE_LEVELED_PAYOUT[kind])
        standing.push(index);
    });
    return standing;
  }
  private fillContracts() {
    while (this.island.contracts.length < ACTIVE_CONTRACTS) {
      this.island.contracts.push(
        generateContract(
          {
            world: this.world,
            standingSites: this.standingSites().filter(
              (i) => !this.island.contracts.some((c) => c.site === i),
            ),
            goldRemaining:
              this.gold.length -
              this.island.gold.length -
              this.island.contracts
                .filter((c) => c.kind === "gold")
                .reduce((n, c) => n + c.goal - c.progress, 0),
            active: this.island.contracts.map((c) => c.kind),
            market: {
              pushable: this.pushable(),
              open: !this.market.crashed,
            },
          },
          this.world.seed,
          this.island.counter++,
        ),
      );
      this.walletDirty = true;
    }
  }
  /** Stocks the player can still move on this island. */
  private pushable() {
    const kinds = new Set(
      this.standingSites().map((i) => {
        const s = this.world.sites[i];
        return SITE_STOCK[s.kind === "hamlet" && s.town ? "town" : s.kind]?.[0];
      }),
    );
    const list: { ticker: Ticker; up: boolean; percent: number }[] = [
      { ticker: "MNST", up: false, percent: 6 },
      { ticker: "BOOM", up: true, percent: 8 },
    ];
    if (kinds.has("CSTL")) list.push({ ticker: "CSTL", up: false, percent: 10 });
    if (kinds.has("HOME")) list.push({ ticker: "HOME", up: false, percent: 8 });
    if (kinds.has("GRUB")) list.push({ ticker: "GRUB", up: false, percent: 6 });
    return list.filter((p) => !this.wallet.market.stocks[p.ticker].delisted);
  }
  private countPush(ticker: Ticker, amount: number) {
    const up = amount > 0,
      key = `${ticker}${up}`;
    const total = (this.pushCarry[key] ?? 0) + Math.abs(amount) * 100;
    const whole = Math.floor(total);
    this.pushCarry[key] = total - whole;
    if (whole)
      this.advance("push", whole, (c) => c.ticker === ticker && c.up === up);
  }
  /** Grants a trophy item once. */
  private grant(id: string) {
    const item = itemById(id);
    if (!item || this.owns(id)) return;
    this.wallet.owned.push(id);
    this.wallet.equipped[item.slot] = id;
    this.walletDirty = true;
    this.emit({
      type: "marketNotice",
      text: `Trophy unlocked: ${item.name}!`,
      kind: "info",
    });
  }

  // --- Stock exchange ------------------------------------------------------

  /** One second of market time, in flight or paused. */
  tickMarket(flying: boolean) {
    this.market.step(flying);
    if (++this.marketClock >= MARKET_STORE_INTERVAL) {
      this.marketClock = 0;
      this.walletDirty = true;
    }
    if (!flying && this.walletDirty) this.flush();
    this.announceMarket();
  }
  announceMarket() {
    const services = {} as Record<ServiceId, number>;
    for (const s of SERVICES) services[s.id] = this.servicePrice(s.id);
    this.emit({
      type: "market",
      report: {
        ...this.market.view(),
        ammo: {
          cannon: this.cost("cannon"),
          gravityBomb: this.cost("gravityBomb"),
          nuke: this.cost("nuke"),
          laser: this.cost("laser"),
        },
        services,
      },
    });
  }
  trade(
    ticker: Ticker,
    side: "buy" | "sell" | "short" | "cover",
    shares: number,
  ) {
    const reason = this.market.trade(ticker, side, shares);
    this.flush();
    this.announceMarket();
    return reason;
  }
  closePositions() {
    this.market.closeAll();
    this.flush();
    this.announceMarket();
  }
  setOrders(ticker: Ticker, stop?: number, take?: number) {
    const ok = this.market.setOrders(ticker, stop, take);
    this.flush();
    this.announceMarket();
    return ok;
  }
  setAlert(ticker: Ticker, price?: number) {
    this.market.setAlert(ticker, price);
    this.flush();
    this.announceMarket();
  }
  buyTip() {
    const reason = this.market.buyTip();
    if (reason) this.emit({ type: "marketNotice", text: reason, kind: "reject" });
    this.flush();
    this.announceMarket();
    return reason;
  }

  /** Advances matching contracts and pays out any that complete. */
  private advance(
    kind: ContractKind,
    amount = 1,
    match: (c: Contract) => boolean = () => true,
  ) {
    let completed = false;
    for (const c of this.island.contracts) {
      if (c.kind !== kind || !match(c)) continue;
      c.progress =
        kind === "combo"
          ? Math.max(c.progress, amount)
          : Math.max(0, Math.min(c.goal, c.progress + amount));
      this.walletDirty = true;
      if (c.progress < c.goal) continue;
      completed = true;
      this.market.stress(STRESS.contract);
      this.award(c.reward, `CONTRACT · ${c.text.toUpperCase()}`);
    }
    if (!completed) return;
    this.island.contracts = this.island.contracts.filter(
      (c) => c.progress < c.goal,
    );
    this.fillContracts();
  }

  /** Collects any golden pineapple within reach of `p`. */
  collect(p: Vec3) {
    const r2 =
      (this.owns("perk-magnet") ? MAGNET_RADIUS : GOLD_PICKUP_RADIUS) ** 2;
    for (let i = 0; i < this.gold.length; i++) {
      const g = this.gold[i];
      const dx = g[0] - p[0],
        dy = g[1] - p[1],
        dz = g[2] - p[2];
      if (dx * dx + dy * dy + dz * dz > r2 || this.island.gold.includes(i))
        continue;
      this.island.gold.push(i);
      const found = this.island.gold.length;
      this.market.shock("DOLE", SHOCK.gold, true, "Golden pineapple found");
      this.market.stress(STRESS.gold);
      this.award(
        GOLD_PAYOUT * (this.market.perk("DOLE") ? PERK.gold : 1),
        `GOLDEN PINEAPPLE ${found}/${this.gold.length}`,
        [...g],
      );
      if (found === this.gold.length)
        this.award(GOLD_ALL_BONUS, "EVERY GOLDEN PINEAPPLE FOUND", [...g]);
      this.announceGold();
      this.advance("gold");
    }
  }
  /** Sends golden pineapple positions and which are collected. */
  announceGold() {
    this.emit({
      type: "gold",
      points: this.gold.map((g) => [...g] as Vec3),
      collected: [...this.island.gold],
    });
  }

  view(): EconomyView {
    return {
      balance: this.wallet.balance,
      lifetime: this.wallet.lifetime,
      combo: this.chainTime > 0 ? this.chain : 0,
      comboTime: Math.max(0, this.chainTime),
      costs: {
        cannon: this.cost("cannon"),
        gravityBomb: this.cost("gravityBomb"),
        nuke: this.cost("nuke"),
        laser: this.cost("laser"),
      },
      contracts: this.island.contracts.map((c) => ({ ...c })),
      gold: { collected: this.island.gold.length, total: this.gold.length },
      gadget: (() => {
        const item = itemById(this.wallet.equipped.gadget);
        return item
          ? {
              id: item.id,
              name: item.name,
              use: this.gadgetPrice(item),
              cooldown: Math.max(0, this.gadgetCooldown),
            }
          : undefined;
      })(),
    };
  }

  tier(id: UpgradeId) {
    return this.wallet.upgrades[id] ?? 0;
  }
  /** The upgrade's stat multiplier at the owned tier (1 when unowned). */
  bonus(id: UpgradeId) {
    return upgradeBonus(id, this.tier(id));
  }
  /** A base price after Dynamic Pricing™. */
  price(base: number) {
    return inflate(base, this.wallet.lifetime);
  }
  cost(weapon: WeaponId) {
    const discount = UPGRADES.find((u) => u.id === "discount")!.step;
    const scale =
      (1 - discount * this.tier("discount")) *
      this.market.ammo() *
      this.market.prices() *
      (this.market.perk("BOOM") ? PERK.ammo : 1);
    return this.price(
      AMMO_COST[weapon] *
        Math.max(AMMO_BOUNDS[0], Math.min(AMMO_BOUNDS[1], scale)),
    );
  }
  private gadgetPrice(item: ShopItem) {
    return this.price((item.use ?? 0) * this.market.prices());
  }
  servicePrice(id: ServiceId) {
    const base = SERVICES.find((s) => s.id === id)!.price;
    if (id === "bailout") return this.price(base);
    const perk =
      (id === "repair" || id === "shield") && this.market.perk("HOME")
        ? PERK.service
        : 1;
    return this.price(base * this.market.prices() * perk);
  }
  buyGems(id: GemBundleId) {
    const bundle = GEM_BUNDLES.find((b) => b.id === id);
    if (!bundle || !this.pay(this.price(bundle.price), `${bundle.gems} GEMS`))
      return false;
    this.wallet.gems += bundle.gems;
    this.flush();
    return true;
  }
  /** Opens a Pineapple Crate for gems; `random` returns values in [0, 1). */
  openCrate(random: () => number = Math.random): CrateResult | undefined {
    return this.openCrates(1, random)?.[0];
  }
  /** Opens several crates at once: all of them, or none if unaffordable. */
  openCrates(
    count: number,
    random: () => number = Math.random,
  ): CrateResult[] | undefined {
    if (!Number.isInteger(count) || count < 1 || count > MAX_CRATES)
      return undefined;
    if (this.wallet.gems < CRATE_GEMS * count) return undefined;
    this.wallet.gems -= CRATE_GEMS * count;
    const results = Array.from({ length: count }, () => this.rollCrate(random));
    this.market.shock(
      "CRTE",
      SHOCK.crate * count,
      true,
      `${count} ${count === 1 ? "crate" : "crates"} opened`,
    );
    if (count >= STRESS.crateBatchSize)
      this.market.stress(STRESS.crateBatch, "crates");
    this.flush();
    this.emit({ type: "crate", results });
    return results;
  }
  /** Rolls one paid-for crate and puts the prize in the wallet. */
  private rollCrate(random: () => number): CrateResult {
    const w = this.wallet;
    w.crates++;
    if (w.crates % 10 === 0 && this.market.perk("CRTE")) w.gems += PERK.gems;
    w.pity++;
    let roll = random(),
      rarity: Rarity = "common";
    for (const r of ["legendary", "epic", "rare", "common"] as Rarity[]) {
      if (roll < CRATE_ODDS[r]) {
        rarity = r;
        break;
      }
      roll -= CRATE_ODDS[r];
    }
    if (w.pity >= PITY_CRATES && (rarity === "common" || rarity === "rare"))
      rarity = "epic";
    if (rarity === "epic" || rarity === "legendary") w.pity = 0;
    let result: CrateResult;
    if (rarity === "common") {
      const prize = COMMON_PRIZES[Math.floor(random() * COMMON_PRIZES.length)];
      if ("bucks" in prize) {
        w.balance += prize.bucks;
        w.lifetime += prize.bucks;
        result = { rarity, label: prize.label, bucks: prize.bucks };
      } else {
        w.dust += prize.dust;
        result = { rarity, label: prize.label, dust: prize.dust };
      }
    } else {
      const pool = CRATE_POOL[rarity];
      const id = pool[Math.floor(random() * pool.length)];
      const item = itemById(id)!;
      if (this.owns(id)) {
        const dust = Math.max(
          rarity === "legendary" ? 500 : 5,
          Math.round(item.price * DUPLICATE_DUST),
        );
        w.dust += dust;
        result = { rarity, label: item.name, itemId: id, duplicate: true, dust };
      } else {
        w.owned.push(id);
        w.equipped[item.slot] = id;
        result = { rarity, label: item.name, itemId: id };
      }
    }
    return result;
  }
  /** The Dust Exchange: a whole gem for a mere thousand dust. */
  exchangeDust() {
    if (this.wallet.dust < DUST_PER_GEM) return false;
    this.wallet.dust -= DUST_PER_GEM;
    this.wallet.gems++;
    this.flush();
    return true;
  }
  /** Claims today's login reward; a missed day restarts the streak. */
  claimDaily(day: number) {
    const streak = this.wallet.streak;
    if (!Number.isInteger(day) || day <= streak.day) return false;
    streak.count =
      day === streak.day + 1 ? (streak.count % DAILY_REWARDS.length) + 1 : 1;
    streak.day = day;
    const reward = DAILY_REWARDS[streak.count - 1];
    if ("bucks" in reward) {
      this.wallet.balance += reward.bucks;
      this.wallet.lifetime += reward.bucks;
    } else this.wallet.gems += reward.gems;
    this.emit({
      type: "daily",
      count: streak.count,
      bucks: "bucks" in reward ? reward.bucks : 0,
      gems: "gems" in reward ? reward.gems : 0,
    });
    this.flush();
    return true;
  }
  /** The death-screen "flash sale": respawn shielded, at "50% off". */
  payRevive() {
    const ok = this.pay(this.price(REVIVE_BUNDLE.price), "REVIVE BUNDLE");
    if (ok) this.flush();
    return ok;
  }
  /** Buys the next tier of an upgrade; false if maxed or unaffordable. */
  buyUpgrade(id: UpgradeId) {
    const owned = this.tier(id);
    if (owned >= UPGRADE_TIERS) return false;
    const name = UPGRADES.find((u) => u.id === id)!.name;
    if (
      !this.pay(
        this.price(upgradePrice(owned)),
        `${name.toUpperCase()} ${owned + 1}`,
      )
    )
      return false;
    this.wallet.upgrades[id] = owned + 1;
    this.flush();
    return true;
  }
  owns(id: string) {
    return this.wallet.owned.includes(id);
  }
  /** Buys a cosmetic, gadget or perk once, equipping it straight away. */
  buyItem(id: string) {
    const item = itemById(id);
    if (!item || item.crateOnly || item.earned || this.owns(id)) return false;
    if (!this.pay(this.price(item.price), item.name.toUpperCase())) return false;
    this.wallet.owned.push(id);
    if (item.slot !== "perk") this.wallet.equipped[item.slot] = id;
    this.flush();
    return true;
  }
  /** Equips an owned item, or restores the slot's default with no id. */
  equip(slot: ItemSlot, id?: string) {
    if (id === undefined) delete this.wallet.equipped[slot];
    else {
      const item = itemById(id);
      if (!item || item.slot !== slot || !this.owns(id)) return false;
      this.wallet.equipped[slot] = id;
    }
    this.flush();
    return true;
  }
  /** The equipped gadget, if it is ready and affordable; pays for one use. */
  useGadget(): ShopItem | undefined {
    const item = itemById(this.wallet.equipped.gadget);
    if (!item || this.gadgetCooldown > 0) return undefined;
    const use = this.gadgetPrice(item);
    if (!this.pay(use, item.name.toUpperCase())) return undefined;
    this.market.shock("BOOM", use * SHOCK.ammoPerBuck);
    this.gadgetCooldown = item.cooldown ?? 0;
    return item;
  }
  /** Pays for a service; the simulation applies its effect on success. */
  payService(id: ServiceId) {
    const service = SERVICES.find((s) => s.id === id)!;
    if (id === "bailout" && !this.market.crashed) return false;
    if (!this.pay(this.servicePrice(id), service.name.toUpperCase()))
      return false;
    if (id === "bailout") this.market.bailout();
    if (id === "wave")
      this.market.shock("MNST", SHOCK.wave, true, "Monsters return to work");
    this.flush();
    return true;
  }
  private pay(price: number, label: string) {
    if (this.wallet.balance < price) return false;
    this.wallet.balance -= price;
    this.wallet.spent += price;
    this.walletDirty = true;
    this.emit({ type: "earn", amount: -price, label });
    return true;
  }
  canAfford(weapon: WeaponId) {
    return this.wallet.balance >= this.cost(weapon);
  }
  /** Deducts a shot's cost; returns false and charges nothing if short. */
  charge(weapon: WeaponId) {
    const cost = this.cost(weapon);
    if (this.wallet.balance < cost) return false;
    if (!cost) return true;
    this.wallet.balance -= cost;
    this.wallet.spent += cost;
    this.walletDirty = true;
    this.market.shock("BOOM", cost * SHOCK.ammoPerBuck);
    if (weapon === "nuke") this.market.stress(STRESS.nuke, "nuclear");
    if (weapon === "laser") this.market.stress(STRESS.laser, "nuclear");
    return true;
  }

  private credit(amount: number) {
    amount = Math.round(amount * this.bonus("bounty") * this.market.earnings());
    if (amount <= 0) return 0;
    this.wallet.balance += amount;
    this.wallet.lifetime += amount;
    this.walletDirty = true;
    return amount;
  }
  /** Credits and announces a named payout immediately. */
  award(amount: number, label: string, p?: Vec3) {
    const paid = this.credit(amount);
    if (paid) this.emit({ type: "earn", amount: paid, label, p });
    return paid;
  }

  entityRemoved(e: Entity, role?: StatueRole) {
    if (role === "eye")
      this.market.shock("DOLE", SHOCK.eye, true, "The God loses an eye");
    if (role === "eye") this.award(STATUE_PAYOUT.eye, "GOD'S EYE SHATTERED", [...e.p]);
    else if (role === "figure") this.pool(STATUE_PAYOUT.figure, e.p);
    else this.pool(MATERIAL_PAYOUT[e.material] ?? 1, e.p);
    if ((STONE_MATERIALS as readonly string[]).includes(e.material))
      this.advance("stone");
    if ((STONE_MATERIALS as readonly string[]).includes(e.material))
      this.market.shock("CSTL", SHOCK.stone);
    else if (e.material === "wood") this.market.shock("GRUB", SHOCK.wood);
    const site = this.siteOf.get(e.id);
    if (site === undefined || this.siteLeveled[site]) return;
    this.siteRemoved[site]++;
    if (this.siteRemoved[site] / this.siteTotal[site] < SITE_LEVELED_FRACTION)
      return;
    this.siteLeveled[site] = true;
    const s = this.world.sites[site];
    const kind = s.kind === "hamlet" && s.town ? "town" : s.kind;
    const payout = SITE_LEVELED_PAYOUT[kind];
    if (payout) this.award(payout, `${siteName(kind)} LEVELED`, [...s.p]);
    const stock = SITE_STOCK[kind];
    if (stock)
      this.market.shock(stock[0], stock[1], true, `${siteName(kind)} leveled`);
    this.market.shock("MIXR", SHOCK.rebuild);
    if (kind === "castle") this.market.stress(STRESS.grandCastle, "housing");
    if (kind === "town") this.market.stress(STRESS.town, "housing");
    this.advance("level", 1, (c) => c.site === site);
  }

  private pool(amount: number, p: Vec3) {
    if (!this.pooledAt) this.poolClock = 0;
    this.pooled += amount;
    this.pooledAt = [...p];
  }

  statueEnraged(p?: Vec3) {
    this.market.shock("DOLE", SHOCK.god, true, "The Pineapple God is angered");
    this.market.stress(STRESS.god, "god");
    this.award(STATUE_PAYOUT.enraged, "PINEAPPLE GOD ANGERED", p);
  }

  /** Pays a bounty with the running combo multiplier. */
  defeated(
    kind: "monster" | "fly",
    p: Vec3,
    enraged = false,
    driving = false,
  ) {
    const base =
      kind === "fly"
        ? BOUNTY.fly
        : this.world.realm === "hell"
          ? BOUNTY.jet
          : BOUNTY.monster * (enraged ? BOUNTY.enraged : 1);
    this.market.shock("MNST", kind === "fly" ? SHOCK.fly : SHOCK.monster);
    const perks =
      (kind === "monster" && this.market.perk("MNST") ? PERK.monster : 1) *
      (driving && this.market.perk("MIXR") ? PERK.truck : 1);
    this.chain = this.chainTime > 0 ? this.chain + 1 : 1;
    this.chainTime = COMBO_WINDOW;
    const multiplier = comboMultiplier(this.chain);
    const name =
      kind === "fly" ? "FLY" : this.world.realm === "hell" ? "JET" : "MONSTER";
    this.award(
      base * multiplier * perks,
      multiplier > 1 ? `${name} · COMBO ×${multiplier}` : `${name} BOUNTY`,
      p,
    );
    if (kind === "monster") {
      this.advance("kills");
      if (driving) this.advance("truckKills");
    }
    this.advance("combo", this.chain);
  }

  step(dt: number) {
    this.gadgetCooldown -= dt;
    this.chainTime -= dt;
    if (this.chainTime <= 0) this.chain = 0;
    this.poolClock += dt;
    if (this.pooledAt && this.poolClock >= DESTRUCTION_REPORT_INTERVAL) {
      const paid = this.credit(this.pooled);
      if (paid)
        this.emit({
          type: "earn",
          amount: paid,
          label: "DESTRUCTION",
          p: this.pooledAt,
        });
      this.pooled = 0;
      this.pooledAt = undefined;
      this.poolClock = 0;
    }
    this.walletClock += dt;
    if (this.walletDirty && this.walletClock >= WALLET_REPORT_INTERVAL)
      this.flush();
  }

  /** Sends the wallet to the page for storage. */
  flush() {
    this.walletDirty = false;
    this.walletClock = 0;
    this.emit({ type: "wallet", wallet: { ...this.wallet } });
  }
}

function siteName(kind: string) {
  return (
    {
      castle: "GRAND CASTLE",
      "small-castle": "CASTLE",
      town: "TOWN",
      hamlet: "HAMLET",
    }[kind] ?? kind.toUpperCase()
  );
}
