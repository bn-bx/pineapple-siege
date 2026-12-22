import * as THREE from "three";
import type { Worn } from "../coin/worn";
import type { WorldData } from "../types";
import { santaHat } from "./christmas/costumes";

const metal = (color: string, emissive = "#000000") =>
  new THREE.MeshStandardMaterial({
    color,
    emissive,
    metalness: 0.35,
    roughness: 0.32,
  });
const matte = (color: string) =>
  new THREE.MeshStandardMaterial({
    color,
    roughness: 0.85,
    side: THREE.DoubleSide,
  });
function part(
  group: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x = 0,
  y = 0,
  z = 0,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = true;
  group.add(mesh);
  return mesh;
}

/** A cloth streaming back from a short mast; +z is forward. */
function banner(length: number, cloth: string, trim: string) {
  const g = new THREE.Group();
  const gold = metal("#e8b53a");
  part(g, new THREE.CylinderGeometry(0.06, 0.06, 1.9, 8), gold, 0, 0.95);
  part(g, new THREE.SphereGeometry(0.13, 10, 8), gold, 0, 1.95);
  const flag = new THREE.PlaneGeometry(length, 1.1, 14, 1);
  flag.rotateY(Math.PI / 2);
  flag.translate(0, 1.3, -length / 2);
  const mesh = part(g, flag, matte(cloth));
  // One stripe on each side, clear of the cloth so they don't flicker.
  const stripes = [-0.05, 0.05].map((x) => {
    const stripe = new THREE.PlaneGeometry(length, 0.2, 14, 1);
    stripe.rotateY(Math.PI / 2);
    stripe.translate(x, 1.3, -length / 2);
    return part(g, stripe, matte(trim));
  });
  g.userData.flags = [mesh, ...stripes];
  return g;
}
function plunger() {
  const g = new THREE.Group();
  const gold = metal("#ffe28a", "#8a6200");
  part(g, new THREE.CylinderGeometry(0.18, 0.4, 0.36, 18), gold, 0, 0.2);
  // A dark base, so it stands out from the yellow hood.
  part(g, new THREE.CylinderGeometry(0.46, 0.46, 0.06, 20), metal("#23282c"), 0, 0.03);
  g.scale.setScalar(1.3);
  part(g, new THREE.CylinderGeometry(0.06, 0.06, 1.15, 10), gold, 0, 0.95);
  part(g, new THREE.SphereGeometry(0.1, 10, 8), gold, 0, 1.55);
  return g;
}
function bell() {
  const g = new THREE.Group();
  const bronze = metal("#c98a34", "#2a1500");
  const profile = [
    [0, 0.95], [0.2, 0.92], [0.3, 0.72], [0.36, 0.4], [0.52, 0.12], [0.56, 0],
  ].map(([x, y]) => new THREE.Vector2(x, y));
  bronze.side = THREE.DoubleSide;
  part(g, new THREE.LatheGeometry(profile, 24), bronze, 0, 0.3);
  part(g, new THREE.SphereGeometry(0.14, 10, 8), bronze, 0, 0.28);
  const steel = metal("#555b61");
  for (const side of [-1, 1])
    part(g, new THREE.BoxGeometry(0.1, 1.5, 0.1), steel, side * 0.7, 0.7);
  part(g, new THREE.BoxGeometry(1.5, 0.1, 0.1), steel, 0, 1.42);
  return g;
}
/** Two rows of teeth round the truck's grille. */
function jaw() {
  const g = new THREE.Group();
  const gum = matte("#7d1f2b"),
    ivory = new THREE.MeshStandardMaterial({ color: "#f3ead0", roughness: 0.4 });
  for (const row of [1, -1]) {
    part(g, new THREE.BoxGeometry(2.5, 0.2, 0.34), gum, 0, row * 0.72);
    for (let i = 0; i < 7; i++) {
      const tooth = part(
        g,
        new THREE.ConeGeometry(0.15, i % 2 ? 0.42 : 0.6, 8),
        ivory,
        -1.05 + i * 0.35,
        row * (i % 2 ? 0.44 : 0.36),
        0.04,
      );
      if (row > 0) tooth.rotation.x = Math.PI;
    }
  }
  return g;
}
/** The God's crown, sized for a head 100 m across. */
function crown() {
  const g = new THREE.Group();
  const gold = metal("#ffc63a", "#6b3f00");
  gold.side = THREE.DoubleSide;
  part(g, new THREE.CylinderGeometry(128, 118, 46, 40, 1, true), gold, 0, 23);
  const gems = [metal("#d42a3c", "#5a0010"), metal("#2f8fe0", "#00264d")];
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2,
      x = Math.sin(a) * 126,
      z = Math.cos(a) * 126;
    part(g, new THREE.ConeGeometry(22, 84, 4), gold, x, 84, z).rotation.y = a;
    part(g, new THREE.SphereGeometry(9, 12, 10), gems[i % 2], x * 1.02, 26, z * 1.02);
  }
  return g;
}

/** Shows the player's chosen relics on the jet, the truck and the God. */
export class WornRelics {
  private parts: THREE.Object3D[] = [];
  private flags: THREE.Mesh[] = [];
  private base = new Map<THREE.Mesh, Float32Array>();
  private crown?: { object: THREE.Object3D; ids: number[] };
  private removedRevision = -1;
  constructor(
    private world: WorldData,
    private scene: THREE.Object3D,
    private jet: THREE.Object3D,
    /** The truck's sprung body, if there is a truck. */
    private truck?: THREE.Object3D,
  ) {}

  set(worn: Worn) {
    for (const p of this.parts) {
      p.removeFromParent();
      p.traverse((o) => {
        // Santa hats share cached materials, so only geometry is freed.
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    this.parts = [];
    this.flags = [];
    this.base.clear();
    this.crown = undefined;
    this.removedRevision = -1;
    const add = (
      parent: THREE.Object3D | undefined,
      object: THREE.Object3D,
      p: [number, number, number],
    ) => {
      if (!parent) return;
      object.position.set(...p);
      parent.add(object);
      this.parts.push(object);
      for (const flag of (object.userData.flags ?? []) as THREE.Mesh[]) {
        this.flags.push(flag);
        this.base.set(
          flag,
          (flag.geometry.attributes.position.array as Float32Array).slice(),
        );
      }
    };
    if (worn.jet === "castle-banner")
      add(this.jet, banner(4.5, "#a3202e", "#f2c14e"), [0, 0.7, -4.2]);
    if (worn.jet === "royal-standard")
      add(this.jet, banner(7.5, "#4b2a86", "#ffd75a"), [0, 0.7, -4.2]);
    if (worn.jet === "santa-hat") {
      const hat = santaHat(0.75, 1.9);
      hat.rotation.x = -0.4;
      add(this.jet, hat, [0, 1.1, -1.4]);
    }
    if (worn.truck === "golden-plunger") add(this.truck, plunger(), [0, 1.14, 4.45]);
    if (worn.truck === "cathedral-bell") add(this.truck, bell(), [0, 1.1, 4.4]);
    if (worn.truck === "monster-jaw") add(this.truck, jaw(), [0, 0.3, 5.3]);
    if (worn.god === "god-crown") this.addCrown(add);
  }
  private addCrown(
    add: (
      parent: THREE.Object3D,
      object: THREE.Object3D,
      p: [number, number, number],
    ) => void,
  ) {
    const site = this.world.sites.find((s) => s.kind === "pineapple-god");
    const figure = this.world.entities.filter((e) => e.visual?.role === "figure");
    // Hell hangs its island upside down; the God there isn't on a throne.
    if (!site || !figure.length || this.world.realm === "hell") return;
    const yaw = site.yaw ?? 0,
      object = crown();
    // The top of the head under the leaves, measured from the statue model.
    const at = new THREE.Vector3(0, 838, -80)
      .applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw)
      .add(new THREE.Vector3().fromArray(site.p));
    object.rotation.y = yaw;
    add(this.scene, object, at.toArray());
    const top = Math.max(...figure.map((e) => e.p[1] + e.s[1]));
    this.crown = {
      object,
      ids: figure.filter((e) => e.p[1] + e.s[1] > top - 60).map((e) => e.id),
    };
  }

  update(elapsed: number, removed: ReadonlySet<number>, revision: number) {
    if (this.crown && revision !== this.removedRevision) {
      this.removedRevision = revision;
      this.crown.object.visible = !this.crown.ids.some((id) => removed.has(id));
    }
    for (const flag of this.flags) {
      const base = this.base.get(flag)!,
        position = flag.geometry.attributes.position;
      // Cloth ripples more the further it is from the mast.
      for (let i = 0; i < position.count; i++) {
        const z = base[i * 3 + 2];
        position.setX(
          i,
          base[i * 3] + Math.sin(elapsed * 13 + z * 1.9) * Math.min(0.34, -z * 0.1),
        );
      }
      position.needsUpdate = true;
    }
  }
}
