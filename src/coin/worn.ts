import { relicType, type RelicSlot } from "./core/relics";

/** Relic types on show, by place. A choice for this browser only. */
export type Worn = Partial<Record<RelicSlot, string>>;
const KEY = "sppc-worn-v1";
export function loadWorn(): Worn {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Worn;
    return Object.fromEntries(
      Object.entries(saved).filter(([slot, id]) => relicType(id)?.slot === slot),
    );
  } catch {
    return {};
  }
}
export function saveWorn(worn: Worn) {
  try {
    localStorage.setItem(KEY, JSON.stringify(worn));
  } catch {
    // Worn for this visit only.
  }
}
/** Takes off anything the wallet no longer owns. */
export const stillOwned = (worn: Worn, owned: ReadonlySet<string>): Worn =>
  Object.fromEntries(Object.entries(worn).filter(([, id]) => owned.has(id)));
