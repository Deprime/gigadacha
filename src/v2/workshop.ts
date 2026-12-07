import catalog from "../../design/mining/catalog.v2.json";
import { equipment, type EquipmentId } from "./catalog";
import { canPlace, type RoomSize } from "./layout";

export const minute = 60_000;
// Integer units keep snapshots JSON-safe and independent of how often the game is opened.
export const creditUnits = minute * 100;
const { facility } = catalog;
type Device = { id: EquipmentId; enabled: boolean; work: number };
export type Workshop = {
  version: 2;
  room?: RoomSize;
  time: number;
  heat: number; // One degree is 60,000 units; °C/min then equals units/ms.
  credits: number;
  cells: (Device | null)[];
};
export type Action =
  | { kind: "collect"; cell: number }
  | { kind: "install"; cell: number; id: EquipmentId }
  | { kind: "switch"; cell: number; enabled: boolean };

function checkTime(now: number, minimum = 0) {
  if (!Number.isSafeInteger(now) || now < minimum) throw new RangeError("Некорректное серверное время");
}

export function createWorkshop(now: number): Workshop {
  checkTime(now);
  const cells: Workshop["cells"] = Array(facility.width * facility.height).fill(null);
  for (const item of catalog.start.installed) {
    cells[item.row * facility.width + item.column] = {
      id: item.equipment as EquipmentId, enabled: true, work: (item.bufferCredits ?? 0) * creditUnits,
    };
  }
  return { version: 2, room: {width:facility.width,height:facility.height}, time: now, heat: facility.initialC * minute, credits: catalog.start.wallet.credits, cells };
}

export function operatingPoint(state: Workshop) {
  let supply = 0, demand = 0, trend = -facility.passiveCoolingCPerMinute;
  for (const device of state.cells) {
    if (!device?.enabled) continue;
    const spec = equipment[device.id];
    demand += spec.powerDraw;
    supply += spec.powerOutput ?? 0;
    trend += (spec.heatCPerMinute ?? 0) - (spec.coolingCPerMinute ?? 0);
  }
  return { supply, demand, trend, temperatureC: state.heat / minute, hot: state.heat >= facility.throttleC * minute };
}

// Clip elapsed time before multiplication; years offline still cost one pass over the room.
function accrue(work: number, ms: number, rate: number, capacity: number) {
  if (rate === 0) return work;
  const productiveMs = Math.min(ms, Math.ceil((capacity - work) / rate));
  return Math.min(capacity, work + rate * productiveMs);
}

export function advance(state: Workshop, now: number): Workshop {
  checkTime(now, state.time);
  const elapsed = now - state.time;
  const { trend, hot } = operatingPoint(state);
  const distance = facility.throttleC * minute - state.heat;
  // Split once, rounding a fractional crossing instant up to the next clock tick.
  let hotMs = hot ? elapsed : 0;
  if (trend > 0) hotMs = elapsed - Math.min(elapsed, Math.max(0, Math.ceil(distance / trend)));
  if (trend < 0) hotMs = Math.min(elapsed, Math.max(0, Math.ceil(distance / trend)));
  const lower = facility.ambientC * minute, upper = facility.maximumC * minute;
  const thermalMs = trend === 0 ? 0 : Math.min(elapsed, Math.ceil((upper - lower) / Math.abs(trend)));
  const heat = Math.max(lower, Math.min(upper, state.heat + trend * thermalMs));
  const cells = state.cells.map(device => {
    if (!device?.enabled) return device;
    const spec = equipment[device.id];
    if (!spec.output) return device;
    const capacity = spec.output.bufferCapacity * creditUnits;
    const normal = accrue(device.work, elapsed - hotMs, spec.output.perMinute * 100, capacity);
    return { ...device, work: accrue(normal, hotMs, spec.output.perMinute * facility.hotRatePercent, capacity) };
  });
  return { ...state, time: now, heat, cells };
}

export function act(state: Workshop, action: Action, now: number): Workshop {
  const next = advance(state, now);
  const cell = action.cell;
  if (!Number.isInteger(cell) || cell < 0 || cell >= next.cells.length) throw new RangeError("Клетка вне мастерской");
  const device = next.cells[cell];
  if (action.kind === "install") {
    if (device) throw new Error("Клетка занята");
    const spec = equipment[action.id];
    if (!spec?.buildCost) throw new Error("Оборудование недоступно для монтажа");
    if (!canPlace(next, cell, action.id)) throw new Error("Клетка занята или основание выходит за границу");
    if (next.credits < spec.buildCost.credits) throw new Error("Недостаточно кредитов");
    next.credits -= spec.buildCost.credits;
    next.cells[cell] = { id: action.id, enabled: true, work: 0 };
  } else {
    if (!device) throw new Error("Клетка пуста");
    if (action.kind === "switch") {
      next.cells[cell] = { ...device, enabled: action.enabled };
    } else {
      if (!equipment[device.id].output) throw new Error("У устройства нет буфера выработки");
      const amount = Math.floor(device.work / creditUnits);
      if (!Number.isSafeInteger(next.credits + amount)) throw new RangeError("Переполнение кошелька");
      next.credits += amount;
      next.cells[cell] = { ...device, work: device.work % creditUnits };
    }
  }
  const { demand, supply } = operatingPoint(next);
  if (demand > supply) throw new Error("Не хватает мощности: " + (demand - supply));
  return next;
}

export function isStableRig(state: Workshop) {
  const point = operatingPoint(state);
  return state.cells.some(d => d?.enabled && equipment[d.id].output)
    && point.supply > point.demand && point.trend <= 0 && !point.hot;
}
