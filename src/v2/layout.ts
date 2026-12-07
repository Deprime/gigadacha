import { equipment, type EquipmentId } from "./catalog";
import type { Workshop } from "./workshop";

export type RoomSize = { width: number; height: number };
// Version 2 snapshots written before room dimensions were recorded.
const legacyRoom = { width: 3, height: 3 };
export const roomSize = (state: Workshop): RoomSize => state.room ?? legacyRoom;
export function validSize(size: RoomSize) {
  return Number.isSafeInteger(size.width) && size.width > 0 && Number.isSafeInteger(size.height) && size.height > 0
    && Number.isSafeInteger(size.width * size.height);
}

// Used both for equipment footprints and for rectangular spatial queries.
export function rectangle(room: RoomSize, anchor: number, width: number, height: number): number[] {
  if (!Number.isInteger(anchor) || anchor < 0 || !validSize({width,height})) return [];
  const x = anchor % room.width, y = Math.floor(anchor / room.width);
  if (x + width > room.width || y + height > room.height) return [];
  return Array.from({ length: width * height }, (_, i) => anchor + Math.floor(i / width) * room.width + i % width);
}

export function occupancy(state: Workshop): Map<number, number> {
  const room = roomSize(state);
  const owners = new Map<number, number>();
  state.cells.forEach((device, anchor) => {
    if (!device) return;
    const [w,h] = equipment[device.id].footprint;
    const occupied = rectangle(room,anchor,w,h);
    if (!occupied.length) throw Error("Оборудование выходит за границу помещения");
    for (const index of occupied) {
      if (owners.has(index)) throw Error("Пересечение оборудования");
      owners.set(index,anchor);
    }
  });
  return owners;
}

// Query a rectangular zone clipped to the floor. Each machine appears once,
// including machines whose anchor lies outside the zone but whose footprint overlaps.
export function occupantsInZone(state: Workshop, x: number, y: number, width: number, height: number) {
  const room = roomSize(state);
  if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y) || !validSize({width,height}))
    throw Error("Неверные границы зоны");
  const owners = occupancy(state);
  const found = new Set<number>();
  for (let row=Math.max(0,y); row<Math.min(room.height,y+height); row++) {
    for (let col=Math.max(0,x); col<Math.min(room.width,x+width); col++) {
      const owner=owners.get(row*room.width+col);
      if (owner !== undefined) found.add(owner);
    }
  }
  return [...found];
}
export function ownerCell(state: Workshop, index: number) {
  return occupancy(state).get(index) ?? index;
}
export function canPlace(state: Workshop, anchor: number, id: EquipmentId, ignoreAnchor?: number, occupied = occupancy(state)) {
  const [w,h] = equipment[id].footprint;
  const area = rectangle(roomSize(state),anchor,w,h);
  return area.length > 0 && area.every(i => !occupied.has(i) || occupied.get(i) === ignoreAnchor);
}

// Only the anchor moves; the buffer, enabled flag and resource balances are retained.
export function relocate(state: Workshop, from: number, to: number): Workshop {
  const anchor = ownerCell(state,from);
  const device = state.cells[anchor];
  if (!device || !canPlace(state,to,device.id,anchor)) throw Error("Нет места для перемещения");
  const cells = state.cells.slice();
  cells[anchor] = null;
  cells[to] = device;
  return { ...state,cells };
}

// Geometry only. A future command must authorize the change and settle production first.
export function expandRoom(state: Workshop, size: RoomSize): Workshop {
  const previous = roomSize(state);
  if (!validSize(size) || size.width < previous.width || size.height < previous.height)
    throw Error("Недопустимый размер расширения");
  const cells: Workshop["cells"] = Array(size.width * size.height).fill(null);
  state.cells.forEach((cell,i) => { cells[Math.floor(i/previous.width)*size.width + i%previous.width] = cell; });
  return { ...state, room: { ...size }, cells };
}
