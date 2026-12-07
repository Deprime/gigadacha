import generator from "./art/generator.webp";
import gpu from "./art/gpu.webp";
import cooler from "./art/cooler.webp";
import rotor from "./art/rotor.webp";
import { equipment } from "../../v2/catalog";

type Visual = { url: string; rotor?: { url: string; x: number; y: number; size: number } };
export const equipmentVisuals: Record<string, Visual> = {
  generator: {url:generator}, gpu: {url:gpu},
  cooler: {url:cooler, rotor:{url:rotor,x:.007,y:-.42,size:.49}},
};
for (const spec of Object.values(equipment)) {
  if (!Object.hasOwn(equipmentVisuals,spec.visual)) throw Error("Нет графического ресурса: " + spec.visual);
}
