import type { Coin } from "./coin";
import {
  CoinError,
  get,
  type AccountView,
  type CardView,
  type RankView,
  type RelicView,
  type StatsView,
  type WeeklyView,
} from "./api";
import { coins, h, person, postcardView, relicCard, txList } from "./dom";
import { RELICS, relicLabel, relicType, type RelicSlot } from "./core/relics";
import { DAILY_CAP, MARKET_FEE, PIPS, formatCoins, parseCoins } from "./core/rules";
import { restoreWallet } from "./wallet";

const VIEWS = {
  wallet: "Wallet",
  week: "This week",
  ranks: "Rankings",
  relics: "Relics",
  market: "Market",
  postcards: "Postcards",
} as const;
type View = keyof typeof VIEWS;
const SLOT_NAMES: Record<RelicSlot, string> = {
  jet: "the jet",
  truck: "the truck",
  god: "the Pineapple God",
};

/** The menu's Coin page. Nothing is fetched until it is opened. */
export class CoinTab {
  private view: View = "wallet";
  private account?: AccountView;
  private body = h("div", { className: "coin-body" });
  private notice = h("p", { className: "coin-notice", aria: { role: "status" } });
  private tabs = new Map<View, HTMLButtonElement>();
  private by: "lifetime" | "balance" = "lifetime";
  private gallery: "new" | "top" | "week" = "new";
  private drawing = 0;
  constructor(
    root: HTMLElement,
    private coin: Coin,
    private playIsland: (code: string) => void,
  ) {
    const nav = h("div", { className: "coin-tabs", aria: { role: "group", label: "Coin pages" } });
    for (const [id, name] of Object.entries(VIEWS) as [View, string][]) {
      const button = h("button", { type: "button", onclick: () => void this.show(id) }, name);
      this.tabs.set(id, button);
      nav.append(button);
    }
    root.replaceChildren(
      h("div", { className: "coin-heading" },
        h("h2", {}, "Sweet Pickled Pineapple Coin"),
        h("a", { href: "/chain.html", className: "coin-link" }, "Block explorer"),
      ),
      h("p", { className: "coin-lede" },
        "Earned by wrecking islands. It can't be bought, sold or cashed out for real money.",
      ),
      nav,
      this.notice,
      this.body,
    );
  }

  say(text: string, bad = false) {
    this.notice.textContent = text;
    this.notice.classList.toggle("bad", bad);
  }
  /** Runs a player's action, then shows the result. */
  private async run(button: HTMLButtonElement | undefined, done: string, work: () => Promise<unknown>) {
    if (button) button.disabled = true;
    this.say("Working…");
    try {
      await work();
      await this.show(this.view, true);
      this.say(done);
    } catch (error) {
      this.say(error instanceof Error ? error.message : String(error), true);
    } finally {
      if (button) button.disabled = false;
    }
  }
  async open() {
    this.say("");
    await this.show(this.view);
  }
  private async show(view: View, quiet = false) {
    this.view = view;
    const drawing = ++this.drawing;
    for (const [id, tab] of this.tabs)
      tab.setAttribute("aria-pressed", String(id === view));
    if (!quiet) {
      this.say("");
      this.body.replaceChildren(h("p", { className: "coin-empty" }, "Loading…"));
    }
    let content: Node[];
    try {
      const wallet = await this.coin.wallet();
      this.account = await get<AccountView>(`/api/account/${wallet.address}`);
      this.coin.update(this.account);
      content = await this[view]();
    } catch (error) {
      const code = error instanceof CoinError ? error.code : "wallet";
      content = [
        h("p", { className: "coin-empty" },
          code === "offline"
            ? "The coin server is offline. Rewards you earn are kept and sent later."
            : code === "wallet"
              ? "This browser can't hold a coin wallet. The rest of the game is unaffected."
              : (error as Error).message,
        ),
        // The key is on this device, so it can be backed up even offline.
        ...(this.coin.known ? [this.backupBox()] : []),
      ];
      if (code !== "offline") console.warn("Coin page", error);
    }
    if (drawing !== this.drawing) return;
    this.body.replaceChildren(...content);
    if (this.coin.problem && !quiet) this.say(this.coin.problem, true);
  }

  private async wallet(): Promise<Node[]> {
    const a = this.account!;
    const to = h("input", { placeholder: "sppc1…", autocomplete: "off", spellcheck: false, required: true });
    const amount = h("input", { inputMode: "decimal", placeholder: "0", autocomplete: "off", required: true });
    const send = h("button", { className: "secondary", type: "submit" }, "Send");
    return [
      h("div", { className: "coin-card" },
        h("div", {},
          h("strong", { className: "coin-name" }, a.name),
          h("div", { className: "coin-badges" },
            ...a.badges.map((b) => h("span", { title: b.detail }, b.name)),
          ),
          h("code", { className: "coin-full-address" }, a.address),
          h("button", {
            type: "button", className: "secondary",
            onclick: () => void this.copy(a.address, "Address copied."),
          }, "Copy address"),
        ),
        h("dl", { className: "coin-figures" },
          h("div", {}, h("dt", {}, "Balance"), h("dd", {}, coins(a.balance))),
          h("div", {}, h("dt", {}, "Earned in total"), h("dd", {}, coins(a.earned))),
          h("div", {},
            h("dt", {}, "Today"),
            h("dd", {}, `${formatCoins(a.today)} of ${formatCoins(DAILY_CAP)}`),
          ),
          h("div", {},
            h("dt", {}, "Rank"),
            h("dd", {}, a.ranks.lifetime ? `#${a.ranks.lifetime}` : "Unranked"),
          ),
        ),
      ),
      h("section", {},
        h("h3", {}, "Send coins"),
        h("form", {
          className: "coin-form",
          onsubmit: (e: SubmitEvent) => {
            e.preventDefault();
            const pips = parseCoins(amount.value);
            if (!pips) return this.say("Enter an amount, such as 2.5.", true);
            void this.run(send, `Sent ${coins(pips)}.`, () =>
              this.coin.act("/api/transfer", { to: to.value.trim(), amount: pips }),
            );
          },
        }, h("label", {}, "To", to), h("label", { className: "narrow" }, "SPPC", amount), send),
        h("p", { className: "coin-hint" }, "Sends are final. Nobody can reverse them."),
      ),
      this.backupBox(),
      h("section", {}, h("h3", {}, "History"), txList(a.history, "Nothing yet. Go and level something.")),
    ];
  }
  private backupBox() {
    const restore = h("input", {
      placeholder: "sppc-backup-1:…", autocomplete: "off", spellcheck: false, required: true,
    });
    const file = h("input", { type: "file", accept: ".txt,text/plain", className: "sr-only" });
    file.onchange = async () => {
      restore.value = (await file.files?.[0]?.text())?.match(/sppc-backup-1:\S+/)?.[0] ?? "";
      if (!restore.value) this.say("That file has no SPPC backup in it.", true);
    };
    return h("section", {},
      h("h3", {}, "Backup"),
      h("p", { className: "coin-hint" },
        "Your wallet is a key stored in this browser. If you clear your browser data without a backup, it's gone for good. Anyone who has the backup can spend your coins.",
      ),
      h("div", { className: "coin-actions" },
        h("button", {
          type: "button", className: "secondary",
          onclick: () => void this.coin.wallet().then((w) => this.copy(w.backup(), "Backup copied. Keep it somewhere private.")),
        }, "Copy backup"),
        h("button", {
          type: "button", className: "secondary",
          onclick: () => void this.coin.wallet().then((w) => {
            const url = URL.createObjectURL(new Blob([`Pineapple Siege wallet: ${w.name}\n${w.address}\n\nKeep this private. Restore it from the Coin menu.\n${w.backup()}\n`], { type: "text/plain" }));
            h("a", { href: url, download: "pineapple-siege-wallet.txt" }).click();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            this.say("Backup saved. Keep it somewhere private.");
          }),
        }, "Download backup"),
      ),
      h("details", {},
        h("summary", {}, "Restore a wallet"),
        h("form", {
          className: "coin-form",
          onsubmit: (e: SubmitEvent) => {
            e.preventDefault();
            if (!confirm("Replace the wallet in this browser? Without a backup of it, its coins are lost."))
              return;
            void this.run(undefined, "Wallet restored.", async () =>
              this.coin.replace(await restoreWallet(restore.value)),
            );
          },
        },
          h("label", {}, "Backup text", restore),
          h("button", { type: "button", className: "secondary", onclick: () => file.click() }, "Open file"),
          file,
          h("button", { type: "submit", className: "secondary" }, "Restore"),
        ),
      ),
    );
  }
  private async copy(text: string, done: string) {
    try {
      await navigator.clipboard.writeText(text);
      this.say(done);
    } catch {
      this.say("This browser blocked copying. Download the backup instead, or select the address.", true);
    }
  }

  private async week(): Promise<Node[]> {
    const [w, stats] = await Promise.all([
      get<WeeklyView>("/api/weekly"),
      get<StatsView>("/api/stats"),
    ]);
    const { progress, done } = this.account!.decree,
      days = Math.max(1, Math.ceil((w.ends - Date.now()) / 86_400_000));
    return [
      h("section", { className: "decree" },
        h("h3", {}, "The God's Weekly Decree"),
        h("p", { className: "decree-text" }, `${w.decree.text}.`),
        h("progress", { max: w.decree.goal, value: Math.min(progress, w.decree.goal), aria: { label: "Decree progress" } }),
        h("p", { className: "coin-hint" },
          done
            ? "Fulfilled. The God is, for now, content."
            : `${progress} of ${w.decree.goal}. Pays ${coins(Math.floor(w.decree.reward / 2 ** stats.halvings))} and a Seal of the Decree. ${days} ${days === 1 ? "day" : "days"} left.`,
        ),
      ),
      h("section", {},
        h("h3", {}, "Island of the Week"),
        h("p", {}, `Everyone wrecks the same island this week: ${w.island}. The highest score leads.`),
        h("div", { className: "coin-actions" },
          h("button", { type: "button", className: "secondary", onclick: () => this.playIsland(w.island) }, "Play this island"),
        ),
        w.scores.length
          ? h("ol", { className: "coin-list coin-ranks" },
              ...w.scores.map((s) => h("li", {}, person(s.address, s.name), h("strong", {}, formatCoins(s.score)))),
            )
          : h("p", { className: "coin-empty" }, "No scores yet this week."),
      ),
      h("section", {}, h("h3", {}, "Around the world"),
        h("p", { className: "coin-hint" }, totalsLine(stats)),
        txList(stats.feed, "Nothing notable has happened yet."),
      ),
    ];
  }

  private async ranks(): Promise<Node[]> {
    const rows = await get<RankView[]>(`/api/leaderboard?by=${this.by}`),
      me = this.account!;
    const mine = me.ranks[this.by];
    return [
      h("div", { className: "coin-actions" },
        ...(["lifetime", "balance"] as const).map((by) =>
          h("button", {
            type: "button", className: "secondary",
            aria: { pressed: String(by === this.by) },
            onclick: () => { this.by = by; void this.show("ranks"); },
          }, by === "lifetime" ? "Most earned" : "Biggest balance"),
        ),
      ),
      rows.length
        ? h("ol", { className: "coin-list coin-ranks" },
            ...rows.map((r) =>
              h("li", { className: r.address === me.address ? "me" : "" },
                h("span", {}, person(r.address, r.name),
                  h("small", {}, [
                    ...r.badges.slice(0, 3),
                    r.relics ? `${r.relics} ${r.relics === 1 ? "relic" : "relics"}` : "",
                  ].filter(Boolean).join(" · ")),
                ),
                h("strong", {}, formatCoins(r.amount)),
              ),
            ),
          )
        : h("p", { className: "coin-empty" }, "Nobody has earned anything yet."),
      h("p", { className: "coin-hint" },
        `${mine ? `You are #${mine}. ` : ""}Rankings refresh about every 5 minutes.`,
      ),
    ];
  }

  private ask(question: string): string | null {
    const answer = prompt(question)?.trim();
    return answer || null;
  }
  private relics(): Node[] {
    const owned = this.account!.relics,
      worn = this.coin.worn;
    const cards = owned.map((r) => {
      const slot = relicType(r.type)?.slot;
      const on = slot && worn[slot] === r.type;
      return relicCard(r,
        slot && h("button", {
          type: "button",
          onclick: () => {
            this.coin.wear(slot, on ? undefined : r.type);
            void this.show("relics", true);
            this.say(on ? "Taken off." : `Now showing on ${SLOT_NAMES[slot]}.`);
          },
        }, on ? "Take off" : "Wear"),
        r.price === null
          ? h("button", {
              type: "button",
              onclick: (e) => {
                const price = parseCoins(this.ask(`Price in SPPC? ${MARKET_FEE * 100}% of it is burned when it sells.`) ?? "");
                if (!price || price < PIPS) return this.say("The lowest price is 1 SPPC.", true);
                void this.run(e.currentTarget as HTMLButtonElement, "Listed on the market.", () =>
                  this.coin.act("/api/relic/list", { relic: r.id, price }));
              },
            }, "Sell")
          : h("button", {
              type: "button",
              onclick: (e) => void this.run(e.currentTarget as HTMLButtonElement, "Taken off the market.", () =>
                this.coin.act("/api/relic/unlist", { relic: r.id })),
            }, `Unlist (${formatCoins(r.price)})`),
        h("button", {
          type: "button",
          onclick: (e) => {
            const to = this.ask(`Give ${relicLabel(r)} to which address?`);
            if (to)
              void this.run(e.currentTarget as HTMLButtonElement, "Given away.", () =>
                this.coin.act("/api/relic/gift", { relic: r.id, to }));
          },
        }, "Gift"),
      );
    });
    const recipes = RELICS.filter((r) => r.forge).map((r) => {
      // Listed relics stay out of the fire, and the newest go in first.
      const { from, count } = r.forge!,
        ready = owned.filter((o) => o.type === from && o.price === null);
      return h("li", {},
        h("span", {}, `${count} × ${relicType(from)!.name} → ${r.name}`, h("small", {}, `You have ${ready.length}`)),
        h("button", {
          type: "button", className: "secondary", disabled: ready.length < count,
          onclick: (e) => {
            const used = ready.slice(0, count);
            if (confirm(`Melt down ${used.map(relicLabel).join(", ")}? This can't be undone.`))
              void this.run(e.currentTarget as HTMLButtonElement, `Forged a ${r.name}.`, () =>
                this.coin.act("/api/relic/forge", { type: r.id, relics: used.map((u) => u.id) }));
          },
        }, "Forge"),
      );
    });
    return [
      h("section", {}, h("h3", {}, "Your relics"),
        cards.length
          ? h("div", { className: "relic-grid" }, ...cards)
          : h("p", { className: "coin-empty" }, "None yet. Castles, towns, monsters and gods drop them."),
      ),
      h("section", {}, h("h3", {}, "The forge"), h("ul", { className: "coin-list" }, ...recipes)),
      h("section", {}, h("h3", {}, "Where they come from"),
        h("ul", { className: "coin-list" },
          ...RELICS.filter((r) => !r.forge).map((r) =>
            h("li", {}, h("span", {}, r.name, h("small", {}, r.source)),
              h("small", {}, r.supply ? `${r.supply.toLocaleString("en-US")} ${r.yearly ? "a year" : "ever"}` : "No limit")),
          ),
        ),
      ),
    ];
  }

  private async market(): Promise<Node[]> {
    const listings = await get<RelicView[]>("/api/market"),
      me = this.account!;
    return [
      h("p", { className: "coin-hint" }, `You have ${coins(me.balance)}. ${MARKET_FEE * 100}% of each sale is burned and returns to the reward pool.`),
      listings.length
        ? h("div", { className: "relic-grid" },
            ...listings.map((r) =>
              relicCard(r,
                h("span", { className: "relic-price" }, coins(r.price!)),
                r.owner === me.address
                  ? h("small", {}, "Yours")
                  : h("button", {
                      type: "button", disabled: me.balance < r.price!,
                      onclick: (e) => {
                        const button = e.currentTarget as HTMLButtonElement;
                        if (confirm(`Buy ${relicLabel(r)} for ${coins(r.price!)}?`))
                          void this.run(button, `Bought ${relicLabel(r)}.`, () =>
                            this.coin.act("/api/relic/buy", { relic: r.id, price: r.price }));
                      },
                    }, "Buy"),
              ),
            ),
          )
        : h("p", { className: "coin-empty" }, "Nothing is for sale. List one of your relics from the Relics page."),
    ];
  }

  private async postcards(): Promise<Node[]> {
    const cards = await get<CardView[]>(`/api/postcards?sort=${this.gallery}`),
      me = this.account!;
    return [
      h("section", {}, h("h3", {}, "Your postcards"),
        me.postcards.length
          ? h("div", { className: "postcard-grid" },
              ...me.postcards.map((c) =>
                postcardView(c,
                  h("button", {
                    type: "button",
                    onclick: (e) => {
                      const button = e.currentTarget as HTMLButtonElement,
                        to = this.ask(`Send postcard #${c.id} to which address?`);
                      if (to)
                        void this.run(button, "Postcard sent.", () =>
                          this.coin.act("/api/postcard/send", { postcard: c.id, to }));
                    },
                  }, "Send"),
                  h("button", {
                    type: "button",
                    onclick: () => void this.copy(new URL(`/chain.html#card=${c.id}`, location.href).href, "Link copied."),
                  }, "Copy link"),
                ),
              ),
            )
          : h("p", { className: "coin-empty" }, "None yet. Press P in flight, frame a shot, then choose Mint postcard."),
      ),
      h("section", {}, h("h3", {}, "Gallery"),
        h("div", { className: "coin-actions" },
          ...([["new", "Newest"], ["top", "Most tipped"], ["week", "Island of the Week"]] as const).map(([id, name]) =>
            h("button", {
              type: "button", className: "secondary",
              aria: { pressed: String(id === this.gallery) },
              onclick: () => { this.gallery = id; void this.show("postcards"); },
            }, name),
          ),
        ),
        cards.length
          ? h("div", { className: "postcard-grid" },
              ...cards.map((c) =>
                postcardView(c, ...(c.author === me.address ? [] : [
                  h("button", {
                    type: "button",
                    onclick: (e) => {
                      const button = e.currentTarget as HTMLButtonElement,
                        text = this.ask(`Tip ${c.authorName} how many SPPC?`);
                      if (!text) return;
                      const amount = parseCoins(text);
                      if (!amount) return this.say("Enter an amount, such as 2.5.", true);
                      void this.run(button, `Tipped ${coins(amount)}.`, () =>
                        this.coin.act("/api/postcard/tip", { postcard: c.id, amount }));
                    },
                  }, "Tip"),
                  h("button", {
                    type: "button",
                    onclick: (e) => {
                      if (confirm("Report this postcard as unfit for the gallery?"))
                        void this.run(e.currentTarget as HTMLButtonElement, "Reported. Thank you.", () =>
                          this.coin.post("/api/postcard/report", { postcard: c.id }));
                    },
                  }, "Report"),
                ])),
              ),
            )
          : h("p", { className: "coin-empty" }, "No postcards here yet."),
      ),
    ];
  }
}
export function totalsLine(stats: StatsView) {
  const t = stats.totals,
    n = (x: number) => x.toLocaleString("en-US");
  return `All players together: ${n(t.castles)} castles, ${n(t.towns)} towns and ${n(t.monsters)} monsters gone. The God has been angered ${n(t.rages)} times.`;
}
