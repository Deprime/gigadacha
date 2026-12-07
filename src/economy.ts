import { catalog } from "./catalog";

type Resource = keyof typeof catalog.resources;
type Amount = { resource: Resource; amount: number };
type Bed = { kind: "bed"; since: number; stock: number };
type Batch = { readyAt: number; reward: Amount };
type Computer = { kind: "computer"; batch: Batch | null };
type Cell = Bed | Computer | null;

export type Farm = {
  version: number;
  time: number;
  wallet: Record<Resource, number>;
  cells: Cell[];
};
export type Command = { kind: "collect" | "start" | "claim" | "plant"; cell: number };

function checkTime(now: number, minimum: number) {
  if (!Number.isSafeInteger(now) || now < minimum) throw new Error("Некорректное время");
}

export function createFarm(now: number): Farm {
  checkTime(now, 0);
  const { field, start } = catalog;
  const cells: Cell[] = Array(field.width * field.height).fill(null);
  cells[start.bed] = { kind: "bed", since: now, stock: start.stock };
  cells[start.computer] = { kind: "computer", batch: null };
  return { version: catalog.version, time: now, wallet: { ...start.wallet }, cells };
}

function spend(wallet: Farm["wallet"], cost: Amount) {
  if (wallet[cost.resource] < cost.amount) throw new Error("Недостаточно ресурсов");
  wallet[cost.resource] -= cost.amount;
}

// now — время прикладного слоя. Входной снимок сохраняется и при отказе.
export function apply(farm: Farm, command: Command, now: number): Farm {
  checkTime(now, farm.time);
  if (farm.version !== catalog.version) throw new Error("Неизвестная версия каталога");
  const index = command.cell;
  if (!Number.isInteger(index) || index < 0 || index >= farm.cells.length)
    throw new Error("Клетка за границей участка");
  const cell = farm.cells[index];
  const cells = [...farm.cells];
  const wallet = { ...farm.wallet };
  const { potato, computer } = catalog;
  switch (command.kind) {
    case "collect": {
      if (cell?.kind !== "bed") throw new Error("Нужна грядка");
      const periods = Math.floor((now - cell.since) / potato.periodMs);
      const stock = Math.min(potato.capacity, cell.stock + periods);
      wallet[potato.resource] += stock;
      const since = stock === potato.capacity ? now : cell.since + periods * potato.periodMs;
      cells[index] = { kind: "bed", since, stock: 0 };
      break;
    }
    case "start": {
      if (cell?.kind !== "computer" || cell.batch) throw new Error("Нужен свободный вычислитель");
      spend(wallet, computer.input);
      const readyAt = now + computer.durationMs;
      checkTime(readyAt, now);
      cells[index] = { ...cell, batch: { readyAt, reward: { ...computer.output } } };
      break;
    }
    case "claim": {
      if (cell?.kind !== "computer" || !cell.batch || now < cell.batch.readyAt)
        throw new Error("Нет готовой партии");
      const { reward } = cell.batch;
      wallet[reward.resource] += reward.amount;
      cells[index] = { ...cell, batch: null };
      break;
    }
    case "plant":
      if (cell !== null) throw new Error("Клетка занята");
      spend(wallet, potato.cost);
      cells[index] = { kind: "bed", since: now, stock: 0 };
      break;
    default:
      throw new Error("Неизвестная команда");
  }
  return { ...farm, cells, wallet, time: now };
}
