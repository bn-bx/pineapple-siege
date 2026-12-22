import { keyOf, sha256, utf8 } from "./encoding";

/**
 * Usernames are computed from the wallet key. FROZEN: changing either list
 * renames every player, so a new list needs a new version instead.
 */
export const ADJECTIVES =
  `Briny Pickled Sweet Golden Spiky Tangy Radioactive Molten Enraged Holy Candied Porcelain Salty Sour Juicy Prickly
Crispy Toasted Smoky Frosted Glazed Caramel Fermented Zesty Peppery Sticky Crunchy Ripe Overripe Tropical Volcanic Thunderous
Supersonic Explosive Armored Rocketing Airborne Grounded Drifting Diving Soaring Rumbling Roaring Screaming Whistling Buzzing Glowing Flaming
Smoldering Charred Frozen Snowy Festive Jolly Merry Grumpy Furious Sleepy Dizzy Wobbly Bouncy Sneaky Brave Mighty
Tiny Giant Colossal Ancient Forgotten Cursed Blessed Sacred Royal Noble Humble Rogue Feral Wild Rusty Shiny
Polished Cracked Crumbling Shattered Unbreakable Bulletproof Medieval Haunted Mystic Cosmic Lunar Solar Stormy Foggy Muddy Sandy
Rocky Mossy Leafy Wooden Stony Marble Concrete Iron Bronze Silver Velvet Leathery Fuzzy Slimy Slippery Magnetic
Atomic Nuclear Laser Turbo Hyper Mega Quantum Infernal Hellish Heavenly Flushed Clogged Plunging Leaky Bubbling Triumphant`.split(
    /\s+/,
  );
export const NOUNS =
  `Pineapple Pickle Toilet God Monster Castle Nuke Beam Mixer Truck Fly Jet Crater Windmill Harbor Villager
Snowman Eggnog Plunger Crown Banner Bell Tooth Shard Throne Tower Keep Gate Drawbridge Dungeon Moat Rampart
Turret Cannon Catapult Rocket Missile Bomb Warhead Fireball Mushroom Cloud Explosion Shockwave Ember Inferno Volcano Lava
Portal Vortex Meteor Comet Moon Sun Star Aurora Storm Thunder Lightning Blizzard Tornado Wave Tide Reef
Island Lagoon Beach Palm Coconut Mango Papaya Banana Brine Jar Barrel Crate Anchor Pirate Parrot Seagull
Crab Lobster Shark Whale Octopus Turtle Goat Sheep Cow Rooster Goose Hamlet Town Farm Mill Bridge
River Waterfall Lake Swamp Forest Meadow Mountain Valley Boulder Pebble Brick Shingle Chimney Lantern Candle Torch
Knight Squire Jester King Queen Wizard Baron Peasant Sleigh Reindeer Elf Wreath Stocking Ornament Gingerbread Krampus`.split(
    /\s+/,
  );

const cache = new Map<string, string>();
/** The username for an address: the same key always gives the same name. */
export function nameOf(address: string): string {
  const known = cache.get(address);
  if (known) return known;
  const key = keyOf(address);
  if (!key) return "Unknown";
  const tag = utf8("sppc-name-v1");
  const input = new Uint8Array(tag.length + key.length);
  input.set(tag);
  input.set(key, tag.length);
  const h = sha256(input);
  const number = ((h[4] << 16) | (h[5] << 8) | h[6]) % 10000;
  const name = `${ADJECTIVES[((h[0] << 8) | h[1]) % ADJECTIVES.length]} ${
    NOUNS[((h[2] << 8) | h[3]) % NOUNS.length]
  } ${String(number).padStart(4, "0")}`;
  if (cache.size > 5000) cache.clear();
  cache.set(address, name);
  return name;
}
