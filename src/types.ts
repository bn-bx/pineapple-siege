export type TreeSpecies = "pine" | "broadleaf" | "riverside" | "palm";
import type { CivilianPopulation } from "./civilian-morale";
import type { EconomyView } from "./economy/earnings";
import type { Wallet } from "./economy/wallet";
export type ProjectileWeapon = "cannon" | "nuke";
export type WeaponId = ProjectileWeapon | "laser" | "gravityBomb";
export interface GravityBombState {
  id: number;
  p: Vec3;
  age: number;
  phase: "falling" | "pulling" | "bursting";
}
export interface LaserProfile {
  radius: number;
  depth: number;
  beamRadius: number;
  brightness: number;
}
export interface LaserStrike {
  profile?: LaserProfile;
  id: number;
  p: Vec3;
  age: number;
  phase: "charging" | "burning" | "finishing";
  pending?: number[];
}
export interface LaserWork {
  section: number;
  targets: { p: Vec3; progress: number; radius?: number; depth?: number }[];
}
export interface FirePatch {
  id: number;
  p: Vec3;
  radius: number;
  height: number;
  age: number;
  seed: number;
}
export interface NuclearFireState {
  patches: FirePatch[];
  clock: number;
  creatureClock: number;
  exposures: [number, number, number][];
}
export type NukeYield = "local" | "castle" | "valley";
export interface DestructionSettings {
  bodies: number;
  fragments: number;
  cosmetics: number;
  rubble: number;
  noCooldown: boolean;
  nukeScale: number;
  laserSize: number;
  laserDepth: number;
  laserBrightness: number;
}
export interface BlastProfile {
  damageRadius: number;
  craterRadius: number;
  depth: number;
  cloudHeight: number;
  bodyLimit: number;
  scatterMin: number;
  scatterMax: number;
  ejecta: number;
}
export type CameraMode = "chase" | "cinematic" | "photo" | "death";
export type CRTMode = "off" | "subtle" | "retro";

export interface Preferences {
  crtMode?: CRTMode;
  revision?: number;
  quality?: string;
  renderDistance?: number;
  reduceEffects?: boolean;
  reduceShake?: boolean;
  volume?: number;
  mute?: boolean;
  showPerf?: boolean;
  holdTime?: boolean;
  reverseX: boolean;
  reverseY: boolean;
  sensitivity: number;
  nukeYield: NukeYield;
  destruction?: DestructionSettings;
  monsterCount?: number;
}
export interface MonsterFragment {
  part: number;
  p: Vec3;
  q: Quat;
}
export interface MonsterState {
  /** Optional wreckage cleanup lifecycle; defeated records remain for game state. */
  cleanupAge?: number;
  cleanupScale?: number;
  cleared?: boolean;
  fragments?: MonsterFragment[];
  /** Root orientation for a defeated monster retained as fallen wreckage. */
  ragdoll?: Quat;
  id: number;
  p: Vec3;
  yaw: number;
  health: number;
  defeated: boolean;
  phase: number;
  windup: number;
  stagger: number;
}
export interface FlyState {
  id: number;
  p: Vec3;
  v: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  health: number;
  defeated: boolean;
  mode: "roam" | "chase" | "windup" | "lunge" | "recovery";
  timer: number;
  deathAge: number;
  phase: number;
}
export interface MonsterSpike {
  id: number;
  age: number;
  p: Vec3;
  v: Vec3;
}
export interface DestructionJob {
  p: Vec3;
  yield: NukeYield;
  phase: "terrain" | "entities" | "support";
  cursor: number;
  chunks: readonly number[];
  entities: readonly number[];
  assemblies: string[];
  fragments: number;
  profile: BlastProfile;
  seed: number;
  excavation: number;
  supportQueue?: number[][];
}
export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type StatueRole = "figure" | "eye" | "throne" | "stairs" | "rock";
export interface StatueReaction {
  eyeGlowRemaining: number;
  enraged: boolean;
}
export type Material =
  | "stone"
  | "wood"
  | "foliage"
  | "earth"
  | "rock"
  | "plaster"
  | "roof"
  | "sandstone"
  | "slate"
  | "window"
  | "porcelain";
export interface Entity {
  id: number;
  kind: "block" | "tree" | "rock";
  p: Vec3;
  s: Vec3;
  material: Material;
  assembly: string;
  foundation: boolean;
  supports: number[];
  variant: number;
  treeSpecies?: TreeSpecies;
  visual?: {
    anatomyRevision?: number;
    sculptOwner?: number;
    sculptRevision?: string;
    modelOwner?: number;
    shape:
      | "box"
      | "ellipsoid"
      | "sector"
      | "pineapple"
      | "hero-head"
      | "hero-torso"
      | "hero-neck"
      | "hero-mouth"
      | "portal-stone"
      | "leaf"
      | "diamond"
      | "rock";
    band: number;
    azimuth: number;
    size: Vec3;
    rotation: Vec3;
    offset: Vec3;
    color: string;
    role?: StatueRole;
  };
}
export interface CivilianSpawn {
  id: number;
  home: string;
  settlement: string;
  p: Vec3;
}
export type CivilianMood = "walk" | "flee" | "cheer" | "sad";
export interface CivilianState {
  id: number;
  p: Vec3;
  yaw: number;
  alive: boolean;
  mood: CivilianMood;
  phase: number;
}
export interface SettlementState {
  id: string;
  cheer: number;
  sad: number;
  threatened: boolean;
}
export interface CastleSite {
  layout?: "rectangular" | "courtyard" | "stepped";
  id: string;
  p: Vec3;
  bounds: { min: [number, number]; max: [number, number] };
  assemblies: string[];
  grand: boolean;
  turn: number;
  landmarks: { gate: Vec3; keep: Vec3; towers: Vec3[] };
}
export type GenerationPreset = "B" | "H" | "R" | "W";
export interface GenerationRequest {
  seed: number;
  generatorVersion?: number;
  preset?: GenerationPreset;
}
export interface MainlandMask {
  grid: number;
  step: number;
  cells: Uint8Array;
}
export interface RegionFields {
  grid: number;
  step: number;
  moisture: Uint8Array;
  exposure: Uint8Array;
  woodland: Uint8Array;
  biome: Uint8Array;
  coast: Uint8Array;
}
export interface FlightCorridor {
  id: string;
  width: number;
  clearance: number;
  points: Vec3[];
}
export interface LakeData {
  id: string;
  center: [number, number];
  radius: number;
  level: number;
  outline: [number, number][];
  outlet: Vec3;
  riverId: string;
}
export interface WaterfallData {
  id: string;
  riverId: string;
  top: Vec3;
  bottom: Vec3;
  width: number;
}
export interface RiverData {
  widths?: number[];
  id: string;
  width: number;
  points: Vec3[];
}
export interface WorldData {
  portalAnchor?: Vec3;
  shapeFamily?: string;
  /** PS8: a second coast family mixed into the outline, by weight. */
  shapeBlend?: { family: string; weight: number } | null;
  /** PS8: uninhabited offshore islands (centre x/z, radius in metres). */
  offshoreIslands?: {
    kind: "hill" | "cay" | "stacks" | "atoll";
    p: [number, number];
    extent: number;
  }[];
  regions?: RegionFields;
  mainland?: MainlandMask;
  flightCorridors?: FlightCorridor[];
  lakes?: LakeData[];
  waterfalls?: WaterfallData[];
  realm?: "surface" | "hell";
  portal?: {
    x: number;
    z: number;
    y: number;
    radius: number;
    ids: number[];
    clearedTrees?: number[];
    yaw?: number;
    base?: Vec3;
    top?: number;
    exit?: number;
    water?: [number, number];
    retired?: number[];
  };
  landscapeProfile?: "mountainous" | "rolling woodland" | "broad lowland";
  passes?: { p: Vec3; radius: number }[];
  generatorVersion?: number;
  generationPreset?: GenerationPreset;
  castles?: CastleSite[];
  rivers?: RiverData[];
  roadConnections?: [string, string][];
  heightFiles?: string[];
  civilians?: CivilianSpawn[];
  version: number;
  seed: number;
  size: number;
  step: number;
  grid: number;
  chunkSize: number;
  castle: Vec3;
  castleBounds: { min: [number, number]; max: [number, number] };
  landmarks: { gate: Vec3; keep: Vec3; towers: Vec3[] };
  banners: { owner: number; p: Vec3; s: Vec3; yaw?: number }[];
  bridge: [number, number];
  spawn: Vec3;
  paths: [number, number][][];
  lights: { owner: number; p: Vec3 }[];
  structureCount: number;
  castleCount: number;
  sites: {
    id: string;
    kind: string;
    p: Vec3;
    radius: number;
    bounds: { min: [number, number]; max: [number, number] };
    assemblies: string[];
    town?: boolean;
    yaw?: number;
  }[];
  entities: Entity[];
}
export interface InputState {
  x: number;
  y: number;
  throttle: number;
  bank: number;
  boost: boolean;
  fire: boolean;
  /** Truck turret aim from the mouse: yaw right of the heading, and pitch. */
  aimYaw?: number;
  aimPitch?: number;
  /** Truck crosshair ray: the chase camera's position and view direction. */
  aimFrom?: Vec3;
  aimDir?: Vec3;
}
export interface PlaneState {
  p: Vec3;
  v: Vec3;
  yaw: number;
  pitch: number;
  roll: number;
  speed: number;
  /** Positive while awaiting manual respawn; zero while flying. */
  crashed: number;
  /** Disabled and burning, but still moving toward its final impact. */
  falling?: boolean;
  boundary: boolean;
  /** Ground mode drives the monster concrete truck; absent means flying. */
  mode?: VehicleMode;
  /** The truck is parachuting down after leaving the aircraft. */
  chute?: boolean;
  /** Seconds left of the rocket climb out of the truck. */
  launch?: number;
  /** Seconds left of protection from fire, monsters, flies and lasers. */
  shield?: number;
  /** Vehicle health, 0..VEHICLE.maxHealth; absent means full. */
  health?: number;
  /** Seconds since the vehicle last took damage. */
  hurtAge?: number;
  /** Truck only: the jet boosters are firing. */
  boosting?: boolean;
  /** Truck only: floating on water. */
  wading?: boolean;
  /** Truck only: front-wheel steering (-1..1, positive turns right). */
  steer?: number;
  /** Truck only: sideways slide speed (m/s), positive toward the truck's left. */
  slip?: number;
  /** Truck only: sprung-body heave (m), negative when squashed on landing. */
  heave?: number;
  /** Truck only: world yaw and pitch the turret is aiming along. */
  aimYaw?: number;
  aimPitch?: number;
  /**
   * Truck only: world yaw and pitch of the mouse look, which steers the
   * camera. The turret then aims at whatever that view lands on.
   */
  lookYaw?: number;
  lookPitch?: number;
}
export type VehicleMode = "air" | "ground";
export interface BodyView {
  id: number;
  p: Vec3;
  q: Quat;
  s: Vec3;
  material: Material;
  kind: "chunk" | "tree" | "rock";
  source: number;
  /** One of four solid roof wedges; absent for an intact section. */
  roofPart?: number;
  /** Sculpted owners only: which slice of the source sculpture this piece is. */
  piece?: number;
}
export interface TerrainPatch {
  indices: Uint32Array;
  values: Float32Array;
  chunks: number[];
  revision: number;
}
export interface Ruin {
  id: number;
  p: Vec3;
  q: Quat;
  s: Vec3;
  material: Material;
  kind: "chunk" | "tree" | "rock";
  source: number;
  /** One of four solid roof wedges; absent for an intact section. */
  roofPart?: number;
  /** Sculpted owners only: which slice of the source sculpture this piece is. */
  piece?: number;
  // Material volume survives pile consolidation, including during save capture.
  volume?: number;
  pile?: boolean;
}
export interface WorldDelta {
  type: "delta";
  revision: number;
  removed: number[];
  terrain?: TerrainPatch;
  settled: Ruin[];
  rubbleRemoved: number[];
  flood?: Uint32Array;
  dry?: Uint32Array;
}
export interface Explosion {
  type: "explosion";
  p: Vec3;
  water: boolean;
  power: number;
  seed: number;
  kind: "blast" | "crash" | "collapse" | "impact" | "nuke" | "fuel";
  profile?: BlastProfile;
  yield?: NukeYield;
}
export interface FragmentEffect {
  type: "fragments";
  p: Vec3;
  origin: Vec3;
  material: Material;
  seed: number;
  count: number;
  speed: number;
  spread: number;
}
export interface SimulationSnapshot {
  /** Pineapple bucks; absent when the simulation runs without a wallet. */
  economy?: EconomyView;
  statueReaction?: StatueReaction;
  statueRageNoticeRemaining?: number;
  fires?: FirePatch[];
  fuel?: import("./sim/crash-fuel").FuelDrop[];
  epoch?: number;
  slot?: number;
  packedMotion?: PackedMotion;
  type: "snapshot";
  tick: number;
  time: number;
  plane: PlaneState;
  hour: number;
  /** Whole game days elapsed; advances the moon. */
  day?: number;
  aim: Vec3 | null;
  weapon: WeaponId;
  nukeYield: NukeYield;
  cooldowns: Record<WeaponId, number>;
  lasers: LaserStrike[];
  gravityBombs?: GravityBombState[];
  projectiles: {
    id: number;
    p: Vec3;
    v: Vec3;
    weapon: ProjectileWeapon;
    yield: NukeYield;
  }[];
  population: CivilianPopulation;
  civilians: CivilianState[];
  settlements: SettlementState[];
  flies?: FlyState[];
  monsters: MonsterState[];
  monsterSpikes: MonsterSpike[];
  monsterCount: number;
  bodies: BodyView[];
  packedBodies?: PackedBodies;
  stats: {
    stageMS?: Record<string, number>;
    worstStep?: {
      tick: number;
      time: number;
      ms: number;
      stages: Record<string, number>;
    };
    saveSliceMS?: number;
    snapshotMS?: number;
    packetPoolBusy?: number;
    packetPoolBytes?: number;
    stepMS?: number;
    stepSamples?: number[];
    physicsMS: number;
    destructionMS: number;
    pendingJobs: number;
    bodies: number;
    ballistic: number;
    ruins: number;
    removed: number;
    shots: number;
    revision: number;
    terrainHeightJournalDataBytes?: number;
  };
}
export interface PackedMotion {
  fragmentCount?: number;
  buffer: ArrayBuffer;
  counts: [number, number, number, number];
}
export interface PackedBodies {
  count: number;
  buffer: ArrayBuffer;
}
export interface SupportJob {
  name: string;
  origin: Vec3;
  coarse: number;
  budget: number;
  ownerSeed?: number;
  phase: "foundations" | "links" | "falling" | "emit";
  cursor: number;
  alive: number[];
  connected: number[];
  clusters: number[][];
}
export interface SaveSection {
  /** Exact global indices when Float32 pairs cannot represent the far grid. */
  terrainIndices?: Uint32Array;
  id: number;
  terrain: Float32Array;
  dry: Uint32Array;
  ruins: Ruin[];
  removedRuins: number[];
}
export interface SaveSnapshot {
  terrainIndices?: Uint32Array;
  statueReaction?: StatueReaction;
  nuclearFire?: NuclearFireState;
  moving?: PackedBodies;
  incremental?: boolean;
  capture?: number;
  sections?: SaveSection[];
  sectioned?: boolean;
  supportJobs?: SupportJob[];
  generatorVersion?: number;
  generationPreset?: GenerationPreset;
  destruction?: DestructionSettings;
  version: number;
  worldVersion: number;
  seed: number;
  revision: number;
  hour: number;
  day?: number;
  // Packed [sample index, height, ...]; accept older version-3 tuple saves on read.
  terrain: Float32Array | [number, number][];
  removed: number[];
  ruins: Ruin[];
  pendingJobs: DestructionJob[];
  lasers: LaserStrike[];
  laserWork: LaserWork[];
  laserSupport: string[];
  laserCooldown: number;
  laserDry: Uint32Array;
  vaporized: number[];
  civilians?: CivilianState[];
  settlements?: SettlementState[];
  flies?: FlyState[];
  monsters?: MonsterState[];
}
export type GameCommand =
  | {
      type: "init";
      epoch?: number;
      world: WorldData;
      heights: ArrayBuffer;
      save?: SaveSnapshot;
      debug?: boolean;
      destruction?: DestructionSettings;
      monsterCount?: number;
      /** The global pineapple-bucks wallet; omitted means weapons are free. */
      wallet?: Wallet;
    }
  | { type: "buyUpgrade"; id: import("./economy/pricing").UpgradeId }
  | {
      type: "service";
      id: import("./economy/pricing").ServiceId;
      /** Fast travel destination (x, z). */
      to?: [number, number];
    }
  | { type: "buyItem"; id: string }
  | {
      type: "equip";
      slot: import("./economy/pricing").ItemSlot;
      id?: string;
    }
  | { type: "gadget" }
  | { type: "buyGems"; id: import("./economy/pricing").GemBundleId }
  | { type: "openCrate"; count: number }
  | { type: "exchangeDust" }
  | {
      type: "trade";
      ticker: import("./economy/stocks").Ticker;
      side: "buy" | "sell" | "short" | "cover";
      shares: number;
    }
  | { type: "closePositions" }
  | {
      type: "setOrders";
      ticker: import("./economy/stocks").Ticker;
      stop?: number;
      take?: number;
    }
  | {
      type: "setAlert";
      ticker: import("./economy/stocks").Ticker;
      price?: number;
    }
  | { type: "buyTip" }
  /** Debug builds only: force a crash or add market stress. */
  | { type: "debugMarket"; stress?: number; phase?: "panic" | "skip" }
  | { type: "daily"; day: number }
  | { type: "revive" }
  | { type: "input"; input: InputState }
  | { type: "pause"; paused: boolean }
  | { type: "weapon"; weapon: WeaponId }
  | { type: "nukeYield"; value: NukeYield }
  | { type: "destructionSettings"; value: DestructionSettings }
  | { type: "monsterCount"; value: number }
  | { type: "respawn" }
  | { type: "vehicleMode"; mode: VehicleMode }
  | { type: "setPlane"; plane: PlaneState; grace?: number }
  | { type: "reset" }
  | { type: "save"; request: number; port?: MessagePort }
  | { type: "saveAck"; capture: number }
  | {
      type: "recycleMotion";
      epoch: number;
      slot: number;
      bodies: ArrayBuffer;
      actors: ArrayBuffer;
    }
  | { type: "hour"; hour: number }
  | { type: "holdTime"; hold: boolean }
  | { type: "debugBlast"; p: Vec3; yield?: NukeYield }
  | { type: "debugLaser"; p: Vec3 }
  | { type: "debugPlane"; p: Vec3; yaw: number; pitch: number }
  | { type: "debugStep"; steps: number };
export interface ContactSound {
  type: "contactSound";
  p: Vec3;
  material: Material;
  energy: number;
  action: "fracture" | "impact" | "settle" | "roll";
}
export type WorkerMessage =
  | { type: "earn"; amount: number; label: string; p?: Vec3 }
  | { type: "wallet"; wallet: Wallet }
  | { type: "market"; report: import("./economy/earnings").MarketReport }
  | {
      type: "marketNotice";
      text: string;
      kind: import("./economy/market").NoticeKind;
    }
  | { type: "crate"; results: import("./economy/earnings").CrateResult[] }
  | { type: "daily"; count: number; bucks: number; gems: number }
  /** Golden pineapple positions and the indices already collected. */
  | { type: "gold"; points: Vec3[]; collected: number[] }
  | { type: "portalEnter"; plane: PlaneState }
  | { type: "statueRage"; p: Vec3 }
  | { type: "settlementEvent"; p: Vec3; kind: "cheer" | "sad" }
  | { type: "vaporize"; p: Vec3; radius: number }
  | {
      type: "monsterEvent";
      p: Vec3;
      kind: "hit" | "defeat" | "throw" | "swipe";
    }
  | ContactSound
  | { type: "paused"; snapshot: SimulationSnapshot }
  | WorldDelta
  | Explosion
  | FragmentEffect
  | SimulationSnapshot
  | {
      type: "ready";
      removed: number[];
      ruins: Ruin[];
      heights: ArrayBuffer;
      flood: Uint32Array;
      waterMask?: Uint8Array;
      hour: number;
    }
  | { type: "saved"; request: number; save: SaveSnapshot; slices?: number[] }
  | { type: "error"; message: string }
  | { type: "resetDone" }
  | { type: "debugResult"; state: unknown };
