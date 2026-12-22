import { christmas } from "../christmas";
import type { AchievementMessage } from "../types";
import { act, post, type AccountView, type ClaimResult, type CoinError } from "./api";
import { coins, h } from "./dom";
import { hashHex, toBase64 } from "./core/encoding";
import { relicLabel, type RelicSlot } from "./core/relics";
import { CAPTION_LENGTH, formatCoins, type SiteKind } from "./core/rules";
import { postcardImage } from "./postcard-image";
import { Rewards } from "./rewards";
import { loadWorn, saveWorn, stillOwned, type Worn } from "./worn";
import { openWallet, type Wallet } from "./wallet";

const LEVELED: Record<SiteKind, string> = {
  castle: "Grand castle leveled",
  "small-castle": "Castle leveled",
  town: "Town leveled",
  hamlet: "Hamlet leveled",
  bridge: "Bridge down",
  other: "Site leveled",
};
export interface CoinHost {
  $: <T extends HTMLElement = HTMLElement>(id: string) => T;
  /** Code of the current island, and which side of the toilet we are on. */
  place(): { island: string; realm: "surface" | "hell" } | undefined;
  wear(worn: Worn): void;
}

/** The game's side of SPPC: wallet, rewards, the flight HUD and worn relics. */
export class Coin {
  private opening?: Promise<Wallet>;
  /** The wallet, once it is open. */
  known?: Wallet;
  worn: Worn = loadWorn();
  /** Why rewards are on hold, if the server refused them. */
  problem = "";
  private rewards: Rewards;
  private flying = false;
  constructor(private host: CoinHost) {
    this.rewards = new Rewards({
      storage: safeStorage(),
      post: (path, body) => this.post(path, body),
      opened: ({ login, balance }) => {
        this.balance(balance);
        if (login) this.toast("Daily login", login);
      },
      paid: (result) => this.paid(result),
      refused: (reason) => (this.problem = reason),
      online: (online) => {
        if (online) this.problem = "";
        const chip = host.$("coinStatus");
        chip.classList.toggle("offline", !online);
        chip.title = online ? "" : "The coin server is offline. Rewards are kept.";
      },
    });
    setInterval(() => {
      if (this.flying) this.rewards.tick();
    }, 5000);
  }
  wallet(): Promise<Wallet> {
    return (this.opening ??= openWallet().then(
      (w) => (this.known = w),
      (error) => {
        this.opening = undefined;
        throw error;
      },
    ));
  }
  replace(wallet: Wallet) {
    this.known = wallet;
    this.opening = Promise.resolve(wallet);
    this.rewards.switchWallet();
  }
  async post<T>(path: string, body: object, extra?: object) {
    return post<T>(await this.wallet(), path, body, extra);
  }
  async act<T>(path: string, body: object, extra?: object) {
    return act<T>(await this.wallet(), path, body, extra);
  }

  // --- Playing -------------------------------------------------------------

  start() {
    this.flying = true;
    void this.rewards.start();
  }
  pause() {
    if (!this.flying) return;
    this.flying = false;
    void this.rewards.flush();
  }
  record(event: AchievementMessage | { kind: "hell" }) {
    const place = this.host.place();
    if (!place) return;
    this.rewards.record(event, place.island, place.realm, christmas());
    if (event.kind === "site") this.toast(LEVELED[event.siteKind]);
    if (event.kind === "eye") this.toast("God's eye shattered");
    if (event.kind === "rage") this.toast("Pineapple God angered");
  }
  private paid(result: ClaimResult) {
    this.balance(result.balance);
    if (result.paid) this.toast("Wages", result.paid);
    if (result.decree) this.toast("Decree fulfilled", result.decree);
    for (const r of result.relics) this.toast(`Relic found: ${relicLabel(r)}`, 0, true);
    if (result.capped && !result.paid) this.toast("Daily limit reached. More tomorrow.");
  }
  private balance(pips: number) {
    this.host.$("coinStatus").hidden = false;
    this.host.$("coinBalance").textContent = formatCoins(pips);
  }
  private toast(text: string, pips = 0, big = false) {
    // Without a reachable server there is nothing to promise.
    if (this.host.$("coinStatus").hidden) return;
    const feed = this.host.$("coinFeed");
    const line = h("div", { className: big ? "coin-toast big" : "coin-toast" },
      h("span", {}, text),
      pips ? h("strong", {}, `+${coins(pips)}`) : null,
    );
    feed.append(line);
    while (feed.children.length > 5) feed.firstElementChild!.remove();
    setTimeout(() => line.remove(), big ? 7000 : 3600);
  }

  // --- Relics and postcards ------------------------------------------------

  /** Fresh account details arrived: update the HUD and what may be worn. */
  update(account: AccountView) {
    this.balance(account.balance);
    const kept = stillOwned(this.worn, new Set(account.relics.map((r) => r.type)));
    if (Object.keys(kept).length !== Object.keys(this.worn).length) this.setWorn(kept);
  }
  wear(slot: RelicSlot, type?: string) {
    const worn = { ...this.worn };
    if (type) worn[slot] = type;
    else delete worn[slot];
    this.setWorn(worn);
  }
  private setWorn(worn: Worn) {
    this.worn = worn;
    saveWorn(worn);
    this.host.wear(worn);
  }
  /** Turns a photo into a postcard; returns what to tell the player. */
  async mintPostcard(photo: Blob, caption: string): Promise<string> {
    const place = this.host.place();
    if (!place) throw Error("The island is still loading.");
    const text = [...caption.trim()].slice(0, CAPTION_LENGTH).join("");
    const data = new Uint8Array(await (await postcardImage(photo)).arrayBuffer());
    // Unsent wages may be what pays for it.
    if (this.rewards.waiting) await this.rewards.flush();
    const { postcard } = await this.act<{ postcard: number }>(
      "/api/postcard",
      { image: hashHex(data), caption: hashHex(text), island: place.island },
      { image: toBase64(data), caption: text },
    );
    return `Postcard #${postcard} minted. Find it under Menu → Coin.`;
  }
}
function safeStorage() {
  try {
    return localStorage;
  } catch {
    return undefined;
  }
}
export const coinMessage = (error: unknown) =>
  (error as CoinError).message || "Something went wrong.";
