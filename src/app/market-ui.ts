/** The Market tab: the full tracker, portfolio and trade controls. */
import type { MarketReport } from "../economy/earnings";
import { formatBucks } from "../economy/pricing";
import {
  STOCKS,
  TICKERS,
  TIP_PRICE,
  TROPHIES,
  type Ticker,
} from "../economy/stocks";
import { itemById } from "../economy/pricing";
import type { GameCommand } from "../types";
import {
  RANGES,
  drawChart,
  formatChange,
  formatPrice,
  history,
} from "./market-chart";
import type { Wallet } from "../economy/wallet";

type Stock = MarketReport["stocks"][number];
interface MarketHost {
  send: (command: GameCommand) => void;
}
let host: MarketHost | undefined;
let report: MarketReport | undefined;
let wallet: Wallet | undefined;
let selected: Ticker = "CSTL";
let quantity = 10;
let range = 0;
let sort: "name" | "change" | "held" = "name";
let order = "";

const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T | null;
function make<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text) el.textContent = text;
  return el;
}
function set(id: string, text: string) {
  const el = $(id);
  if (el && el.textContent !== text) el.textContent = text;
}
const signed = (n: number) => `${n < 0 ? "−" : "+"}${formatBucks(Math.abs(n))}`;
const tone = (el: HTMLElement | null, n: number) => {
  el?.classList.toggle("up", n > 0.0005);
  el?.classList.toggle("down", n < -0.0005);
};
/** "4:05" */
export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;
export const PHASE_NAMES = {
  normal: "Normal",
  boom: "Boom",
  panic: "Panic",
  recession: "Recession",
  depression: "Depression",
  recovery: "Recovery",
} as const;

const rows = new Map<
  Ticker,
  Record<"row" | "price" | "change" | "session" | "held", HTMLElement> & {
    name: HTMLElement;
    spark: HTMLCanvasElement;
  }
>();

const stockOf = (t: Ticker) => report?.stocks.find((s) => s.id === t);

export function bindMarket(marketHost: MarketHost) {
  host = marketHost;
  const list = $("marketRows");
  if (!list || list.childElementCount) return;
  for (const t of TICKERS) {
    const row = make("button", "market-row");
    row.type = "button";
    row.dataset.ticker = t;
    const label = make("span", "market-label");
    const name = make("small", "", STOCKS[t].name);
    label.append(make("strong", "", t), name);
    const spark = make("canvas", "market-spark");
    spark.setAttribute("aria-hidden", "true");
    const price = make("span", "market-price"),
      change = make("span", "market-change"),
      session = make("span", "market-change market-session"),
      held = make("span", "market-held");
    row.append(label, spark, price, change, session, held);
    row.onclick = () => select(t);
    list.append(row);
    rows.set(t, { row, name, spark, price, change, session, held });
  }
  for (const key of ["name", "change", "held"] as const) {
    const button = $<HTMLButtonElement>(`marketSort-${key}`);
    if (button)
      button.onclick = () => {
        sort = key;
        paint();
      };
  }
  const ranges = $("marketRanges");
  RANGES.forEach((r, i) => {
    const button = make("button", "", r.label);
    button.type = "button";
    button.onclick = () => {
      range = i;
      paint();
    };
    ranges?.append(button);
  });
  const setQuantity = (n: number) => {
    quantity = Math.max(1, Math.min(9999, Math.floor(n) || 1));
    const input = $<HTMLInputElement>("marketQuantity");
    if (input) input.value = String(quantity);
    paintTrade();
  };
  const input = $<HTMLInputElement>("marketQuantity");
  if (input) {
    input.oninput = () => {
      quantity = Math.max(1, Math.min(9999, Math.floor(input.valueAsNumber) || 1));
      paintTrade();
    };
    input.onblur = () => setQuantity(quantity);
  }
  const on = (id: string, run: () => void) => {
    const button = $<HTMLButtonElement>(id);
    if (button) button.onclick = run;
  };
  on("marketLess", () => setQuantity(quantity - 1));
  on("marketMore", () => setQuantity(quantity + 1));
  on("marketMax", () => setQuantity(maxShares()));
  const trade = (side: "buy" | "sell" | "short" | "cover") =>
    host?.send({ type: "trade", ticker: selected, side, shares: quantity });
  on("marketBuy", () =>
    trade((stockOf(selected)?.position?.shares ?? 0) < 0 ? "cover" : "buy"),
  );
  on("marketSell", () =>
    trade((stockOf(selected)?.position?.shares ?? 0) > 0 ? "sell" : "short"),
  );
  on("marketCloseAll", () => host?.send({ type: "closePositions" }));
  on("marketTip", () => host?.send({ type: "buyTip" }));
  const value = (id: string) => {
    const n = $<HTMLInputElement>(id)?.valueAsNumber;
    return n !== undefined && Number.isFinite(n) && n > 0 ? n : undefined;
  };
  on("marketSetOrders", () =>
    host?.send({
      type: "setOrders",
      ticker: selected,
      stop: value("marketStop"),
      take: value("marketTake"),
    }),
  );
  on("marketClearOrders", () => {
    for (const id of ["marketStop", "marketTake"]) {
      const field = $<HTMLInputElement>(id);
      if (field) field.value = "";
    }
    host?.send({ type: "setOrders", ticker: selected });
  });
  on("marketPreset", () => {
    const s = stockOf(selected);
    if (!s?.position) return;
    const long = s.position.shares > 0;
    const stop = $<HTMLInputElement>("marketStop"),
      take = $<HTMLInputElement>("marketTake");
    if (stop) stop.value = (s.price * (long ? 0.9 : 1.1)).toFixed(2);
    if (take) take.value = (s.price * (long ? 1.2 : 0.8)).toFixed(2);
  });
  on("marketSetAlert", () =>
    host?.send({ type: "setAlert", ticker: selected, price: value("marketAlert") }),
  );
  select(selected);
}

function select(t: Ticker) {
  selected = t;
  const s = stockOf(t);
  const fill = (id: string, n?: number) => {
    const field = $<HTMLInputElement>(id);
    if (field) field.value = n ? n.toFixed(2) : "";
  };
  fill("marketStop", s?.position?.stop);
  fill("marketTake", s?.position?.take);
  fill("marketAlert", s?.alert);
  paint();
}

function maxShares() {
  const s = stockOf(selected);
  if (!s || !report || !s.price) return 1;
  if (s.position && s.position.shares < 0) return -s.position.shares;
  const room = Math.min(
    report.stockCap - (s.position?.cost ?? 0),
    report.totalCap - report.exposure,
    wallet?.balance ?? 0,
  );
  const buyable = Math.floor(Math.max(0, room - 1) / (s.price * 1.02));
  return buyable || Math.abs(s.position?.shares ?? 0) || 1;
}

export function setMarketWallet(w: Wallet) {
  wallet = w;
  if (report) paintTrade();
}

/** The page is only repainted while it can be seen. */
export function receiveMarket(next: MarketReport) {
  report = next;
  paint();
}
export function showMarketMessage(text: string) {
  set("marketStatus", text);
}

function visible() {
  const panel = $("menuMarket");
  return !!panel && !panel.hidden && !$("overlay")?.hidden;
}

export function paint() {
  if (!report || !visible()) return;
  const r = report;
  set("marketIndex", formatPrice(r.index));
  set("marketIndexChange", formatChange(history.change("PNX")));
  tone($("marketIndexChange"), history.change("PNX"));
  set("marketWorth", formatBucks(r.netWorth));
  set("marketCash", formatBucks(wallet?.balance ?? 0));
  set("marketUnrealized", signed(r.unrealized));
  tone($("marketUnrealized"), r.unrealized);
  set("marketRealized", signed(r.records.realized));
  tone($("marketRealized"), r.records.realized);
  set(
    "marketExposure",
    `${formatBucks(r.exposure)} of ${formatBucks(r.totalCap)}`,
  );
  const phase = $("marketPhase");
  if (phase) phase.dataset.phase = r.phase;
  set(
    "marketPhase",
    (r.crash && r.phase !== "normal" && r.phase !== "boom" ? `${r.crash} · ` : "") +
      PHASE_NAMES[r.phase] +
      (r.left ? ` · ${clock(r.left)}` : ""),
  );
  set(
    "marketRules",
    [
      r.halt ? `Trading halted for ${Math.ceil(r.halt)} s.` : "",
      r.shortBan ? "Short selling is banned." : "",
      r.totalCap < 30_000 ? "Credit crunch: trading limits are reduced." : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
  meter("marketFear", r.stress);
  meter("marketHeat", r.heat);
  const index = $<HTMLCanvasElement>("marketIndexChart");
  if (index) drawChart(index, history.samples("PNX", range), { detailed: true });
  const worth = $<HTMLCanvasElement>("marketWorthChart");
  if (worth)
    drawChart(worth, history.samples("WORTH", range), { color: "#f2b705" });
  Array.from($("marketRanges")?.children ?? []).forEach((b, i) =>
    b.setAttribute("aria-pressed", String(i === range)),
  );

  const sorted = [...r.stocks].sort((a, b) =>
    sort === "change"
      ? history.change(b.id) - history.change(a.id)
      : sort === "held"
        ? (b.position?.value ?? 0) - (a.position?.value ?? 0)
        : 0,
  );
  const key = sorted.map((s) => s.id).join();
  // Moving a row would drop keyboard focus, so only reorder on real changes.
  const list = $("marketRows");
  if (list && key !== order && !list.contains(document.activeElement)) {
    order = key;
    for (const s of sorted) list.append(rows.get(s.id)!.row);
  }
  for (const name of ["name", "change", "held"])
    $(`marketSort-${name}`)?.setAttribute("aria-pressed", String(name === sort));
  for (const s of r.stocks) paintRow(s);
  paintDetail();
  paintTrade();
  paintExtras();
}

function meter(id: string, value: number) {
  const el = $(id);
  if (!el) return;
  el.style.setProperty("--fill", `${Math.round(value)}%`);
  el.setAttribute("aria-valuenow", String(Math.round(value)));
  el.classList.toggle("high", value >= 50);
  set(`${id}Value`, String(Math.round(value)));
}

function paintRow(s: Stock) {
  const row = rows.get(s.id)!;
  const write = (el: HTMLElement, text: string) => {
    if (el.textContent !== text) el.textContent = text;
  };
  const minute = history.change(s.id);
  const open = history.session(s.id)?.open ?? s.price;
  const session = open ? s.price / open - 1 : 0;
  write(row.name, s.name);
  write(row.price, s.delisted ? "BANKRUPT" : `₱${formatPrice(s.price)}`);
  write(row.change, formatChange(minute));
  tone(row.change, minute);
  write(row.session, formatChange(session));
  tone(row.session, session);
  write(
    row.held,
    s.position
      ? `${s.position.shares < 0 ? "Short " : ""}${Math.abs(s.position.shares)} · ${signed(s.position.profit)}${s.perk ? " ★" : ""}`
      : "",
  );
  tone(row.held, s.position?.profit ?? 0);
  row.row.setAttribute("aria-pressed", String(s.id === selected));
  drawChart(row.spark, history.samples(s.id));
}

function paintDetail() {
  const s = stockOf(selected);
  if (!s) return;
  const info = STOCKS[selected],
    session = history.session(selected);
  set("marketDetailName", `${s.id} · ${s.name}`);
  set(
    "marketDetailPrice",
    s.delisted ? "Bankrupt. It relists in the recovery." : `₱${formatPrice(s.price)}`,
  );
  set(
    "marketDetailRange",
    session
      ? `Session low ₱${formatPrice(session.low)} · high ₱${formatPrice(session.high)}`
      : "",
  );
  set("marketDetailUp", info.up);
  set("marketDetailDown", info.down);
  set(
    "marketDetailPerk",
    `${s.perk ? "★ Active: " : "Hold ₱5,000 for a minute: "}${info.perk}`,
  );
  const chart = $<HTMLCanvasElement>("marketDetailChart");
  if (chart)
    drawChart(chart, history.samples(selected, range), {
      detailed: true,
      line: s.position?.entry,
    });
}

function paintTrade() {
  const s = stockOf(selected);
  if (!s || !report) return;
  const p = s.position,
    r = report;
  const cost = Math.ceil(quantity * s.price * 1.02),
    back = Math.floor(quantity * s.price * 0.98);
  const button = (id: string, text: string, disabled: boolean) => {
    const el = $<HTMLButtonElement>(id);
    if (!el) return;
    if (el.textContent !== text) el.textContent = text;
    el.disabled = disabled;
  };
  const blocked = s.delisted || r.halt > 0;
  const opens =
    cost > (wallet?.balance ?? 0) ||
    (p?.cost ?? 0) + cost > r.stockCap ||
    r.exposure + cost > r.totalCap;
  if (p && p.shares < 0) {
    button("marketBuy", `Cover ${quantity}`, blocked || quantity > -p.shares);
    button("marketSell", `Short more · ${formatBucks(cost)}`, blocked || r.shortBan || opens);
  } else if (p) {
    button("marketBuy", `Buy more · ${formatBucks(cost)}`, blocked || opens);
    button("marketSell", `Sell ${quantity} · ${formatBucks(back)}`, blocked || quantity > p.shares);
  } else {
    button("marketBuy", `Buy ${quantity} · ${formatBucks(cost)}`, blocked || opens);
    button("marketSell", `Short ${quantity} · ${formatBucks(cost)}`, blocked || r.shortBan || opens);
  }
  set(
    "marketPosition",
    p
      ? `${p.shares < 0 ? "Short" : "Own"} ${Math.abs(p.shares)} at ₱${formatPrice(p.entry)} · worth ${formatBucks(p.value)} · ${signed(p.profit)}` +
          (p.stop ? ` · stop ₱${formatPrice(p.stop)}` : "") +
          (p.take ? ` · target ₱${formatPrice(p.take)}` : "")
      : `No position. Limit ${formatBucks(r.stockCap)} per stock; 2% fee each way.`,
  );
  for (const id of ["marketSetOrders", "marketClearOrders", "marketPreset"]) {
    const el = $<HTMLButtonElement>(id);
    if (el) el.disabled = !p;
  }
  button("marketCloseAll", "Close all positions", r.halt > 0 || !r.stocks.some((x) => x.position));
}

let newsKey = "";
function paintExtras() {
  const r = report!;
  const tip = $<HTMLButtonElement>("marketTip");
  if (tip) {
    tip.disabled = !!r.tip || r.halt > 0 || (wallet?.balance ?? 0) < TIP_PRICE;
    tip.textContent = `Buy insider tip · ${formatBucks(TIP_PRICE)}`;
  }
  set(
    "marketTipText",
    r.tip
      ? `“${r.tip.ticker} is going ${r.tip.up ? "UP ▲" : "DOWN ▼"} within ${clock(r.tip.due + 15)}. Trust me.” (70% reliable)`
      : "A man in a trench coat. 70% reliable. Trading on tips attracts the regulator.",
  );
  set(
    "marketFund",
    r.fund.away
      ? `${r.fund.name} is bankrupt. A successor opens in ${clock(r.fund.away)}.`
      : `${r.fund.name} · ${formatBucks(r.fund.worth)} · ` +
          (r.fund.positions
            .map((p) => `${p.short ? "short" : "long"} ${p.ticker} ${formatBucks(p.value)}`)
            .join(", ") || "all cash"),
  );
  const x = r.records;
  set(
    "marketRecords",
    `Best trade ${formatBucks(x.best)} · ${x.wins} winning trades · peak net worth ${formatBucks(x.peak)} · dividends ${formatBucks(x.dividends)} · crashes caused ${x.crashes} · depressions survived ${x.survived}`,
  );
  const trophies = $("marketTrophies");
  if (trophies) {
    const text = TROPHIES.map(
      (t) => `${wallet?.owned.includes(t.id) ? "★" : "☆"} ${itemById(t.id)?.name}: ${t.text}`,
    );
    if (trophies.dataset.key !== text.join()) {
      trophies.dataset.key = text.join();
      trophies.replaceChildren(...text.map((t) => make("li", "", t)));
    }
  }
  const key = String(r.news[0]?.id ?? 0);
  const news = $("marketNews");
  if (!news || key === newsKey) return;
  newsKey = key;
  news.replaceChildren(
    ...r.news.map((n) => {
      const item = make("li", n.mine ? "mine" : "");
      item.append(make("span", "", (n.mine ? "YOU · " : "") + n.text));
      if (n.ticker && n.change) {
        const change = make("strong", "", `${n.ticker} ${formatChange(Math.exp(n.change) - 1)}`);
        tone(change, n.change);
        item.append(change);
      }
      return item;
    }),
  );
}
