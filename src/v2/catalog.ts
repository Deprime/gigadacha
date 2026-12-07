import catalog from "../../design/mining/catalog.v2.json";

export type EquipmentId = keyof typeof catalog.equipment;
export interface EquipmentSpec {
  name: string;
  installLabel: string;
  visual: string;
  category: string;
  footprint: number[];
  powerDraw: number;
  powerOutput?: number;
  coolingCPerMinute?: number;
  heatCPerMinute?: number;
  output?: { resource: string; perMinute: number; bufferCapacity: number };
  buildCost?: { credits: number };
}
export const equipment: Record<EquipmentId, EquipmentSpec> = catalog.equipment;
for (const [id,spec] of Object.entries(equipment)) {
  if (!spec.name.trim() || !spec.visual.trim() || spec.footprint.length !== 2 ||
      !spec.footprint.every(n => Number.isSafeInteger(n) && n > 0) ||
      (spec.buildCost && (!Number.isSafeInteger(spec.buildCost.credits) || spec.buildCost.credits < 0)))
    throw Error("Некорректное описание оборудования: " + id);
}
export const buildableIds = (Object.keys(equipment) as EquipmentId[]).filter(id => equipment[id].buildCost !== undefined);
