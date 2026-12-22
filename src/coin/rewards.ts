import type { AchievementMessage } from "../types";
import type { ClaimResult, CoinError } from "./api";
import { dayOf, type SiteKind } from "./core/rules";

/** How often play is turned into coins while flying. */
export const CLAIM_INTERVAL_MS = 180_000;
const KEY = "sppc-queue-v1";
/** What the server takes in one batch. */
const MAX_SITES = 200,
  MAX_KILLS = 5000;

export interface Batch {
  batch: string;
  island: string;
  realm: "surface" | "hell";
  sites: [number, SiteKind][];
  eye: boolean;
  rage: boolean;
  monsters: number;
  flies: number;
  hell: number;
  christmas: boolean;
}
export interface RewardsHost {
  post<T>(path: string, body: object): Promise<T>;
  now?: () => number;
  storage?: Pick<Storage, "getItem" | "setItem">;
  /** A batch was paid. */
  paid(result: ClaimResult): void;
  /** A session opened; `login` is today's login reward, if it was just paid. */
  opened(session: { login: number; balance: number }): void;
  /** The coin server was reached, or not. */
  online(online: boolean): void;
  /** The server answered but won't pay for now, and why. */
  refused(reason: string): void;
}

/**
 * Turns what happens in flight into claims. Batches wait in storage until the
 * server confirms them, so an outage or a closed tab loses nothing, and each
 * has an id, so a retry is never paid twice.
 */
export class Rewards {
  private open?: Batch;
  /** Sent or ready to send; never changed again. */
  private outbox: Batch[] = [];
  private session?: string;
  private sessionDay = 0;
  /** Send the open batch too, once older ones are through. */
  private backlog = false;
  private sending?: Promise<void>;
  private lastFlush: number;
  constructor(private host: RewardsHost) {
    this.lastFlush = this.now();
    try {
      const saved = JSON.parse(host.storage?.getItem(KEY) ?? "[]");
      if (Array.isArray(saved)) this.outbox = saved;
    } catch {
      // Blocked or damaged storage: start empty.
    }
  }
  private now() {
    return this.host.now?.() ?? Date.now();
  }
  private persist() {
    try {
      this.host.storage?.setItem(
        KEY,
        JSON.stringify(this.open ? [...this.outbox, this.open] : this.outbox),
      );
    } catch {
      // Rewards then last only as long as the page.
    }
  }
  private seal() {
    if (this.open) this.outbox.push(this.open);
    this.open = undefined;
  }
  /** The batch being filled for this place, starting one if needed. */
  private at(island: string, realm: "surface" | "hell", christmas: boolean) {
    const b = this.open;
    if (
      b &&
      (b.island !== island ||
        b.realm !== realm ||
        b.sites.length >= MAX_SITES ||
        b.monsters + b.flies >= MAX_KILLS)
    )
      this.seal();
    return (this.open ??= {
      batch: crypto.randomUUID(),
      island,
      realm,
      sites: [],
      eye: false,
      rage: false,
      monsters: 0,
      flies: 0,
      hell: 0,
      christmas,
    });
  }
  record(
    event: AchievementMessage | { kind: "hell" },
    island: string,
    realm: "surface" | "hell",
    christmas: boolean,
  ) {
    const b = this.at(island, realm, christmas);
    if (event.kind === "site") b.sites.push([event.site, event.siteKind]);
    else if (event.kind === "eye" || event.kind === "rage") b[event.kind] = true;
    else if (event.kind === "monster") b.monsters++;
    else if (event.kind === "fly") b.flies++;
    else b.hell++;
    // A nuke can defeat a hundred monsters at once: store the rare things now
    // and leave kills for the next flush.
    if (event.kind !== "monster" && event.kind !== "fly") this.persist();
  }
  /** Called when a flight starts; opens the day's first session. */
  async start() {
    if (this.session && this.sessionDay === dayOf(this.now())) return;
    await this.send();
  }
  /** Called often while flying; sends about every three minutes. */
  tick() {
    if (this.now() - this.lastFlush >= CLAIM_INTERVAL_MS) void this.flush();
  }
  /** Sends everything earned so far. */
  flush(): Promise<void> {
    this.lastFlush = this.now();
    // While the server is away, keep adding to one batch instead of queueing
    // a new one each time.
    if (this.outbox.length) this.backlog = !!this.open;
    else this.seal();
    this.persist();
    return this.outbox.length ? this.send() : Promise.resolve();
  }
  get waiting() {
    return this.outbox.length > 0 || !!this.open;
  }
  /** Forgets the session, after switching to another wallet. */
  switchWallet() {
    this.session = undefined;
  }
  private send(): Promise<void> {
    return (this.sending ??= this.deliver().finally(
      () => (this.sending = undefined),
    ));
  }
  private async openSession() {
    const day = dayOf(this.now());
    const s = await this.host.post<{
      session: string;
      login: number;
      balance: number;
    }>("/api/session", {});
    this.session = s.session;
    this.sessionDay = day;
    this.host.opened(s);
  }
  private async deliver() {
    try {
      if (!this.session || this.sessionDay !== dayOf(this.now()))
        await this.openSession();
      let reopened = false;
      while (this.outbox.length) {
        const batch = this.outbox[0];
        try {
          const result = await this.host.post<ClaimResult>("/api/claim", {
            ...batch,
            session: this.session,
          });
          this.outbox.shift();
          if (!this.outbox.length && this.backlog) {
            this.backlog = false;
            this.seal();
          }
          this.persist();
          this.host.paid(result);
        } catch (error) {
          const code = (error as CoinError).code;
          if (code === "session" && !reopened) {
            // Another tab or device took over; take it back once.
            reopened = true;
            await this.openSession();
          } else if (code === "request") {
            // The server will never accept this one, so don't block the rest.
            this.outbox.shift();
            this.persist();
          } else throw error;
        }
      }
      this.host.online(true);
    } catch (error) {
      if ((error as CoinError).code === "offline") this.host.online(false);
      else this.host.refused((error as Error).message);
    }
  }
}
