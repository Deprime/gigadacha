import catalog from "../../design/mining/catalog.v2.json";
import { creditUnits, minute, operatingPoint, type Action, type Workshop } from "./workshop";
import { ApiError } from "../api-error";

type Fields = Record<string, unknown>;
const { facility, equipment } = catalog;
const size = facility.width * facility.height;

function record(value: unknown): value is Fields {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
function integer(value: unknown, min: number, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= min && value <= max;
}
function equipmentId(id: unknown): id is keyof typeof equipment {
  return typeof id === "string" && Object.hasOwn(equipment, id);
}

export function parseAction(body: unknown): Action {
  if (record(body) && integer(body.cell, 0, size - 1)) {
    const { kind, cell, id, enabled } = body;
    const length = Object.keys(body).length;
    if (kind === "collect" && length === 2) return { kind, cell };
    if (kind === "install" && length === 3 && equipmentId(id)) return { kind, cell, id };
    if (kind === "switch" && length === 3 && typeof enabled === "boolean") return { kind, cell, enabled };
  }
  throw new ApiError(400, "Недопустимая команда мастерской");
}

function validCell(cell: unknown) {
  if (cell === null) return true;
  if (!record(cell) || Object.keys(cell).length !== 3 || !equipmentId(cell.id) || typeof cell.enabled !== "boolean") return false;
  const spec = equipment[cell.id];
  return integer(cell.work, 0, "output" in spec ? spec.output.bufferCapacity * creditUnits : 0);
}

export function readSnapshot(value: unknown): Workshop {
  if (!record(value) || Object.keys(value).length !== 5 || value.version !== 2 ||
    !integer(value.time, 0) || !integer(value.credits, 0) ||
    !integer(value.heat, facility.ambientC * minute, facility.maximumC * minute) ||
    !Array.isArray(value.cells) || value.cells.length !== size || !value.cells.every(validCell)) {
    throw new Error("Повреждён или не поддерживается снимок мастерской");
  }
  const workshop = value as Workshop;
  const { demand, supply } = operatingPoint(workshop);
  if (demand > supply) throw new Error("Некорректное питание в снимке");
  return workshop;
}
