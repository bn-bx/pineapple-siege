import type { CardView, RelicView, SlimTx } from "./api";
import { shortAddress } from "./core/encoding";
import { relicLabel, relicType } from "./core/relics";
import { formatCoins } from "./core/rules";
import { relicIcon } from "./relic-icons";

type Child = Node | string | number | null | undefined | false;
/**
 * Builds an element. Text always goes in as text, never as markup: captions
 * are written by strangers.
 */
export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Omit<HTMLElementTagNameMap[K], "style">> & {
    aria?: Record<string, string>;
  } = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const { aria, ...rest } = props;
  const element = Object.assign(document.createElement(tag), rest);
  for (const [k, v] of Object.entries(aria ?? {}))
    element.setAttribute(k === "role" ? k : `aria-${k}`, v);
  element.append(
    ...children
      .filter((c) => c !== null && c !== undefined && c !== false)
      .map((c) => (typeof c === "number" ? String(c) : (c as Node | string))),
  );
  return element;
}
export const coins = (pips: number) => `${formatCoins(pips)} SPPC`;

export function ago(time: number, now = Date.now()) {
  const s = Math.max(0, (now - time) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(time).toLocaleDateString();
}
export function person(address: string | null, name?: string | null, link = true) {
  if (!address) return h("span", {}, "the Pineapple God");
  const text = [
    h("span", {}, name ?? shortAddress(address)),
    " ",
    h("small", { className: "coin-address" }, shortAddress(address)),
  ];
  return link
    ? h("a", { href: `/chain.html#wallet=${address}`, className: "coin-person" }, ...text)
    : h("span", { className: "coin-person" }, ...text);
}
const REASONS: Record<string, string> = {
  daily: "Daily login",
  play: "Demolition work",
  decree: "Fulfilled the Weekly Decree",
};
/** A transaction in words, from the point of view of nobody in particular. */
export function describe(tx: SlimTx): string {
  const d = tx.data as Record<string, any>,
    from = tx.fromName ?? "",
    to = tx.toName ?? "";
  const relic = d.type ? relicLabel(d as { type: string; serial: number }) : "a relic";
  switch (tx.kind) {
    case "reward":
      return `${to} earned ${coins(tx.amount)}: ${
        d.rage ? "Angered the Pineapple God" : (REASONS[d.why] ?? "Reward")
      }`;
    case "transfer":
      return `${from} sent ${coins(tx.amount)} to ${to}`;
    case "relic_mint":
      return `${to} found ${relic}`;
    case "relic_gift":
      return `${from} gave ${relic} to ${to}`;
    case "relic_list":
      return `${from} put ${relic} up for ${coins(d.price)}`;
    case "relic_unlist":
      return `${from} took ${relic} off the market`;
    case "relic_sale":
      return `${from} bought ${relic} from ${to} for ${coins(tx.amount + tx.fee)}`;
    case "relic_forge":
      return `${from} forged ${relic}`;
    case "postcard_mint":
      return `${from} minted postcard #${d.postcard}`;
    case "postcard_send":
      return `${from} sent postcard #${d.postcard} to ${to}`;
    case "postcard_tip":
      return `${from} tipped ${to} ${coins(tx.amount)} for postcard #${d.postcard}`;
    case "moderate":
      return `Postcard #${d.postcard} was ${d.action === "remove" ? "removed" : "reviewed"}`;
  }
}
export function txList(txs: SlimTx[], empty: string) {
  if (!txs.length) return h("p", { className: "coin-empty" }, empty);
  return h(
    "ul",
    { className: "coin-list" },
    ...txs.map((t) =>
      h(
        "li",
        {},
        h("a", { href: `/chain.html#tx=${t.id}` }, describe(t)),
        h("small", {}, ago(t.time)),
      ),
    ),
  );
}
export function relicCard(relic: Pick<RelicView, "type" | "serial">, ...actions: Child[]) {
  const type = relicType(relic.type);
  return h(
    "article",
    { className: `relic relic-${type?.rarity ?? "common"}` },
    relicIcon(relic.type) as unknown as HTMLElement,
    h("strong", {}, type?.name ?? relic.type),
    h(
      "small",
      {},
      `#${String(relic.serial).padStart(4, "0")}`,
      type?.supply ? ` / ${type.supply.toLocaleString("en-US")}` : "",
      ` · ${type?.rarity ?? ""}`,
    ),
    actions.length ? h("div", { className: "coin-actions" }, ...actions) : null,
  );
}
export function postcardView(card: CardView, ...actions: Child[]) {
  return h(
    "article",
    { className: "postcard" },
    h(
      "a",
      { href: `/chain.html#card=${card.id}` },
      h("img", {
        src: `/cards/${card.image}`,
        alt: card.caption || `Postcard #${card.id}`,
        loading: "lazy",
      }),
    ),
    h("p", { className: "postcard-caption" }, card.caption || "No caption"),
    h(
      "small",
      {},
      `#${card.id} · by `,
      person(card.author, card.authorName),
      ` · ${card.island}`,
      card.tips ? ` · ${coins(card.tips)} in tips` : "",
    ),
    actions.length ? h("div", { className: "coin-actions" }, ...actions) : null,
  );
}
