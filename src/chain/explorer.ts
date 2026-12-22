import "../coin/coin.css";
import "./explorer.css";
import {
  get,
  type AccountView,
  type CardView,
  type RankView,
  type RelicView,
  type StatsView,
} from "../coin/api";
import { verifyChain, type Block, type ChainPart, type Tx } from "../coin/core/chain";
import { keyOf } from "../coin/core/encoding";
import { RELICS, relicLabel, relicType } from "../coin/core/relics";
import { formatCoins } from "../coin/core/rules";
import { ago, coins, describe, h, person, postcardView, relicCard, txList } from "../coin/dom";
import { totalsLine } from "../coin/tab";
import { nameOf } from "../coin/core/names";

const page = document.getElementById("page")!;
const fact = (name: string, value: Node | string) =>
  h("div", {}, h("dt", {}, name), h("dd", {}, value));
const blockRow = (b: Block) =>
  h("li", {},
    h("a", { href: `#block=${b.height}` }, `Block ${b.height.toLocaleString("en-US")}`,
      h("small", {}, ` · ${b.count} ${b.count === 1 ? "transaction" : "transactions"}`)),
    h("small", {}, ago(b.time)),
  );
const slim = (t: Tx) => ({
  ...t,
  fromName: t.from && nameOf(t.from),
  toName: t.to && nameOf(t.to),
});

const routes: Record<string, (value: string) => Promise<Node[]>> = {
  async home() {
    const [s, { blocks }] = await Promise.all([
      get<StatsView>("/api/stats"),
      get<{ blocks: Block[] }>("/api/blocks"),
    ]);
    const bar = h("i");
    bar.style.width = `${(s.circulating / s.cap) * 100}%`;
    return [
      h("h1", {}, "Sweet Pickled Pineapple Coin"),
      h("section", {},
        h("h2", {}, `${formatCoins(s.circulating)} of ${formatCoins(s.cap)} SPPC exist`),
        h("div", { className: "supply" }, bar),
        h("p", { className: "coin-hint" },
          `Rewards halve when ${formatCoins(s.nextHalving)} SPPC exist. ${s.halvings ? `Halvings so far: ${s.halvings}.` : "No halving yet."} Burned coins return to the reward pool.`),
      ),
      h("dl", { className: "coin-figures" },
        fact("Blocks", s.height.toLocaleString("en-US")),
        fact("Transactions", s.transactions.toLocaleString("en-US")),
        fact("Wallets", s.wallets.toLocaleString("en-US")),
        fact("Ever minted", coins(s.minted)),
        fact("Burned", coins(s.burned)),
      ),
      h("p", { className: "coin-hint" }, totalsLine(s)),
      h("section", {}, h("h2", {}, "Latest blocks"),
        blocks.length
          ? h("ul", { className: "coin-list" }, ...blocks.slice(0, 8).map(blockRow))
          : h("p", { className: "coin-empty" }, "No blocks yet."),
        h("a", { className: "coin-link", href: "#blocks" }, "All blocks")),
      h("section", {}, h("h2", {}, "Notable events"), txList(s.feed, "Nothing notable yet.")),
    ];
  },
  async blocks(value) {
    const { blocks } = await get<{ blocks: Block[] }>(`/api/blocks${value ? `?before=${Number(value)}` : ""}`);
    const last = blocks.at(-1)?.height ?? 0;
    return [
      h("h1", {}, "Blocks"),
      blocks.length
        ? h("ul", { className: "coin-list" }, ...blocks.map(blockRow))
        : h("p", { className: "coin-empty" }, "No blocks yet."),
      ...(last > 1 ? [h("a", { className: "coin-link", href: `#blocks=${last}` }, "Older blocks")] : []),
    ];
  },
  async block(value) {
    const { block, txs } = await get<{ block: Block; txs: Tx[] }>(`/api/block/${Number(value)}`);
    return [
      h("h1", {}, `Block ${block.height}`),
      h("dl", { className: "coin-figures" },
        fact("Sealed", new Date(block.time).toLocaleString()),
        fact("Transactions", String(block.count))),
      h("section", {},
        h("h2", {}, "Hashes"),
        h("p", { className: "hash" }, "This block: ", block.hash),
        h("p", { className: "hash" }, "Previous: ",
          block.height > 1 ? h("a", { href: `#block=${block.height - 1}`, className: "coin-link" }, block.prev) : block.prev),
        h("p", { className: "hash" }, "Merkle root: ", block.root)),
      h("section", {}, h("h2", {}, "Transactions"), txList(txs.map(slim), "Empty block.")),
    ];
  },
  async tx(value) {
    const t = await get<Tx & { block: number; sealed: boolean }>(`/api/tx/${encodeURIComponent(value)}`);
    const { block, sealed, ...raw } = t;
    return [
      h("h1", {}, `Transaction ${t.id}`),
      h("p", {}, describe(slim(t))),
      h("dl", { className: "coin-figures" },
        fact("When", new Date(t.time).toLocaleString()),
        fact("Block", sealed ? h("a", { href: `#block=${block}`, className: "coin-link" }, String(block)) : "Waiting to be sealed"),
        fact("Amount", coins(t.amount)),
        fact("Burned", coins(t.fee)),
        ...(t.from ? [fact("From", person(t.from, nameOf(t.from)))] : []),
        ...(t.to ? [fact("To", person(t.to, nameOf(t.to)))] : []),
        fact("Signed", t.auth ? "By the player" : "By the server")),
      h("section", {}, h("h2", {}, "Hash"), h("p", { className: "hash" }, t.hash)),
      h("section", {}, h("h2", {}, "Raw data"), h("pre", {}, JSON.stringify(raw, null, 2))),
    ];
  },
  async wallet(value) {
    const a = await get<AccountView>(`/api/account/${encodeURIComponent(value)}`);
    return [
      h("div", {},
        h("h1", {}, a.name),
        h("code", { className: "coin-full-address" }, a.address),
        h("div", { className: "coin-badges" }, ...a.badges.map((b) => h("span", { title: b.detail }, b.name)))),
      h("dl", { className: "coin-figures" },
        fact("Balance", coins(a.balance)),
        fact("Earned in total", coins(a.earned)),
        fact("Rank by earnings", a.ranks.lifetime ? `#${a.ranks.lifetime}` : "Unranked"),
        fact("Rank by balance", a.ranks.balance ? `#${a.ranks.balance}` : "Unranked")),
      h("section", {}, h("h2", {}, "Relics"),
        a.relics.length
          ? h("div", { className: "relic-grid" }, ...a.relics.map((r) =>
              relicCard(r, h("a", { href: `#relic=${r.id}`, className: "coin-link" }, r.price === null ? "Details" : `For sale: ${coins(r.price)}`))))
          : h("p", { className: "coin-empty" }, "None.")),
      ...(a.postcards.length
        ? [h("section", {}, h("h2", {}, "Postcards"), h("div", { className: "postcard-grid" }, ...a.postcards.map((c) => postcardView(c))))]
        : []),
      h("section", {}, h("h2", {}, "Latest transactions"), txList(a.history, "None yet.")),
    ];
  },
  async ranks() {
    const [earned, balance] = await Promise.all([
      get<RankView[]>("/api/leaderboard?by=lifetime"),
      get<RankView[]>("/api/leaderboard?by=balance"),
    ]);
    const board = (title: string, rows: RankView[]) =>
      h("section", {}, h("h2", {}, title),
        rows.length
          ? h("ol", { className: "coin-list coin-ranks" }, ...rows.map((r) =>
              h("li", {}, h("span", {}, person(r.address, r.name), h("small", {}, r.badges.join(" · "))), h("strong", {}, formatCoins(r.amount)))))
          : h("p", { className: "coin-empty" }, "Nobody yet."));
    return [h("h1", {}, "Rankings"), board("Most earned", earned), board("Biggest balance", balance)];
  },
  async relics() {
    const s = await get<StatsView>("/api/stats");
    const minted = new Map(s.relics.map((r) => [r.type, r]));
    return [
      h("h1", {}, "Relics"),
      h("div", { className: "relic-grid" }, ...RELICS.map((r) => {
        const n = minted.get(r.id)!;
        const card = relicCard({ type: r.id, serial: 0 });
        card.querySelector("small")!.textContent = `${r.rarity} · ${r.forge ? `Forged from ${r.forge.count} × ${relicType(r.forge.from)!.name}` : r.source}`;
        card.append(h("small", {}, `${n.minted.toLocaleString("en-US")} found${r.supply ? ` of ${r.supply.toLocaleString("en-US")}${r.yearly ? " this year" : ""}` : ""}${n.destroyed ? ` · ${n.destroyed} melted down` : ""}`));
        return card;
      })),
    ];
  },
  async relic(value) {
    const r = await get<RelicView & { history: { time: number; address: string; name: string; how: string }[] }>(`/api/relic/${Number(value)}`);
    return [
      h("h1", {}, relicLabel(r)),
      h("div", { className: "relic-grid" }, relicCard(r)),
      h("p", {}, r.owner ? "Owned by " : "Melted down in the forge.", r.owner ? person(r.owner, r.ownerName) : ""),
      h("section", {}, h("h2", {}, "Owners"),
        h("ul", { className: "coin-list" }, ...r.history.map((x) =>
          h("li", {}, person(x.address, x.name), h("small", {}, `${x.how} · ${ago(x.time)}`))))),
    ];
  },
  async gallery(value) {
    const sort = value === "top" || value === "week" ? value : "new";
    const cards = await get<CardView[]>(`/api/postcards?sort=${sort}`);
    return [
      h("h1", {}, "Postcards"),
      h("div", { className: "coin-actions" },
        ...([["new", "Newest"], ["top", "Most tipped"], ["week", "Island of the Week"]] as const).map(([id, name]) =>
          h("a", { href: `#gallery=${id}`, className: "coin-link" }, id === sort ? `• ${name}` : name))),
      cards.length
        ? h("div", { className: "postcard-grid" }, ...cards.map((c) => postcardView(c)))
        : h("p", { className: "coin-empty" }, "No postcards here yet."),
    ];
  },
  async card(value) {
    const c = await get<CardView>(`/api/postcard/${Number(value)}`);
    return [
      h("div", { className: "big-card" }, postcardView(c)),
      h("p", {}, "Held by ", person(c.owner, c.ownerName), ` · ${new Date(c.created).toLocaleDateString()}`),
      h("a", { className: "coin-link", href: `/?island=${c.island}` }, "Play this island"),
    ];
  },
  async verify() {
    const result = h("div", {}),
      button = h("button", { type: "button", className: "chain-button" }, "Verify chain");
    button.onclick = async () => {
      button.disabled = true;
      const status = h("p", { className: "coin-hint" }, "Starting…");
      result.replaceChildren(status);
      let top = 0;
      async function* parts(): AsyncGenerator<ChainPart> {
        for (let from = 0; ; ) {
          const part = await get<ChainPart & { height: number }>(`/api/chain?from=${from}`);
          top = part.height;
          if (!part.blocks.length) return;
          yield part;
          from = part.blocks.at(-1)!.height + 1;
        }
      }
      try {
        const v = await verifyChain(parts(), (height) => {
          status.textContent = `Checked block ${height} of ${top}…`;
        });
        result.replaceChildren(
          h("div", { className: v.ok ? "verdict" : "verdict bad" },
            h("strong", {}, v.ok ? "The chain is intact." : "The chain does not check out."),
            h("p", {}, v.ok
              ? `${v.blocks.toLocaleString("en-US")} blocks and ${v.txs.toLocaleString("en-US")} transactions checked. ${coins(v.state.circulating)} accounted for.`
              : `${v.error}.`)),
        );
      } catch (error) {
        result.replaceChildren(h("p", { className: "coin-notice bad" }, (error as Error).message));
      }
      button.disabled = false;
    };
    return [
      h("h1", {}, "Verify the chain"),
      h("p", { className: "coin-lede" },
        "This downloads every block and checks it in your browser: each hash, each link to the block before, each player's signature, and that nobody spent coins or moved relics they didn't have. One server still decides what goes into a block, so this shows whether history was changed, not whether every reward was deserved."),
      button,
      result,
    ];
  },
  /** For the game's owner: postcards that players reported. */
  async admin() {
    const secret = h("input", { type: "password", className: "chain-field", placeholder: "Admin secret", autocomplete: "off" });
    const list = h("div", { className: "postcard-grid" });
    const headers = () => ({ Authorization: `Bearer ${secret.value}` });
    const load = async () => {
      const response = await fetch("/api/admin/reported", { headers: headers() });
      if (!response.ok) return list.replaceChildren(h("p", { className: "coin-notice bad" }, "Not allowed."));
      const cards = (await response.json()) as CardView[];
      list.replaceChildren(...(cards.length ? [] : [h("p", { className: "coin-empty" }, "Nothing to review.")]));
      for (const c of cards) {
        const decide = (action: string) => async () => {
          await fetch("/api/admin/moderate", { method: "POST", headers: headers(), body: JSON.stringify({ postcard: c.id, action }) });
          await load();
        };
        const card = postcardView(c,
          h("small", {}, `${c.reports} reports · ${c.status}`),
          h("button", { type: "button", onclick: decide("remove") }, "Remove for good"),
          h("button", { type: "button", onclick: decide("clear") }, "It's fine"));
        const image = await fetch(`/cards/${c.image}`, { headers: headers() });
        if (image.ok) card.querySelector("img")!.src = URL.createObjectURL(await image.blob());
        list.append(card);
      }
    };
    return [
      h("h1", {}, "Reported postcards"),
      h("form", { className: "coin-form", onsubmit: (e: SubmitEvent) => { e.preventDefault(); void load(); } },
        secret, h("button", { type: "submit", className: "chain-button" }, "Open")),
      list,
    ];
  },
};

let showing = 0;
async function show() {
  const [name, value = ""] = decodeURIComponent(location.hash.slice(1)).split("=");
  const turn = ++showing;
  page.replaceChildren(h("p", { className: "coin-empty" }, "Loading…"));
  let content: Node[];
  try {
    content = await (Object.hasOwn(routes, name) ? routes[name] : routes.home)(value);
  } catch (error) {
    content = [h("h1", {}, "Nothing to show"), h("p", { className: "coin-empty" }, (error as Error).message)];
  }
  if (turn !== showing) return;
  page.replaceChildren(...content);
  window.scrollTo(0, 0);
}
document.getElementById("search")!.onsubmit = (e) => {
  e.preventDefault();
  const query = (document.getElementById("query") as HTMLInputElement).value.trim();
  if (keyOf(query.toLowerCase())) location.hash = `wallet=${query.toLowerCase()}`;
  else if (/^[0-9a-f]{64}$/i.test(query)) location.hash = `tx=${query.toLowerCase()}`;
  else if (/^\d+$/.test(query)) location.hash = `block=${query}`;
  else page.replaceChildren(h("p", { className: "coin-notice bad" }, "Enter an SPPC address, a block number or a transaction hash."));
};
addEventListener("hashchange", () => void show());
void show();
