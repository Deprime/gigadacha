import { expect, test } from "bun:test";
import { apply, createFarm, type Command, type Farm } from "../src/economy";
import { catalog } from "../src/catalog";

const { start, computer, potato } = catalog;
const collect: Command = { kind: "collect", cell: start.bed };
const run: Command = { kind: "start", cell: start.computer };
const claim: Command = { ...run, kind: "claim" };
const plant: Command = { kind: "plant", cell: 2 };
const fresh = createFarm(0);
const harvested = apply(fresh, collect, 0);
const working = apply(harvested, run, 0);
const ready = computer.durationMs;
const funded = apply(working, claim, ready);

function rejects(farm: Farm, action: Command, now: number) {
  const snapshot = structuredClone(farm);
  expect(() => apply(farm, action, now)).toThrow();
  expect(farm).toEqual(snapshot);
}

test("первая сессия и возвращение утром", () => {
  expect(fresh.cells).toHaveLength(9);
  expect(harvested.wallet.bits).toBe(start.stock);
  expect(working.wallet.bits).toBe(0);
  expect(funded.wallet.hashes).toBe(1);
  const planted = apply(funded, plant, ready);
  expect(planted.cells.filter(cell => cell?.kind === "bed")).toHaveLength(2);
  expect(planted.wallet).toEqual({ bits: 0, hashes: 0 });
  const morning = ready + 12 * 3_600_000;
  const first = apply(planted, collect, morning);
  const both = apply(first, { ...collect, cell: plant.cell }, morning);
  expect(both.wallet.bits).toBe(2 * potato.capacity);
  expect(apply(both, collect, morning).wallet).toEqual(both.wallet);
});

test("неполный период сохраняется, заполненная грядка начинает период со сбора", () => {
  const partial = apply(harvested, collect, potato.periodMs - 1);
  expect(partial.wallet.bits).toBe(start.stock);
  expect(apply(partial, collect, potato.periodMs).wallet.bits).toBe(start.stock + 1);
  const late = potato.periodMs * potato.capacity + 123;
  const capped = apply(harvested, collect, late);
  expect(capped.wallet.bits).toBe(start.stock + potato.capacity);
  expect(apply(capped, collect, late + potato.periodMs - 1).wallet).toEqual(capped.wallet);
  expect(apply(capped, collect, late + potato.periodMs).wallet.bits).toBe(capped.wallet.bits + 1);
});

test("оплаченная партия занимает вычислитель до однократной выдачи", () => {
  rejects(working, claim, ready - 1);
  rejects(working, run, 0);
  rejects(working, run, ready);
  rejects(funded, claim, ready);
  expect(apply(working, claim, ready + 86_400_000).wallet).toEqual(funded.wallet);
});

test("проверки расходов, места и времени сохраняют снимок", () => {
  rejects(fresh, run, 0);
  rejects(fresh, plant, 0);
  for (const cell of [start.bed, start.computer, -1, 9, 1.5])
    rejects(funded, { ...plant, cell }, ready);
  rejects(funded, plant, ready - 1);
  rejects(funded, plant, NaN);
  rejects(funded, { ...collect, cell: start.computer }, ready);
  expect(fresh.wallet).toEqual({ bits: 0, hashes: 0 });
});
