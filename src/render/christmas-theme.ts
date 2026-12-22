import * as THREE from "three";
import { setBlastTheme } from "./explosion-palette";
import { setCloudTheme } from "./nuke-cloud";
import { christmas, XMAS } from "../christmas";

/** Christmas colours for weapon blasts and nuke particles. */
const CHRISTMAS_BLAST = {
  particles: ["#ffffff", "#e8f3ff", XMAS.red, XMAS.green, XMAS.gold, "#cfe3f5"],
  flash: "#fff2d8",
};
/** The mushroom cloud grows into a Christmas tree: green, gold garland, star leaves. */
const CHRISTMAS_CLOUD = { body: "#2f8a4a", band: "#d8b13a", leaf: "#fff1a8" };

/** Recolors every standard material in `root` whose color is `base`. */
function paint(root: THREE.Object3D | undefined, base: string, color: string) {
  // Compare through the same color conversion the materials went through.
  const from = new THREE.Color(base).getHex();
  root?.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    for (const m of Array.isArray(o.material) ? o.material : [o.material])
      if (m instanceof THREE.MeshStandardMaterial && m.color.getHex() === from)
        m.color.set(color);
  });
}

/**
 * Christmas mode paints the truck red and turns blasts and the mushroom cloud
 * festive. Changing the mode reloads the page, so this runs once per scene.
 */
export function applyChristmasTheme(truck?: THREE.Object3D) {
  if (!christmas()) return;
  paint(truck, "#f2b705", XMAS.red);
  setBlastTheme(CHRISTMAS_BLAST);
  setCloudTheme(CHRISTMAS_CLOUD);
}
