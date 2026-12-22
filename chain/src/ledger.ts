import {
  GENESIS,
  blockHash,
  merkleRoot,
  txHash,
  type Auth,
  type Block,
  type Tx,
  type TxKind,
} from "../../src/coin/core/chain";
import { hashHex, keyOf } from "../../src/coin/core/encoding";
import { nameOf } from "../../src/coin/core/names";
import { RELICS, relicType, rollDrops } from "../../src/coin/core/relics";
import * as R from "../../src/coin/core/rules";

export type SqlValue = string | number | null | ArrayBuffer | Uint8Array;
/** The little SQL the ledger needs, so tests can run it on node:sqlite. */
export interface Sql {
  all<T = Record<string, SqlValue>>(query: string, ...params: SqlValue[]): T[];
  transaction<T>(run: () => T): T;
}
/** A refusal the player should see; anything else is a server fault. */
export class Refused extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}
const refuse = (code: string, message: string): never => {
  throw new Refused(code, message);
};

interface Meta {
  height: number;
  lastHash: string;
  /** First transaction not yet sealed into a block. */
  pending: number;
  nextTx: number;
  nextRelic: number;
  nextPostcard: number;
  circulating: number;
  minted: number;
  burned: number;
  /** Halvings only ever go up, even when burned coins refill the pool. */
  halvings: number;
  wallets: number;
  images: number;
  serials: Record<string, number>;
  destroyed: Record<string, number>;
  totals: R.Counters;
}
interface AccountState {
  registered?: boolean;
  day: number;
  /** Base pips paid today, before halvings. Shown to the player; not a limit. */
  today: number;
  killsToday: number;
  relicsToday: number;
  postcardsToday: number;
  loginDay: number;
  /** Paid so far this clock hour, against `HOURLY`. */
  hourly?: { hour: number } & Record<keyof typeof R.HOURLY, number>;
  toothCarry: number;
  firsts: string[];
  week: number;
  weekly: Partial<Record<R.Metric, number>>;
  decreeDone: boolean;
  counters: R.Counters;
  types: string[];
  session?: { id: string; at: number; sites: number; kills: number };
  batches: string[];
}
interface Account {
  address: string;
  balance: number;
  earned: number;
  nonce: number;
  state: AccountState;
}
export interface RelicRow {
  id: number;
  type: string;
  serial: number;
  owner: string | null;
  price: number | null;
  minted: number;
  history: string;
}
export interface PostcardRow {
  id: number;
  image: string;
  ext: string;
  author: string;
  owner: string;
  caption: string;
  island: string;
  created: number;
  tips: number;
  reports: number;
  status: "ok" | "hidden" | "removed" | "cleared";
}
export interface ClaimBatch {
  session: string;
  batch: string;
  island: string;
  realm: "surface" | "hell";
  sites: [number, R.SiteKind][];
  eye: boolean;
  rage: boolean;
  monsters: number;
  flies: number;
  /** Trips through the toilet. */
  hell: number;
  christmas: boolean;
}

const counters = (): R.Counters => ({
  castles: 0,
  towns: 0,
  sites: 0,
  monsters: 0,
  flies: 0,
  rages: 0,
  hell: 0,
  decrees: 0,
  forged: 0,
  postcards: 0,
  relicTypes: 0,
});
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta (id INTEGER PRIMARY KEY, state TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS blocks (height INTEGER PRIMARY KEY, json TEXT NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS txs (id INTEGER PRIMARY KEY, hash TEXT NOT NULL, sender TEXT, recipient TEXT, notable INTEGER, block INTEGER NOT NULL, json TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS tx_hash ON txs(hash)`,
  `CREATE INDEX IF NOT EXISTS tx_sender ON txs(sender) WHERE sender IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS tx_recipient ON txs(recipient) WHERE recipient IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS tx_notable ON txs(id) WHERE notable = 1`,
  `CREATE TABLE IF NOT EXISTS accounts (address TEXT PRIMARY KEY, balance INTEGER NOT NULL, earned INTEGER NOT NULL, nonce INTEGER NOT NULL, state TEXT NOT NULL) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS islands (address TEXT, island TEXT, state TEXT NOT NULL, PRIMARY KEY (address, island)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS weekly (week INTEGER, address TEXT, score INTEGER NOT NULL, PRIMARY KEY (week, address)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS relics (id INTEGER PRIMARY KEY, type TEXT NOT NULL, serial INTEGER NOT NULL, owner TEXT, price INTEGER, minted INTEGER NOT NULL, history TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS relic_owner ON relics(owner) WHERE owner IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS relic_listed ON relics(price) WHERE price IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS postcards (id INTEGER PRIMARY KEY, image TEXT NOT NULL, ext TEXT NOT NULL, author TEXT NOT NULL, owner TEXT NOT NULL, caption TEXT NOT NULL, island TEXT NOT NULL, created INTEGER NOT NULL, tips INTEGER NOT NULL, reports INTEGER NOT NULL, status TEXT NOT NULL)`,
  `CREATE INDEX IF NOT EXISTS postcard_owner ON postcards(owner)`,
  `CREATE TABLE IF NOT EXISTS images (hash TEXT PRIMARY KEY, type TEXT NOT NULL, postcard INTEGER NOT NULL, data BLOB NOT NULL)`,
  `CREATE TABLE IF NOT EXISTS reports (postcard INTEGER, reporter TEXT, PRIMARY KEY (postcard, reporter)) WITHOUT ROWID`,
  `CREATE TABLE IF NOT EXISTS newcomers (ip TEXT, day INTEGER, count INTEGER NOT NULL, PRIMARY KEY (ip, day)) WITHOUT ROWID`,
];
/** Shown in the global feed. */
const NOTABLE = new Set<TxKind>([
  "relic_mint",
  "relic_forge",
  "relic_sale",
  "postcard_mint",
]);

export class Ledger {
  private boards?: {
    at: number;
    lifetime: string[];
    balance: string[];
    ranks: Record<"lifetime" | "balance", Map<string, number>>;
  };
  constructor(
    private sql: Sql,
    private now: () => number = Date.now,
    private random: () => number = Math.random,
  ) {
    for (const statement of SCHEMA) sql.all(statement);
    if (!sql.all("SELECT id FROM meta").length)
      this.saveMeta({
        height: 0,
        lastHash: GENESIS.hash,
        pending: 1,
        nextTx: 1,
        nextRelic: 1,
        nextPostcard: 1,
        circulating: 0,
        minted: 0,
        burned: 0,
        halvings: 0,
        wallets: 0,
        images: 0,
        serials: {},
        destroyed: {},
        totals: counters(),
      });
  }

  // --- Storage helpers -----------------------------------------------------

  private meta(): Meta {
    return JSON.parse(
      this.sql.all<{ state: string }>("SELECT state FROM meta WHERE id = 1")[0]
        .state,
    );
  }
  private saveMeta(meta: Meta) {
    this.sql.all(
      "INSERT INTO meta VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state",
      JSON.stringify(meta),
    );
  }
  /** Runs one write: all of it happens, or none of it. */
  private write<T>(run: (meta: Meta) => T): T {
    return this.sql.transaction(() => {
      const meta = this.meta();
      const result = run(meta);
      this.saveMeta(meta);
      return result;
    });
  }
  private find(address: string): Account | undefined {
    const row = this.sql.all<Omit<Account, "state"> & { state: string }>(
      "SELECT * FROM accounts WHERE address = ?",
      address,
    )[0];
    if (!row) return undefined;
    const account = { ...row, state: JSON.parse(row.state) as AccountState };
    this.rollOver(account.state);
    return account;
  }
  /** Starts fresh daily and weekly counts when the date has moved on. */
  private rollOver(s: AccountState) {
    const day = R.dayOf(this.now()),
      week = R.weekOf(this.now());
    if (s.day !== day) {
      s.day = day;
      s.today = s.killsToday = s.relicsToday = s.postcardsToday = 0;
    }
    if (s.week !== week) {
      s.week = week;
      s.weekly = {};
      s.decreeDone = false;
    }
  }
  private open(meta: Meta, address: string): Account {
    const known = this.find(address);
    if (known) return known;
    meta.wallets++;
    return {
      address,
      balance: 0,
      earned: 0,
      nonce: 0,
      state: {
        day: R.dayOf(this.now()),
        today: 0,
        killsToday: 0,
        relicsToday: 0,
        postcardsToday: 0,
        loginDay: 0,
        toothCarry: 0,
        firsts: [],
        week: R.weekOf(this.now()),
        weekly: {},
        decreeDone: false,
        counters: counters(),
        types: [],
        batches: [],
      },
    };
  }
  private save(a: Account) {
    this.sql.all(
      "INSERT INTO accounts VALUES (?, ?, ?, ?, ?) ON CONFLICT(address) DO UPDATE SET balance = excluded.balance, earned = excluded.earned, nonce = excluded.nonce, state = excluded.state",
      a.address,
      a.balance,
      a.earned,
      a.nonce,
      JSON.stringify(a.state),
    );
  }
  private record(
    meta: Meta,
    kind: TxKind,
    from: string | null,
    to: string | null,
    amount: number,
    fee: number,
    data: Record<string, unknown>,
    auth: Auth | null = null,
    notable = NOTABLE.has(kind),
  ): Tx {
    const body = {
      id: meta.nextTx++,
      kind,
      from,
      to,
      amount,
      fee,
      data,
      time: this.now(),
      auth,
    };
    // Hash what readers will parse back, so undefined fields cannot differ.
    const tx: Tx = { ...body, hash: txHash(body) };
    this.sql.all(
      "INSERT INTO txs VALUES (?, ?, ?, ?, ?, ?, ?)",
      tx.id,
      tx.hash,
      from,
      to,
      notable ? 1 : null,
      meta.height + 1,
      JSON.stringify(tx),
    );
    return tx;
  }
  /** The signer's account, after checking and using up the next nonce. */
  private signer(auth: Auth, nonce: unknown): Account {
    const account = this.find(auth.address);
    if (!account) return refuse("unknown", "This wallet has no coins yet.");
    if (nonce !== account.nonce + 1)
      return refuse("nonce", "Another action went first. Try again.");
    account.nonce++;
    return account;
  }
  private pay(account: Account, amount: number) {
    if (account.balance < amount)
      refuse("balance", `That needs ${R.formatCoins(amount)} SPPC.`);
    account.balance -= amount;
  }
  private burn(meta: Meta, amount: number) {
    meta.circulating -= amount;
    meta.burned += amount;
  }
  private recipient(meta: Meta, to: unknown, from: string): Account {
    if (typeof to !== "string" || !keyOf(to))
      return refuse("address", "That is not a valid SPPC address.");
    if (to === from) return refuse("address", "That is your own address.");
    return this.open(meta, to);
  }

  // --- Minting -------------------------------------------------------------

  /** Mints `base` pips after halvings, never past the cap. */
  private mint(
    meta: Meta,
    account: Account,
    base: number,
    data: Record<string, unknown>,
    notable = false,
  ): number {
    const amount = Math.min(
      Math.floor(base / 2 ** meta.halvings),
      R.CAP - meta.circulating,
    );
    account.balance += amount;
    account.earned += amount;
    meta.circulating += amount;
    meta.minted += amount;
    meta.halvings = Math.max(meta.halvings, R.halvings(meta.circulating));
    this.record(meta, "reward", null, account.address, amount, 0, data, null, notable);
    return amount;
  }
  private supplyKey(type: string) {
    return relicType(type)?.yearly
      ? `${type}:${new Date(this.now()).getUTCFullYear()}`
      : type;
  }
  private createRelic(
    meta: Meta,
    account: Account,
    type: string,
    how: string,
  ): { relic: number; type: string; serial: number } | undefined {
    const key = this.supplyKey(type),
      serial = (meta.serials[key] ?? 0) + 1,
      supply = relicType(type)!.supply;
    if (supply && serial > supply) return undefined;
    meta.serials[key] = serial;
    const id = meta.nextRelic++;
    this.sql.all(
      "INSERT INTO relics VALUES (?, ?, ?, ?, NULL, ?, ?)",
      id,
      type,
      serial,
      account.address,
      this.now(),
      JSON.stringify([[this.now(), account.address, how]]),
    );
    this.seen(account, type);
    return { relic: id, type, serial };
  }
  private mintRelic(meta: Meta, account: Account, type: string) {
    const made = this.createRelic(meta, account, type, "found");
    if (made)
      this.record(meta, "relic_mint", null, account.address, 0, 0, { ...made });
    return made;
  }
  private seen(account: Account, type: string) {
    if (account.state.types.includes(type)) return;
    account.state.types.push(type);
    account.state.counters.relicTypes++;
  }

  // --- Playing -------------------------------------------------------------

  /** Starts a flight session, and pays the daily login the first time. */
  startSession(address: string, ipHash: string) {
    return this.write((meta) => {
      const account = this.open(meta, address),
        s = account.state,
        day = R.dayOf(this.now());
      if (!s.registered) {
        this.sql.all("DELETE FROM newcomers WHERE day < ?", day);
        const count =
          this.sql.all<{ count: number }>(
            "SELECT count FROM newcomers WHERE ip = ? AND day = ?",
            ipHash,
            day,
          )[0]?.count ?? 0;
        if (count >= R.WALLETS_PER_IP_PER_DAY)
          refuse("limit", "Too many new wallets started on this connection today. Your rewards are kept; come back tomorrow.");
        this.sql.all(
          "INSERT INTO newcomers VALUES (?, ?, 1) ON CONFLICT(ip, day) DO UPDATE SET count = count + 1",
          ipHash,
          day,
        );
        s.registered = true;
      }
      let login = 0;
      if (s.loginDay < day) {
        s.loginDay = day;
        s.today += R.DAILY_LOGIN;
        login = this.mint(meta, account, R.DAILY_LOGIN, { why: "daily" });
      }
      const id = hashHex(
        `${address}:${this.now()}:${this.random()}:${meta.nextTx}`,
      ).slice(0, 24);
      s.session = { id, at: this.now(), sites: 0, kills: 0 };
      this.save(account);
      return { session: id, login, balance: account.balance };
    });
  }

  /** Credits what a player did since their last batch. */
  claim(address: string, input: ClaimBatch) {
    return this.write((meta) => {
      const account = this.find(address);
      const s = account?.state;
      if (!account || !s) return refuse("session", "Start a session first.");
      const result = {
        paid: 0,
        balance: account.balance,
        relics: [] as { relic: number; type: string; serial: number }[],
        decree: 0,
        today: s.today,
      };
      // A retry of a batch whose reply got lost must not pay twice.
      if (s.batches.includes(input.batch)) return result;
      if (!s.session || s.session.id !== input.session)
        return refuse("session", "This session has ended.");
      const session = s.session,
        seconds = (this.now() - session.at) / 1000,
        hour = R.hourOf(this.now());
      if (s.hourly?.hour !== hour)
        s.hourly = { hour, sites: 0, eyes: 0, rages: 0, kills: 0 };
      const hourly = s.hourly;

      const key = `${input.island}:${input.realm}`;
      const stored = this.sql.all<{ state: string }>(
        "SELECT state FROM islands WHERE address = ? AND island = ?",
        address,
        key,
      )[0];
      const island: { sites: number[]; eye?: 1; rage?: 1 } = stored
        ? JSON.parse(stored.state)
        : { sites: [] };
      const claimed = new Set(island.sites);
      const done = counters();
      let base = 0,
        bridges = 0;
      for (const [site, kind] of input.sites) {
        if (
          claimed.has(site) ||
          session.sites >= R.siteBudget(seconds) ||
          hourly.sites >= R.HOURLY.sites
        )
          continue;
        claimed.add(site);
        session.sites++;
        hourly.sites++;
        done.sites++;
        if (kind === "castle" || kind === "small-castle") done.castles++;
        if (kind === "town") done.towns++;
        if (kind === "bridge") bridges++;
        base += R.SITE_REWARD[kind];
      }
      const eye = input.eye && !island.eye && hourly.eyes < R.HOURLY.eyes,
        rage = input.rage && !island.rage && hourly.rages < R.HOURLY.rages;
      if (eye) {
        base += R.EYE_REWARD;
        hourly.eyes++;
      }
      if (rage) {
        base += R.RAGE_REWARD;
        hourly.rages++;
      }
      const room = Math.max(
        0,
        Math.min(
          R.killBudget(seconds) - session.kills,
          R.HOURLY.kills - hourly.kills,
        ),
      );
      done.monsters = Math.min(input.monsters, room);
      done.flies = Math.min(input.flies, room - done.monsters);
      done.hell = Math.min(input.hell, 3);
      done.rages = Number(rage);
      const kills = done.monsters + done.flies;
      base += R.killReward(done.monsters, done.flies, s.killsToday);
      s.killsToday += kills;
      session.kills += kills;
      hourly.kills += kills;
      const score = base;

      const firsts: string[] = [];
      const first = (id: string, happened: boolean | number) => {
        if (!happened || s.firsts.includes(id)) return;
        s.firsts.push(id);
        firsts.push(id);
        base += R.FIRST_REWARD;
      };
      first("castle", done.castles);
      first("town", done.towns);
      first("monster", done.monsters);
      first("eye", eye);
      first("rage", rage);
      first("hell", done.hell);

      const changedIsland = done.sites > 0 || eye || rage;
      const active = changedIsland || kills > 0 || done.hell > 0;
      s.today += base;
      s.batches = [...s.batches, input.batch].slice(-8);
      for (const k of Object.keys(done) as (keyof R.Counters)[]) {
        s.counters[k] += done[k];
        meta.totals[k] += done[k];
      }
      if (active)
        result.paid = this.mint(
          meta,
          account,
          base,
          {
            why: "play",
            island: input.island,
            realm: input.realm,
            castles: done.castles,
            towns: done.towns,
            bridges,
            sites: done.sites,
            monsters: done.monsters,
            flies: done.flies,
            eye,
            rage,
            hell: done.hell,
            firsts,
          },
          rage,
        );
      if (changedIsland) {
        island.sites = [...claimed];
        if (eye) island.eye = 1;
        if (rage) island.rage = 1;
        this.sql.all(
          "INSERT INTO islands VALUES (?, ?, ?) ON CONFLICT(address, island) DO UPDATE SET state = excluded.state",
          address,
          key,
          JSON.stringify(island),
        );
      }

      const week = R.weekOf(this.now());
      if (score > 0 && input.island === R.islandOfWeek(week))
        this.sql.all(
          "INSERT INTO weekly VALUES (?, ?, ?) ON CONFLICT(week, address) DO UPDATE SET score = score + excluded.score",
          week,
          address,
          score,
        );

      // Relics. The Hell Ticket is a certainty, so it skips the daily limit.
      if (firsts.includes("hell")) {
        const ticket = this.mintRelic(meta, account, "hell-ticket");
        if (ticket) result.relics.push(ticket);
      }
      if (active && result.paid > 0) {
        const monsters = done.monsters + s.toothCarry;
        s.toothCarry = monsters % 10;
        for (const type of rollDrops(
          {
            castles: done.castles,
            towns: done.towns,
            eye,
            rage,
            monsters,
            christmas: input.christmas,
          },
          this.random,
        )) {
          if (s.relicsToday >= R.RELICS_PER_DAY) break;
          const found = this.mintRelic(meta, account, type);
          if (!found) continue;
          s.relicsToday++;
          result.relics.push(found);
        }
      }

      // The Weekly Decree.
      const progress: Record<R.Metric, number> = {
        castles: done.castles,
        towns: done.towns,
        sites: done.sites,
        monsters: done.monsters,
        flies: done.flies,
        rage: Number(rage),
        hell: done.hell,
        bridges,
      };
      const decree = R.decreeOf(week);
      s.weekly[decree.metric] =
        (s.weekly[decree.metric] ?? 0) + progress[decree.metric];
      if (!s.decreeDone && s.weekly[decree.metric]! >= decree.goal) {
        s.decreeDone = true;
        s.counters.decrees++;
        meta.totals.decrees++;
        result.decree = this.mint(
          meta,
          account,
          R.DECREE_REWARD,
          { why: "decree", week, text: decree.text },
          true,
        );
        const seal = this.mintRelic(meta, account, "decree-seal");
        if (seal) result.relics.push(seal);
      }
      this.save(account);
      result.balance = account.balance;
      result.today = s.today;
      return result;
    });
  }

  // --- Coins ---------------------------------------------------------------

  transfer(auth: Auth, to: unknown, amount: unknown, nonce: unknown) {
    return this.write((meta) => {
      if (!Number.isSafeInteger(amount) || (amount as number) <= 0)
        refuse("amount", "Enter an amount to send.");
      const pips = amount as number,
        from = this.signer(auth, nonce),
        target = this.recipient(meta, to, from.address);
      this.pay(from, pips);
      target.balance += pips;
      this.save(from);
      this.save(target);
      return this.record(meta, "transfer", from.address, target.address, pips, 0, {}, auth);
    });
  }

  // --- Relics --------------------------------------------------------------

  relic(id: unknown): RelicRow | undefined {
    return Number.isSafeInteger(id)
      ? this.sql.all<RelicRow>("SELECT * FROM relics WHERE id = ?", id as number)[0]
      : undefined;
  }
  private owned(id: unknown, address: string): RelicRow {
    const relic = this.relic(id);
    return relic?.owner === address
      ? relic
      : refuse("owner", "You don't own that relic.");
  }
  private moveRelic(relic: RelicRow, to: Account, how: string) {
    const history = [
      ...JSON.parse(relic.history),
      [this.now(), to.address, how],
    ].slice(-50);
    this.sql.all(
      "UPDATE relics SET owner = ?, price = NULL, history = ? WHERE id = ?",
      to.address,
      JSON.stringify(history),
      relic.id,
    );
    this.seen(to, relic.type);
  }
  giftRelic(auth: Auth, id: unknown, to: unknown, nonce: unknown) {
    return this.write((meta) => {
      const from = this.signer(auth, nonce),
        relic = this.owned(id, from.address),
        target = this.recipient(meta, to, from.address);
      this.moveRelic(relic, target, "gift");
      this.save(from);
      this.save(target);
      return this.record(meta, "relic_gift", from.address, target.address, 0, 0, {
        relic: relic.id, type: relic.type, serial: relic.serial,
      }, auth);
    });
  }
  listRelic(auth: Auth, id: unknown, price: unknown, nonce: unknown) {
    return this.write((meta) => {
      if (!Number.isSafeInteger(price) || (price as number) < R.PIPS || (price as number) > R.CAP)
        refuse("amount", "The lowest price is 1 SPPC.");
      const seller = this.signer(auth, nonce),
        relic = this.owned(id, seller.address);
      this.sql.all("UPDATE relics SET price = ? WHERE id = ?", price as number, relic.id);
      this.save(seller);
      return this.record(meta, "relic_list", seller.address, null, 0, 0, {
        relic: relic.id, type: relic.type, serial: relic.serial, price,
      }, auth);
    });
  }
  unlistRelic(auth: Auth, id: unknown, nonce: unknown) {
    return this.write((meta) => {
      const seller = this.signer(auth, nonce),
        relic = this.owned(id, seller.address);
      if (relic.price === null) refuse("listing", "That relic isn't for sale.");
      this.sql.all("UPDATE relics SET price = NULL WHERE id = ?", relic.id);
      this.save(seller);
      return this.record(meta, "relic_unlist", seller.address, null, 0, 0, {
        relic: relic.id, type: relic.type, serial: relic.serial,
      }, auth);
    });
  }
  /** The buyer signs the price, so a listing can't change under them. */
  buyRelic(auth: Auth, id: unknown, price: unknown, nonce: unknown) {
    return this.write((meta) => {
      const buyer = this.signer(auth, nonce),
        relic = this.relic(id);
      if (!relic?.owner || relic.price === null || relic.price !== price)
        return refuse("listing", "That listing has changed or sold.");
      if (relic.owner === buyer.address)
        return refuse("listing", "That's your own listing.");
      const seller = this.find(relic.owner)!,
        fee = Math.ceil(relic.price * R.MARKET_FEE);
      this.pay(buyer, relic.price);
      seller.balance += relic.price - fee;
      this.burn(meta, fee);
      this.moveRelic(relic, buyer, "bought");
      this.save(buyer);
      this.save(seller);
      return this.record(meta, "relic_sale", buyer.address, seller.address, relic.price - fee, fee, {
        relic: relic.id, type: relic.type, serial: relic.serial,
      }, auth);
    });
  }
  /** Melts several relics of one kind into a better one. */
  forge(auth: Auth, type: unknown, ids: unknown, nonce: unknown) {
    return this.write((meta) => {
      const recipe = typeof type === "string" ? relicType(type)?.forge : undefined;
      if (!recipe) return refuse("forge", "That can't be forged.");
      if (!Array.isArray(ids) || ids.length !== recipe.count || new Set(ids).size !== ids.length)
        return refuse("forge", `That takes ${recipe.count} relics.`);
      const smith = this.signer(auth, nonce);
      for (const id of ids)
        if (this.owned(id, smith.address).type !== recipe.from)
          refuse("forge", "Those relics don't match the recipe.");
      for (const id of ids as number[])
        this.sql.all("UPDATE relics SET owner = NULL, price = NULL WHERE id = ?", id);
      meta.destroyed[recipe.from] = (meta.destroyed[recipe.from] ?? 0) + ids.length;
      const made = this.createRelic(meta, smith, type as string, "forged");
      if (!made) return refuse("forge", "No more of those can be made.");
      smith.state.counters.forged++;
      meta.totals.forged++;
      this.save(smith);
      return this.record(meta, "relic_forge", smith.address, null, 0, 0, { ...made, used: ids }, auth);
    });
  }

  // --- Postcards -----------------------------------------------------------

  postcard(id: unknown): PostcardRow | undefined {
    return Number.isSafeInteger(id)
      ? this.sql.all<PostcardRow>("SELECT * FROM postcards WHERE id = ?", id as number)[0]
      : undefined;
  }
  private visible(id: unknown): PostcardRow {
    const card = this.postcard(id);
    return card && (card.status === "ok" || card.status === "cleared")
      ? card
      : refuse("postcard", "That postcard isn't available.");
  }
  mintPostcard(
    auth: Auth,
    card: { image: string; ext: "webp" | "jpg"; data: Uint8Array; caption: string; island: string },
    nonce: unknown,
  ) {
    return this.write((meta) => {
      const author = this.signer(auth, nonce),
        s = author.state;
      if (s.postcardsToday >= R.POSTCARDS_PER_DAY)
        refuse("limit", `You can mint ${R.POSTCARDS_PER_DAY} postcards a day.`);
      if (meta.images >= R.MAX_POSTCARD_IMAGES)
        refuse("full", "The postcard album is full for now.");
      if (this.sql.all("SELECT id FROM postcards WHERE image = ?", card.image).length)
        refuse("postcard", "That photo is already a postcard.");
      this.pay(author, R.POSTCARD_FEE);
      this.burn(meta, R.POSTCARD_FEE);
      const id = meta.nextPostcard++;
      meta.images++;
      s.postcardsToday++;
      s.counters.postcards++;
      meta.totals.postcards++;
      this.sql.all(
        "INSERT INTO postcards VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'ok')",
        id, card.image, card.ext, author.address, author.address, card.caption, card.island, this.now(),
      );
      this.sql.all(
        "INSERT INTO images VALUES (?, ?, ?, ?)",
        card.image, card.ext, id, card.data,
      );
      this.save(author);
      // The caption itself stays off the chain, so it can be removed.
      const tx = this.record(meta, "postcard_mint", author.address, null, 0, R.POSTCARD_FEE, {
        postcard: id, image: card.image, caption: hashHex(card.caption), island: card.island,
      }, auth);
      return { ...tx, postcard: id };
    });
  }
  sendPostcard(auth: Auth, id: unknown, to: unknown, nonce: unknown) {
    return this.write((meta) => {
      const from = this.signer(auth, nonce),
        card = this.visible(id);
      if (card.owner !== from.address) refuse("owner", "You don't own that postcard.");
      const target = this.recipient(meta, to, from.address);
      this.sql.all("UPDATE postcards SET owner = ? WHERE id = ?", target.address, card.id);
      this.save(from);
      this.save(target);
      return this.record(meta, "postcard_send", from.address, target.address, 0, 0, { postcard: card.id }, auth);
    });
  }
  tipPostcard(auth: Auth, id: unknown, amount: unknown, nonce: unknown) {
    return this.write((meta) => {
      if (!Number.isSafeInteger(amount) || (amount as number) <= 0)
        refuse("amount", "Enter an amount to tip.");
      const from = this.signer(auth, nonce),
        card = this.visible(id),
        author = this.recipient(meta, card.author, from.address);
      this.pay(from, amount as number);
      author.balance += amount as number;
      this.sql.all("UPDATE postcards SET tips = tips + ? WHERE id = ?", amount as number, card.id);
      this.save(from);
      this.save(author);
      return this.record(meta, "postcard_tip", from.address, author.address, amount as number, 0, { postcard: card.id }, auth);
    });
  }
  /** Reports aren't on the chain; three hide a postcard until it is reviewed. */
  reportPostcard(address: string, id: unknown) {
    return this.sql.transaction(() => {
      const reporter = this.find(address);
      if (!reporter?.state.registered || !reporter.earned)
        refuse("unknown", "Earn some SPPC before reporting.");
      const card = this.visible(id);
      if (this.sql.all("SELECT 1 FROM reports WHERE postcard = ? AND reporter = ?", card.id, address).length)
        return { reported: true };
      this.sql.all("INSERT INTO reports VALUES (?, ?)", card.id, address);
      const hide = card.status === "ok" && card.reports + 1 >= R.REPORTS_TO_HIDE;
      this.sql.all(
        "UPDATE postcards SET reports = reports + 1, status = ? WHERE id = ?",
        hide ? "hidden" : card.status,
        card.id,
      );
      return { reported: true };
    });
  }
  /** Owner of the game only: removes a postcard for good, or clears it. */
  moderate(id: unknown, action: "remove" | "clear") {
    return this.write((meta) => {
      const card = this.postcard(id);
      if (!card || card.status === "removed")
        return refuse("postcard", "That postcard isn't available.");
      if (action === "clear")
        this.sql.all("UPDATE postcards SET status = 'cleared' WHERE id = ?", card.id);
      else {
        this.sql.all("UPDATE postcards SET status = 'removed', caption = '' WHERE id = ?", card.id);
        this.sql.all("DELETE FROM images WHERE hash = ?", card.image);
        meta.images--;
      }
      return this.record(meta, "moderate", null, null, 0, 0, { postcard: card.id, action });
    });
  }
  reported() {
    return this.sql
      .all<PostcardRow>("SELECT * FROM postcards WHERE reports > 0 AND status IN ('ok', 'hidden') ORDER BY reports DESC LIMIT 100")
      .map((c) => this.cardView(c));
  }
  image(hash: string, admin = false): { ext: string; data: Uint8Array } | undefined {
    const row = this.sql.all<{ type: string; data: ArrayBuffer | Uint8Array; status: string }>(
      "SELECT images.type, images.data, postcards.status FROM images JOIN postcards ON postcards.id = images.postcard WHERE images.hash = ?",
      hash,
    )[0];
    if (!row || (row.status === "hidden" && !admin)) return undefined;
    return { ext: row.type, data: new Uint8Array(row.data) };
  }

  // --- Blocks --------------------------------------------------------------

  hasPending() {
    const meta = this.meta();
    return meta.pending < meta.nextTx;
  }
  /** Seals waiting transactions into the next block. */
  seal(): Block | undefined {
    if (!this.hasPending()) return undefined;
    return this.write((meta) => {
      const hashes = this.sql
        .all<{ hash: string }>("SELECT hash FROM txs WHERE id >= ? ORDER BY id", meta.pending)
        .map((t) => t.hash);
      const body = {
        height: meta.height + 1,
        prev: meta.lastHash,
        root: merkleRoot(hashes),
        time: this.now(),
        first: meta.pending,
        count: hashes.length,
      };
      const block = { ...body, hash: blockHash(body) };
      this.sql.all("INSERT INTO blocks VALUES (?, ?)", block.height, JSON.stringify(block));
      meta.height = block.height;
      meta.lastHash = block.hash;
      meta.pending = meta.nextTx;
      return block;
    });
  }

  // --- Reading -------------------------------------------------------------

  private rankings() {
    const now = this.now();
    if (this.boards && now - this.boards.at < 300_000) return this.boards;
    const rows = this.sql.all<{ address: string; balance: number; earned: number }>(
      "SELECT address, balance, earned FROM accounts",
    );
    const order = (field: "balance" | "earned") =>
      rows
        .filter((r) => r[field] > 0)
        .sort((a, b) => b[field] - a[field] || (a.address < b.address ? -1 : 1))
        .map((r) => r.address);
    const lifetime = order("earned"),
      balance = order("balance");
    const ranks = (list: string[]) => new Map(list.map((a, i) => [a, i + 1]));
    return (this.boards = {
      at: now,
      lifetime,
      balance,
      ranks: { lifetime: ranks(lifetime), balance: ranks(balance) },
    });
  }
  leaderboard(by: "lifetime" | "balance") {
    return this.rankings()
      [by].slice(0, 50)
      .map((address, i) => {
        const a = this.find(address)!;
        return {
          rank: i + 1,
          address,
          name: nameOf(address),
          amount: by === "lifetime" ? a.earned : a.balance,
          badges: R.badgesOf(a.state.counters).map((b) => b.name),
          relics: this.sql.all<{ n: number }>("SELECT count(*) AS n FROM relics WHERE owner = ?", address)[0].n,
        };
      });
  }
  account(address: string) {
    const a = this.find(address),
      ranks = this.rankings().ranks;
    const txs = [
      ...this.sql.all<{ id: number; json: string }>("SELECT id, json FROM txs WHERE sender = ? ORDER BY id DESC LIMIT 30", address),
      ...this.sql.all<{ id: number; json: string }>("SELECT id, json FROM txs WHERE recipient = ? ORDER BY id DESC LIMIT 30", address),
    ];
    const week = R.weekOf(this.now());
    return {
      address,
      name: nameOf(address),
      balance: a?.balance ?? 0,
      earned: a?.earned ?? 0,
      nonce: a?.nonce ?? 0,
      today: a?.state.today ?? 0,
      ranks: {
        lifetime: ranks.lifetime.get(address) ?? null,
        balance: ranks.balance.get(address) ?? null,
      },
      badges: a ? R.badgesOf(a.state.counters) : [],
      decree: {
        progress: a?.state.weekly[R.decreeOf(week).metric] ?? 0,
        done: a?.state.decreeDone ?? false,
      },
      relics: this.sql
        .all<RelicRow>("SELECT * FROM relics WHERE owner = ? ORDER BY id DESC LIMIT 500", address)
        .map(relicView),
      postcards: this.sql
        .all<PostcardRow>("SELECT * FROM postcards WHERE owner = ? AND status IN ('ok', 'cleared') ORDER BY id DESC LIMIT 100", address)
        .map((c) => this.cardView(c)),
      history: [...new Map(txs.map((t) => [t.id, t.json])).entries()]
        .sort((x, y) => y[0] - x[0])
        .slice(0, 30)
        .map(([, json]) => slim(JSON.parse(json))),
    };
  }
  cardView(c: PostcardRow) {
    return {
      id: c.id,
      image: c.status === "removed" ? null : `${c.image}.${c.ext}`,
      author: c.author,
      authorName: nameOf(c.author),
      owner: c.owner,
      ownerName: nameOf(c.owner),
      caption: c.caption,
      island: c.island,
      created: c.created,
      tips: c.tips,
      reports: c.reports,
      status: c.status,
    };
  }
  gallery(sort: "new" | "top" | "week") {
    const since = sort === "week" ? R.weekStart(R.weekOf(this.now())) : 0;
    const island = sort === "week" ? R.islandOfWeek(R.weekOf(this.now())) : null;
    return this.sql
      .all<PostcardRow>(
        `SELECT * FROM postcards WHERE status IN ('ok', 'cleared') AND created >= ? AND (? IS NULL OR island = ?) ORDER BY ${
          sort === "new" ? "id DESC" : "tips DESC, id DESC"
        } LIMIT 48`,
        since,
        island,
        island,
      )
      .map((c) => this.cardView(c));
  }
  market() {
    return this.sql
      .all<RelicRow>("SELECT * FROM relics WHERE price IS NOT NULL ORDER BY price LIMIT 100")
      .map(relicView);
  }
  relicView(id: unknown) {
    const relic = this.relic(id);
    return (
      relic && {
        ...relicView(relic),
        history: (JSON.parse(relic.history) as [number, string, string][]).map(
          ([time, address, how]) => ({ time, address, name: nameOf(address), how }),
        ),
      }
    );
  }
  weekly() {
    const week = R.weekOf(this.now());
    return {
      week,
      ends: R.weekStart(week + 1),
      island: R.islandOfWeek(week),
      decree: { ...R.decreeOf(week), reward: R.DECREE_REWARD },
      scores: this.sql
        .all<{ address: string; score: number }>("SELECT address, score FROM weekly WHERE week = ? ORDER BY score DESC, address LIMIT 25", week)
        .map((r) => ({ ...r, name: nameOf(r.address) })),
    };
  }
  stats() {
    const m = this.meta();
    return {
      height: m.height,
      transactions: m.nextTx - 1,
      wallets: m.wallets,
      circulating: m.circulating,
      minted: m.minted,
      burned: m.burned,
      cap: R.CAP,
      halvings: m.halvings,
      nextHalving: R.halvingAt(m.halvings + 1),
      totals: m.totals,
      relics: RELICS.map((r) => {
        const minted = m.serials[this.supplyKey(r.id)] ?? 0;
        return { type: r.id, minted, destroyed: m.destroyed[r.id] ?? 0 };
      }),
      feed: this.sql
        .all<{ json: string }>("SELECT json FROM txs WHERE notable = 1 ORDER BY id DESC LIMIT 20")
        .map((t) => slim(JSON.parse(t.json))),
    };
  }
  blocks(before = Infinity) {
    const top = Math.min(this.meta().height, before - 1);
    return {
      blocks: this.sql
        .all<{ json: string }>("SELECT json FROM blocks WHERE height <= ? ORDER BY height DESC LIMIT 25", top)
        .map((b) => JSON.parse(b.json) as Block),
    };
  }
  /** Sealed blocks with full transactions, for verification. */
  chain(from: number) {
    const blocks: Block[] = [];
    let count = 0;
    for (const row of this.sql.all<{ json: string }>("SELECT json FROM blocks WHERE height >= ? ORDER BY height LIMIT 50", from)) {
      const block = JSON.parse(row.json) as Block;
      if (blocks.length && count + block.count > 1000) break;
      blocks.push(block);
      count += block.count;
    }
    const txs = blocks.length
      ? this.sql
          .all<{ json: string }>("SELECT json FROM txs WHERE id >= ? AND id < ? ORDER BY id", blocks[0].first, blocks[0].first + count)
          .map((t) => JSON.parse(t.json) as Tx)
      : [];
    return { blocks, txs, height: this.meta().height };
  }
  block(height: number) {
    const part = this.chain(height);
    const block = part.blocks[0];
    return block?.height === height
      ? { block, txs: part.txs.slice(0, block.count) }
      : undefined;
  }
  tx(key: string) {
    const row = this.sql.all<{ json: string; block: number }>(
      /^\d{1,12}$/.test(key)
        ? "SELECT json, block FROM txs WHERE id = ?"
        : "SELECT json, block FROM txs WHERE hash = ?",
      /^\d{1,12}$/.test(key) ? Number(key) : key,
    )[0];
    return row && { ...(JSON.parse(row.json) as Tx), block: row.block, sealed: row.block <= this.meta().height };
  }
}
function relicView(r: RelicRow) {
  return {
    id: r.id,
    type: r.type,
    serial: r.serial,
    owner: r.owner,
    ownerName: r.owner ? nameOf(r.owner) : null,
    price: r.price,
    minted: r.minted,
  };
}
/** A transaction without its signature, plus the names of the people in it. */
function slim(tx: Tx) {
  const { auth: _, ...rest } = tx;
  return {
    ...rest,
    fromName: tx.from && nameOf(tx.from),
    toName: tx.to && nameOf(tx.to),
  };
}
export type AccountView = ReturnType<Ledger["account"]>;
export type StatsView = ReturnType<Ledger["stats"]>;
export type WeeklyView = ReturnType<Ledger["weekly"]>;
export type CardView = ReturnType<Ledger["cardView"]>;
export type RelicView = ReturnType<typeof relicView>;
export type RankView = ReturnType<Ledger["leaderboard"]>[number];
export type SlimTx = ReturnType<typeof slim>;
export type ClaimResult = ReturnType<Ledger["claim"]>;
