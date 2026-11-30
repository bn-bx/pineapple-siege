import type { MarketReport } from "../economy/earnings";
import type { Phase } from "../economy/stocks";

export interface Sample {
  value: number;
  phase: Phase;
}
/** Chart ranges: seconds between samples and how many are kept. */
export const RANGES = [
  { label: "2 min", every: 1, keep: 120 },
  { label: "15 min", every: 5, keep: 180 },
  { label: "1 hour", every: 15, keep: 240 },
] as const;

/** This session's price history, kept on the page and never saved. */
export class MarketHistory {
  private ticks = 0;
  private last = 0;
  private series = new Map<string, Sample[][]>();
  private extremes = new Map<string, { low: number; high: number; open: number }>();

  /** Adds a report; extra reports within a second only refresh the tip. */
  add(report: MarketReport, now = performance.now()) {
    if (this.ticks && now - this.last < 700) return;
    this.last = now;
    const put = (id: string, value: number) => {
      let ranges = this.series.get(id);
      if (!ranges) this.series.set(id, (ranges = RANGES.map(() => [])));
      RANGES.forEach((range, i) => {
        if (this.ticks % range.every) return;
        ranges![i].push({ value, phase: report.phase });
        if (ranges![i].length > range.keep) ranges![i].shift();
      });
      const e = this.extremes.get(id);
      if (!e) this.extremes.set(id, { low: value, high: value, open: value });
      else {
        e.low = Math.min(e.low, value);
        e.high = Math.max(e.high, value);
      }
    };
    put("PNX", report.index);
    put("WORTH", report.netWorth);
    for (const s of report.stocks) put(s.id, s.price);
    this.ticks++;
  }
  samples(id: string, range = 0) {
    return this.series.get(id)?.[range] ?? [];
  }
  session(id: string) {
    return this.extremes.get(id);
  }
  /** Fractional change over the last `seconds` (up to two minutes). */
  change(id: string, seconds = 60) {
    const list = this.samples(id);
    if (list.length < 2) return 0;
    const from = list[Math.max(0, list.length - 1 - seconds)].value;
    return from > 0 ? list[list.length - 1].value / from - 1 : 0;
  }
}
/** Shared by the tracker page and the in-flight tracker. */
export const history = new MarketHistory();

export const UP = "#62d98b",
  DOWN = "#ff7a6b";
export const formatPrice = (n: number) =>
  n >= 1000
    ? Math.round(n).toLocaleString("en-US")
    : n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "▲ 1.2%": direction never depends on color alone. */
export const formatChange = (change: number) =>
  `${change > 0.0005 ? "▲" : change < -0.0005 ? "▼" : "•"} ${Math.abs(change * 100).toFixed(1)}%`;

const SHADE: Partial<Record<Phase, string>> = {
  boom: "#62d98b22",
  panic: "#ff3b3b55",
  recession: "#ff7a6b26",
  depression: "#b0203a44",
  recovery: "#6aa8ff22",
};

/** Draws a line chart, shading crash phases when `detailed`. */
export function drawChart(
  canvas: HTMLCanvasElement,
  samples: Sample[],
  options: { detailed?: boolean; line?: number; color?: string } = {},
) {
  const w = canvas.clientWidth,
    h = canvas.clientHeight;
  if (!w || !h) return;
  const ratio = Math.min(2, devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * ratio)) canvas.width = Math.round(w * ratio);
  if (canvas.height !== Math.round(h * ratio)) canvas.height = Math.round(h * ratio);
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (samples.length < 2) {
    if (options.detailed) {
      ctx.fillStyle = "#ffffff80";
      ctx.font = "12px sans-serif";
      ctx.fillText("Waiting for prices…", 10, h / 2);
    }
    return;
  }
  const values = samples.map((s) => s.value);
  if (options.line !== undefined) values.push(options.line);
  let lo = Math.min(...values),
    hi = Math.max(...values);
  // Keep tiny wobbles looking tiny.
  const pad = Math.max((hi - lo) * 0.12, hi * 0.004, 0.01);
  lo -= pad;
  hi += pad;
  const right = options.detailed ? 58 : 1;
  const x = (i: number) => (i / (samples.length - 1)) * (w - right);
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  if (options.detailed) {
    let start = 0;
    for (let i = 1; i <= samples.length; i++) {
      if (i < samples.length && samples[i].phase === samples[start].phase) continue;
      const shade = SHADE[samples[start].phase];
      const end = Math.min(i, samples.length - 1);
      if (shade) {
        ctx.fillStyle = shade;
        ctx.fillRect(x(start), 0, Math.max(1, x(end) - x(start)), h);
        if (x(end) - x(start) > 70) {
          ctx.fillStyle = "#ffffffb0";
          ctx.font = "10px sans-serif";
          ctx.fillText(samples[start].phase.toUpperCase(), x(start) + 5, 13);
        }
      }
      start = i;
    }
    ctx.font = "11px sans-serif";
    for (let i = 0; i < 4; i++) {
      const v = lo + ((i + 0.5) / 4) * (hi - lo);
      ctx.strokeStyle = "#ffffff14";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y(v));
      ctx.lineTo(w - right, y(v));
      ctx.stroke();
      ctx.fillStyle = "#ffffff90";
      ctx.fillText(formatPrice(v), w - right + 6, y(v) + 4);
    }
    if (options.line !== undefined) {
      ctx.strokeStyle = "#f2b705";
      ctx.setLineDash([5, 4]);
      ctx.beginPath();
      ctx.moveTo(0, y(options.line));
      ctx.lineTo(w - right, y(options.line));
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
  const first = samples[0].value,
    last = samples[samples.length - 1].value;
  ctx.strokeStyle = options.color ?? (last >= first ? UP : DOWN);
  ctx.lineWidth = options.detailed ? 2 : 1.4;
  ctx.lineJoin = "round";
  ctx.beginPath();
  samples.forEach((s, i) => (i ? ctx.lineTo(x(i), y(s.value)) : ctx.moveTo(x(i), y(s.value))));
  ctx.stroke();
}
