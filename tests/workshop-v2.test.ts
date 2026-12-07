import { expect, test } from "bun:test";
import { act, advance, createWorkshop, isStableRig, operatingPoint, type Workshop } from "../src/v2/workshop";
import { rectangle, canPlace, expandRoom, relocate, roomSize, occupantsInZone } from "../src/v2/layout";
import { readSnapshot } from "../src/v2/validation";

const minute = 60_000;
const fresh = () => createWorkshop(0);
const collect = (s: Workshop, t: number) => act(s, { kind: "collect", cell: 1 }, t);
const fan = (s: Workshop, t: number, cell = 2) => act(s, { kind: "install", id: "axial_fan", cell }, t);
const recovered = () => collect(fresh(), 0);

test("старый снимок и квитанция читаются без изменения формы", () => {
  const {room, ...legacy} = fresh();
  expect(readSnapshot(legacy)).toEqual(legacy);
  expect(roomSize(legacy)).toEqual(room!);
  expect(() => readSnapshot({...legacy, room:{width:3,height:4}})).toThrow();
});

test("расширение сохраняет координаты, перенос сохраняет накопитель; геометрия проверяет границы", () => {
  const initial = fresh();
  const arranged = relocate(initial,1,7);
  const larger = expandRoom(arranged,{width:5,height:4});
  expect(readSnapshot(larger).cells[11]).toEqual(initial.cells[1]);
  expect(operatingPoint(larger)).toEqual(operatingPoint(initial));
  expect(occupantsInZone(larger,-2,-1,4,4)).toEqual([0,11]);
  expect(occupantsInZone(larger,4,3,2,2)).toEqual([]);
  expect(rectangle(roomSize(larger),11,2,2)).toEqual([11,12,16,17]);
  expect(rectangle(roomSize(larger),14,2,2)).toEqual([]);
  expect(rectangle(roomSize(larger),19,1,2)).toEqual([]);
  expect(canPlace(larger,11,"axial_fan")).toBe(false);
  expect(canPlace(larger,11,"axial_fan",11)).toBe(true);
  expect(() => relocate(larger,11,0)).toThrow();
  expect(() => expandRoom(larger,{width:4,height:4})).toThrow();
  const funded=act(larger,{kind:"collect",cell:11},0);
  expect(act(funded,{kind:"install",cell:19,id:"axial_fan"},0).cells[19]?.enabled).toBe(true);
  expect(initial.cells[7]).toBeNull();
});

test("первая мастерская: полученная награда оплачивает стабилизацию", () => {
  expect(isStableRig(fresh())).toBe(false);
  const ready = recovered();
  expect(ready.credits).toBe(12);
  const stable = fan(ready, 0);
  expect(operatingPoint(stable)).toEqual({ supply: 4, demand: 3, temperatureC: 45, trend: 0, hot: false });
  expect(isStableRig(stable)).toBe(true);
  expect(stable.credits).toBe(0);
  expect(collect(stable, 20 * minute).credits).toBe(80);
});

test("до порога, на пороге и после него", () => {
  const s = recovered();
  expect(operatingPoint(advance(s, 10 * minute - 1)).hot).toBe(false);
  expect(operatingPoint(advance(s, 10 * minute)).hot).toBe(true);
  expect(collect(s, 10 * minute).credits).toBe(12 + 40);
  expect(collect(s, 20 * minute).credits).toBe(12 + 60);
  const hot = fan(s, 10 * minute);
  expect(isStableRig(hot)).toBe(false);
  expect(collect(hot, 20 * minute).credits).toBe(60);
});

test("охлаждение горячего рига возвращает номинальную скорость", () => {
  const warm = collect(recovered(), 15 * minute);
  expect(operatingPoint(warm).temperatureC).toBe(75);
  const cooling = fan(fan(warm, warm.time), warm.time, 3);
  expect(operatingPoint(cooling).trend).toBe(-2);
  const cooled = collect(cooling, 25 * minute);
  expect(operatingPoint(cooled).temperatureC).toBe(55);
  expect(cooled.credits - cooling.credits).toBe(5 * 2 + 5 * 4);
  expect(operatingPoint(advance(cooling, 3_600_000)).temperatureC).toBe(25);
});

test("офлайн и короткие визиты дают одинаковый сериализуемый снимок", () => {
  const s = recovered();
  const cooled = fan(fan(collect(s, 15 * minute + 7), 15 * minute + 7), 15 * minute + 7, 3);
  for (const start of [s, cooled]) {
    let split = start;
    for (let t = start.time + 7337; t < start.time + 22 * minute; t += 7337)
      split = advance(JSON.parse(JSON.stringify(split)), t);
    const end = start.time + 22 * minute;
    expect(advance(split, end)).toEqual(advance(start, end));
  }
});

test("ночной лимит и температурный потолок действуют даже при очень долгом отсутствии", () => {
  for (const end of [12 * 60 * minute, Number.MAX_SAFE_INTEGER]) {
    const s = collect(recovered(), end);
    expect(s.credits).toBe(12 + 96);
    expect(operatingPoint(s).temperatureC).toBe(85);
    expect(collect(s, end)).toEqual(s);
  }
});

test("сбор сохраняет дробную работу, выключенный риг остывает без выработки", () => {
  const partial = collect(recovered(), 14_999);
  expect(partial.credits).toBe(12);
  const off = act(partial, { kind: "switch", cell: 1, enabled: false }, 14_999);
  const idle = advance(off, 60 * minute);
  expect(idle.cells[1]).toEqual(off.cells[1]);
  expect(operatingPoint(idle).temperatureC).toBe(25);
  expect(isStableRig(idle)).toBe(false);
  const on = act(idle, { kind: "switch", cell: 1, enabled: true }, idle.time);
  expect(collect(on, on.time + 1).credits).toBe(13);
});

test("отказы не меняют исходное состояние или прошедшую выработку", () => {
  const s = fan(fan(collect(recovered(), 12 * minute), 12 * minute), 12 * minute, 3);
  const snapshot = structuredClone(s);
  expect(() => fan(s, s.time + minute, 4)).toThrow("Не хватает мощности: 1");
  expect(() => act(s, { kind: "switch", cell: 0, enabled: false }, s.time)).toThrow("Не хватает мощности: 4");
  expect(() => fan(s, s.time, 2)).toThrow("Клетка занята");
  expect(() => fan(fresh(), 0)).toThrow("Недостаточно кредитов");
  expect(() => fan(s, s.time, 9)).toThrow("вне мастерской");
  expect(() => advance(s, s.time - 1)).toThrow("время");
  expect(() => advance(s, Infinity)).toThrow("время");
  expect(s).toEqual(snapshot);
});
