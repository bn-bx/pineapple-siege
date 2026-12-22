export type Rarity = "common" | "rare" | "epic" | "legendary";
export type RelicSlot = "jet" | "truck" | "god";
export interface RelicType {
  id: string;
  name: string;
  rarity: Rarity;
  /** Most that can ever be minted; 0 means unlimited. */
  supply: number;
  /** The supply limit is per year instead of forever. */
  yearly?: boolean;
  source: string;
  /** Where it can be worn. */
  slot?: RelicSlot;
  /** Made at the forge from this many of another relic. */
  forge?: { from: string; count: number };
}
/** FROZEN once released: supplies are a promise to players. */
export const RELICS: readonly RelicType[] = [
  { id: "eye-shard", name: "God's Eye Shard", rarity: "epic", supply: 500, source: "Shattering the God's eye" },
  { id: "god-crown", name: "Crown of the Enraged God", rarity: "legendary", supply: 100, source: "Angering the God", slot: "god" },
  { id: "castle-banner", name: "Castle Banner", rarity: "rare", supply: 2000, source: "Leveling a castle", slot: "jet" },
  { id: "town-bell", name: "Town Bell", rarity: "rare", supply: 2000, source: "Leveling a town" },
  { id: "monster-tooth", name: "Monster Tooth", rarity: "common", supply: 5000, source: "Defeating monsters" },
  { id: "hell-ticket", name: "Hell Ticket", rarity: "common", supply: 0, source: "First trip through the toilet" },
  { id: "golden-plunger", name: "Golden Plunger", rarity: "legendary", supply: 50, source: "Pure luck", slot: "truck" },
  { id: "santa-hat", name: "Santa's Lost Hat", rarity: "epic", supply: 1000, yearly: true, source: "Defeating monsters at Christmas", slot: "jet" },
  { id: "decree-seal", name: "Seal of the Decree", rarity: "rare", supply: 0, source: "Fulfilling the Weekly Decree" },
  { id: "monster-jaw", name: "Monster Jaw", rarity: "epic", supply: 0, source: "Forged", slot: "truck", forge: { from: "monster-tooth", count: 10 } },
  { id: "cathedral-bell", name: "Cathedral Bell", rarity: "epic", supply: 0, source: "Forged", slot: "truck", forge: { from: "town-bell", count: 3 } },
  { id: "royal-standard", name: "Royal Standard", rarity: "epic", supply: 0, source: "Forged", slot: "jet", forge: { from: "castle-banner", count: 5 } },
];
const byId = new Map(RELICS.map((r) => [r.id, r]));
export const relicType = (id: string) => byId.get(id);

export interface DropInput {
  castles: number;
  towns: number;
  eye: boolean;
  rage: boolean;
  monsters: number;
  christmas: boolean;
}
/** Relic ids found in a batch. Whole tens of monsters each get one chance. */
export function rollDrops(input: DropInput, random: () => number): string[] {
  const found: string[] = [];
  const roll = (id: string, chance: number, tries: number) => {
    for (let i = 0; i < tries; i++) if (random() < chance) found.push(id);
  };
  const tens = Math.floor(input.monsters / 10);
  roll("god-crown", 0.05, Number(input.rage));
  roll("golden-plunger", 0.001, 1);
  roll("eye-shard", 0.25, Number(input.eye));
  roll("castle-banner", 0.1, input.castles);
  roll("town-bell", 0.08, input.towns);
  if (input.christmas) roll("santa-hat", 0.02, tens);
  roll("monster-tooth", 0.01, tens);
  return found;
}
/** A relic's label, such as "God's Eye Shard #0042 / 500". */
export function relicLabel(relic: { type: string; serial: number }) {
  const type = relicType(relic.type);
  return `${type?.name ?? relic.type} #${String(relic.serial).padStart(4, "0")}${
    type?.supply ? ` / ${type.supply.toLocaleString("en-US")}` : ""
  }`;
}
