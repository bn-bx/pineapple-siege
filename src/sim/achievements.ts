import type { SiteKind } from "../coin/core/rules";
import type {
  AchievementMessage,
  Entity,
  StatueRole,
  WorldData,
} from "../types";

/** Part of a site's blocks that must go before it counts as leveled. */
export const LEVELED_FRACTION = 0.8;

function siteKind(site: WorldData["sites"][number]): SiteKind {
  switch (site.kind) {
    case "castle":
    case "small-castle":
      return site.kind;
    case "bridge":
    case "crossing":
      return "bridge";
    case "town":
    case "hamlet":
      return site.kind === "town" || site.town ? "town" : "hamlet";
    default:
      return "other";
  }
}

/**
 * Notices the things worth a coin and reports each once. It knows nothing
 * about coins, and damage already in a loaded save is never reported.
 */
export class Achievements {
  private siteOf = new Map<number, number>();
  private total: number[] = [];
  private gone: number[] = [];
  private leveled: boolean[] = [];
  private eyeGone = false;

  constructor(
    private world: WorldData,
    removed: ReadonlySet<number>,
    private emit: (message: AchievementMessage) => void,
  ) {
    const siteByAssembly = new Map<string, number>();
    world.sites.forEach((site, index) => {
      this.total[index] = this.gone[index] = 0;
      if (site.kind === "pineapple-god") return;
      for (const a of site.assemblies) siteByAssembly.set(a, index);
    });
    for (const e of world.entities) {
      if (e.kind !== "block") continue;
      const site = siteByAssembly.get(e.assembly);
      if (site === undefined) continue;
      this.siteOf.set(e.id, site);
      this.total[site]++;
      if (removed.has(e.id)) this.gone[site]++;
    }
    world.sites.forEach((_, i) => {
      this.leveled[i] = !this.total[i] || this.fallen(i);
    });
  }
  private fallen(site: number) {
    return this.gone[site] / this.total[site] >= LEVELED_FRACTION;
  }
  removed(e: Entity, role?: StatueRole) {
    if (role === "eye" && !this.eyeGone) {
      this.eyeGone = true;
      this.emit({ type: "achievement", kind: "eye" });
    }
    const site = this.siteOf.get(e.id);
    if (site === undefined || this.leveled[site]) return;
    this.gone[site]++;
    if (!this.fallen(site)) return;
    this.leveled[site] = true;
    this.emit({
      type: "achievement",
      kind: "site",
      site,
      siteKind: siteKind(this.world.sites[site]),
    });
  }
  enraged() {
    this.emit({ type: "achievement", kind: "rage" });
  }
  defeated(kind: "monster" | "fly") {
    this.emit({ type: "achievement", kind });
  }
}
