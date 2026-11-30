/** The small in-flight market tracker and quick trading. */
import type { MarketReport } from "../economy/earnings";
import { formatBucks } from "../economy/pricing";
import { TICKERS, type Ticker } from "../economy/stocks";
import type { GameCommand } from "../types";
import { drawChart, formatChange, formatPrice, history } from "./market-chart";
import { PHASE_NAMES, clock } from "./market-ui";

export type TrackerMode = "off" | "compact" | "full";
const MODES: TrackerMode[] = ["off", "compact", "full"];
const KEY = "siege-market-ui-v1";
const LOTS = [500, 1000, 5000, 25_000, 100_000];
const touch = () =>
  typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches;
const narrow = () => touch() || matchMedia("(max-width: 650px)").matches;

const prefs = { mode: "compact" as TrackerMode, quick: !touch(), lot: 1000 };
try {
  const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}");
  if (MODES.includes(saved.mode)) prefs.mode = saved.mode;
  if (typeof saved.quick === "boolean") prefs.quick = saved.quick;
  if (LOTS.includes(saved.lot)) prefs.lot = saved.lot;
} catch {}
const store = () => {
  try {
    localStorage.setItem(KEY, JSON.stringify(prefs));
  } catch {}
};

interface TrackerHost {
  send: (command: GameCommand) => void;
  alive: () => boolean;
}
let host: TrackerHost | undefined;
let report: MarketReport | undefined;
let selected: Ticker | undefined;
let selectedUntil = 0;
let sheet = false;
let message = "";
let messageUntil = 0;
let bannerTimer: ReturnType<typeof setTimeout> | undefined;
let lastPhase = "normal";
const $ = <T extends HTMLElement = HTMLElement>(id: string) =>
  document.getElementById(id) as T | null;
const lines = new Map<Ticker, { row: HTMLElement; cells: HTMLElement[] }>();

export function bindTracker(trackerHost: TrackerHost) {
  host = trackerHost;
  const list = $("trackerRows");
  if (list && !list.childElementCount)
    for (const t of TICKERS) {
      const row = document.createElement("li");
      const cells = [0, 1, 2].map(() => document.createElement("span"));
      cells[0].textContent = t;
      row.append(...cells);
      list.append(row);
      lines.set(t, { row, cells });
    }
  const mode = $<HTMLSelectElement>("trackerMode"),
    quick = $<HTMLInputElement>("quickTrade"),
    lot = $<HTMLSelectElement>("quickLot");
  if (mode) {
    mode.value = prefs.mode;
    mode.onchange = () => setMode(mode.value as TrackerMode);
  }
  if (quick) {
    quick.checked = prefs.quick;
    quick.onchange = () => {
      prefs.quick = quick.checked;
      if (!prefs.quick) selected = undefined, (sheet = false);
      store();
      paint();
    };
  }
  if (lot) {
    lot.value = String(prefs.lot);
    lot.onchange = () => {
      prefs.lot = Number(lot.value);
      store();
    };
  }
  const tracker = $("marketTracker");
  if (tracker)
    tracker.onclick = (e) => {
      if (!touch() || !prefs.quick) return;
      if ((e.target as HTMLElement).closest(".tracker-sheet")) return;
      sheet = !sheet;
      if (sheet) selected ??= TICKERS[0];
      paint();
    };
  const on = (id: string, code: string) => {
    const button = $<HTMLButtonElement>(id);
    if (button) button.onclick = () => trackerKey(code);
  };
  on("sheetPrev", "BracketLeft");
  on("sheetNext", "BracketRight");
  on("sheetBuy", "Equal");
  on("sheetSell", "Minus");
  on("sheetClose", "Digit0");
}

function setMode(mode: TrackerMode) {
  prefs.mode = MODES.includes(mode) ? mode : "compact";
  store();
  const select = $<HTMLSelectElement>("trackerMode");
  if (select) select.value = prefs.mode;
  paint();
}
function say(text: string) {
  message = text;
  messageUntil = performance.now() + 4000;
  paint();
}

/** Handles a flight key; returns whether the tracker used it. */
export function trackerKey(code: string): boolean {
  if (code === "KeyM") {
    const modes = narrow() ? MODES.slice(0, 2) : MODES;
    setMode(modes[(modes.indexOf(prefs.mode) + 1) % modes.length]);
    return true;
  }
  const action = {
    BracketLeft: -1,
    BracketRight: 1,
    Equal: "buy",
    NumpadAdd: "buy",
    Minus: "sell",
    NumpadSubtract: "sell",
    Digit0: "close",
    Numpad0: "close",
  }[code] as -1 | 1 | "buy" | "sell" | "close" | undefined;
  if (action === undefined || !prefs.quick) return false;
  const now = performance.now();
  const open = sheet || now < selectedUntil;
  selectedUntil = now + 6000;
  if (typeof action === "number") {
    const at = TICKERS.indexOf(selected ?? TICKERS[0]);
    if (selected)
      selected = TICKERS[(at + action + TICKERS.length) % TICKERS.length];
    else selected = TICKERS[0];
    paint();
    return true;
  }
  // The first press only shows what would be traded.
  if (!selected || !open) {
    selected ??= TICKERS[0];
    say(`${selected} selected. Press again to trade.`);
    return true;
  }
  const s = report?.stocks.find((x) => x.id === selected);
  if (!s || !report || !host?.alive()) return true;
  const held = s.position?.shares ?? 0;
  if (action === "close") {
    if (!held) say(`No ${s.id} position.`);
    else
      host.send({
        type: "trade",
        ticker: s.id,
        side: held > 0 ? "sell" : "cover",
        shares: Math.abs(held),
      });
    return true;
  }
  if (!s.price) {
    say(`${s.id} is bankrupt.`);
    return true;
  }
  const lot = Math.max(1, Math.floor(prefs.lot / s.price));
  const side =
    action === "buy" ? (held < 0 ? "cover" : "buy") : held > 0 ? "sell" : "short";
  const closing = side === "cover" || side === "sell";
  host.send({
    type: "trade",
    ticker: s.id,
    side,
    shares: closing ? Math.min(lot, Math.abs(held)) : lot,
  });
  return true;
}

/** Shows trade results, fills and alerts on the tracker. */
export function trackerNotice(text: string) {
  say(text);
}

export function receiveTracker(next: MarketReport) {
  report = next;
  if (next.phase !== lastPhase) {
    const crash = ["panic", "recession", "depression", "recovery"].includes(next.phase);
    if (crash)
      banner(
        next.phase === "panic"
          ? `${next.crash ?? "Market crash"}!`
          : PHASE_NAMES[next.phase],
        {
          panic: "Trading halted. Everything is falling.",
          recession: "Earnings −15%. Ammo and services +10%. Shorts banned.",
          depression: "Earnings −30%. Ammo and services +25%. A company will fail.",
          recovery: "Prices are climbing back.",
        }[next.phase as "panic"],
      );
    lastPhase = next.phase;
  }
  paint();
}
function banner(title: string, text: string) {
  const el = $("marketBanner");
  if (!el) return;
  el.querySelector("strong")!.textContent = title;
  el.querySelector("span")!.textContent = text;
  el.dataset.phase = report?.phase;
  el.hidden = false;
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => (el.hidden = true), 8000);
}

export function paint() {
  const tracker = $("marketTracker");
  if (!tracker || !report) return;
  const now = performance.now(),
    r = report;
  const choosing = sheet || (!!selected && now < selectedUntil);
  let mode = prefs.mode;
  if (choosing && !narrow()) mode = "full";
  if (choosing && mode === "off") mode = "compact";
  if (narrow() && mode === "full") mode = "compact";
  tracker.hidden = mode === "off";
  if ($("flightHUD")?.hidden || mode === "off") return;
  tracker.dataset.mode = mode;
  tracker.dataset.phase = r.phase;
  const text = (id: string, value: string) => {
    const el = $(id);
    if (el && el.textContent !== value) el.textContent = value;
  };
  const color = (el: HTMLElement | null, n: number) => {
    el?.classList.toggle("up", n > 0.0005);
    el?.classList.toggle("down", n < -0.0005);
  };
  const change = history.change("PNX");
  text("trackerIndex", formatPrice(r.index));
  text("trackerChange", formatChange(change));
  color($("trackerChange"), change);
  const held = r.stocks.some((s) => s.position);
  text(
    "trackerProfit",
    held ? `${r.unrealized < 0 ? "−" : "+"}${formatBucks(Math.abs(r.unrealized))}` : "",
  );
  color($("trackerProfit"), r.unrealized);
  const mover = r.stocks.reduce((a, b) =>
    Math.abs(history.change(b.id)) > Math.abs(history.change(a.id)) ? b : a,
  );
  const downturn = r.phase !== "normal" && r.phase !== "boom";
  text(
    "trackerNote",
    now < messageUntil
      ? message
      : downturn
        ? `${PHASE_NAMES[r.phase].toUpperCase()} ${clock(r.left)}${r.halt ? " · HALTED" : ""}`
        : `${mover.id} ${formatChange(history.change(mover.id))}${r.stress >= 50 ? ` · FEAR ${Math.round(r.stress)}` : ""}`,
  );
  const spark = $<HTMLCanvasElement>("trackerSpark");
  if (spark) drawChart(spark, history.samples("PNX"));
  if (mode === "full") {
    const sorted = [...r.stocks].sort(
      (a, b) => Number(!!b.position) - Number(!!a.position),
    );
    const list = $("trackerRows")!;
    sorted.forEach((s, i) => {
      const line = lines.get(s.id)!;
      if (list.children[i] !== line.row) list.insertBefore(line.row, list.children[i] ?? null);
      const move = history.change(s.id);
      line.cells[1].textContent = s.delisted ? "—" : formatPrice(s.price);
      line.cells[2].textContent = s.position
        ? `${s.position.shares < 0 ? "S " : ""}${s.position.profit < 0 ? "−" : "+"}${formatBucks(Math.abs(s.position.profit))}`
        : formatChange(move);
      color(line.cells[2], s.position ? s.position.profit : move);
      line.row.classList.toggle("selected", choosing && s.id === selected);
      line.row.classList.toggle("held", !!s.position);
      line.row.classList.toggle("flash-up", s.moved > 0.004);
      line.row.classList.toggle("flash-down", s.moved < -0.004);
    });
  }
  const actions = $("trackerSheet");
  if (actions) actions.hidden = !sheet;
  if (sheet && selected) {
    const s = r.stocks.find((x) => x.id === selected)!;
    const shares = s.position?.shares ?? 0;
    text("sheetStock", `${s.id} ₱${formatPrice(s.price)}${shares ? ` · ${shares}` : ""}`);
    text("sheetBuy", shares < 0 ? "Cover" : "Buy");
    text("sheetSell", shares > 0 ? "Sell" : "Short");
  }
  text(
    "trackerKeys",
    choosing && !touch() ? `[ ] pick · = buy · − sell/short · 0 close · ${formatBucks(prefs.lot)} lots` : "",
  );
}
