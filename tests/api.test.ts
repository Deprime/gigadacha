import { beforeAll, afterAll, expect, test } from "bun:test";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { connect } from "../src/db/connection";
import { farms, players, workshopEvents, workshops } from "../src/db/schema";
import { advance, createWorkshop } from "../src/v2/workshop";
import { catalog } from "../src/catalog";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Укажите отдельную тестовую базу в TEST_DATABASE_URL");
const connection = connect(url);
const owners: string[] = [];

async function launch() {
  const proc = Bun.spawn([process.execPath, "src/server.ts"], {
    env: { ...process.env, DATABASE_URL: url, PORT: "0", NODE_ENV: "test", MAX_BOT_NAME: "", MAX_BOT_TOKEN: "" }, stdout: "pipe", stderr: "inherit",
  });
  const reader = proc.stdout.getReader();
  const first = await reader.read();
  reader.releaseLock();
  if (first.done) throw new Error("API завершился при запуске");
  return { base: new TextDecoder().decode(first.value).trim(), async stop() { proc.kill(); await proc.exited; } };
}
let api: Awaited<ReturnType<typeof launch>>;
beforeAll(async () => {
  await migrate(connection.db, { migrationsFolder: "drizzle" });
  api = await launch();
});
afterAll(async () => {
  await api?.stop();
  try {
    for (const owner of owners) {
      await connection.db.delete(farms).where(eq(farms.owner, owner));
      await connection.db.delete(players).where(eq(players.owner, owner));
    }
  } finally { await connection.close(); }
});

async function register() {
  const response = await fetch(api.base + "api/farms", { method: "POST" });
  expect(response.status).toBe(201);
  const { token } = await response.json();
  owners.push(createHash("sha256").update(token).digest("hex"));
  return token as string;
}
async function state(token: string) {
  const response = await fetch(api.base + "api/farm", { headers: { authorization: "Bearer " + token } });
  expect(response.status).toBe(200);
  return response.json();
}
function send(token: string, key: string, kind = "collect", cell: number = catalog.start.bed, base = api.base) {
  return fetch(base + "api/commands", {
    method: "POST", headers: { authorization: "Bearer " + token, "Idempotency-Key": key, "Content-Type": "application/json" },
    body: JSON.stringify({ kind, cell }),
  });
}

async function localWorkshop() {
  const res = await fetch(api.base + "api/v2/auth/local", { method: "POST" });
  expect(res.status).toBe(201);
  const { token } = await res.json();
  const owner = createHash("sha256").update(token).digest("hex");
  owners.push(owner);
  return { token, owner };
}
function workshopRequest(token: string, key?: string, command?: unknown, base = api.base) {
  const headers = { Authorization: "Bearer " + token, "Idempotency-Key": key ?? "" };
  return command === undefined ? fetch(base + "api/v2/workshop", { headers })
    : fetch(base + "api/v2/commands", { method: "POST", headers, body: JSON.stringify(command) });
}
const collect = { kind: "collect", cell: 1 };
const install = { kind: "install", id: "axial_fan", cell: 2 };

test("v2: перезапуск, офлайн-пересчёт и повтор старой квитанции", async () => {
  const { token, owner } = await localWorkshop();
  const first = await workshopRequest(token, "collect", collect);
  expect(first.status).toBe(200);
  const result = await first.json();
  expect(result.workshop.credits).toBe(12);
  const mounted = await (await workshopRequest(token, "mount", install)).json();
  expect(mounted.workshop.credits).toBe(0);
  // Model an hour offline on an isolated fixture without waiting an hour.
  const saved = { ...mounted.workshop, time: mounted.workshop.time - 3_600_000 };
  await connection.db.update(workshops).set({ state: saved }).where(eq(workshops.owner, owner));
  await api.stop();
  api = await launch();
  expect(await (await workshopRequest(token, "collect", collect)).json()).toEqual(result);
  const { workshop } = await (await workshopRequest(token)).json();
  expect(workshop).toEqual(advance(saved, workshop.time));
  const payout = await (await workshopRequest(token, "again", collect)).json();
  expect(payout.workshop.credits).toBe(96);
  const toggle = { kind: "switch", cell: 2, enabled: false };
  expect((await (await workshopRequest(token, "switch", toggle)).json()).workshop.cells[2].enabled).toBe(false);
  expect((await workshopRequest(token, "switch", { ...toggle, enabled: true })).status).toBe(409);
  expect(await connection.db.select().from(farms).where(eq(farms.owner, owner))).toHaveLength(0);
});

test("v2: конкурентное открытие, повтор сбора и монтаж с двух процессов", async () => {
  const { token, owner } = await localWorkshop();
  const other = await launch();
  try {
    const bases = [api.base, other.base];
    const earns = await Promise.all(bases.map(base => workshopRequest(token, "same", collect, base)));
    expect(earns.map(r => r.status)).toEqual([200, 200]);
    const [a,b] = await Promise.all(earns.map(r => r.json()));
    expect(a).toEqual(b);
    expect(a.workshop.credits).toBe(12);
    const builds = await Promise.all(bases.map((base,i) => workshopRequest(token, "build" + i, install, base)));
    expect(builds.map(r => r.status).sort()).toEqual([200, 409]);
    const { workshop } = await (await workshopRequest(token)).json();
    expect(workshop.credits).toBe(0);
    expect(workshop.cells.filter((c: { id: string } | null) => c?.id === "axial_fan")).toHaveLength(1);
    const events = await connection.db.select().from(workshopEvents).where(eq(workshopEvents.owner, owner));
    expect(events.map(e => e.kind).sort()).toEqual(["first_collect","first_install","first_stable","first_start"]);
  } finally { await other.stop(); }
});

test("v2: проверка команд, повреждённых снимков и изоляции v1", async () => {
  const token = await register();
  const original = await state(token);
  for (const bad of [null, [], { ...collect, time: 0 }, { ...install, id: "constructor" },
    { ...collect, cell: -1 }, { kind: "switch", cell: 0, enabled: 1 }, { kind: "plant", cell: 1 }]) {
    expect((await workshopRequest(token, "bad", bad)).status).toBe(400);
  }
  expect((await workshopRequest(token, "", collect)).status).toBe(400);
  expect((await workshopRequest("0".repeat(64))).status).toBe(401);
  expect((await workshopRequest(token, "shared", collect)).status).toBe(200);
  expect(await state(token)).toEqual(original);
  expect((await send(token, "shared")).status).toBe(200);
  const owner = createHash("sha256").update(token).digest("hex");
  const fresh = createWorkshop(0);
  for (const bad of [{ ...fresh, version: 3 }, { ...fresh, cells: [] }, { ...fresh, credits: -1 },
    { ...fresh, cells: fresh.cells.map(c => c && { ...c, work: Number.MAX_SAFE_INTEGER }) }]) {
    await connection.db.update(workshops).set({ state: bad as typeof fresh }).where(eq(workshops.owner, owner));
    expect((await workshopRequest(token, "corrupt", collect)).status).toBe(500);
    const [stored] = await connection.db.select().from(workshops).where(eq(workshops.owner, owner));
    expect<unknown>(stored.state).toEqual(bad);
  }
});

test("перезапуск процесса восстанавливает партию и квитанцию сбора", async () => {
  const token = await register();
  const collected = await send(token, "harvest");
  expect(collected.status).toBe(200);
  const first = await collected.json();
  const started = await send(token, "compute", "start", catalog.start.computer);
  expect(started.status).toBe(200);
  const { farm } = await started.json();
  expect(farm.cells[catalog.start.computer].batch.readyAt).toBe(farm.time + catalog.computer.durationMs);
  await api.stop();
  api = await launch();
  expect(await state(token)).toEqual(farm);
  const replay = await send(token, "harvest");
  expect(await replay.json()).toEqual(first);
  expect(await state(token)).toEqual(farm);
});

test("одновременные повторы возвращают одну квитанцию, смена команды даёт конфликт", async () => {
  const token = await register();
  const replies = await Promise.all([send(token, "retry"), send(token, "retry")]);
  expect(replies.map(r => r.status)).toEqual([200, 200]);
  const [a, b] = await Promise.all(replies.map(r => r.json()));
  expect(a.collected).toBe(catalog.start.stock);
  expect(b).toEqual(a);
  expect((await send(token, "retry", "start", catalog.start.computer)).status).toBe(409);
  expect(await state(token)).toEqual(a.farm);
});

test("два устройства через независимые процессы собирают урожай один раз", async () => {
  const token = await register();
  const other = await launch();
  try {
    const replies = await Promise.all([
      send(token, "phone"), send(token, "tablet", "collect", catalog.start.bed, other.base),
    ]);
    expect(replies.map(r => r.status)).toEqual([200, 200]);
    const results = await Promise.all(replies.map(r => r.json()));
    expect(results.map(r => r.collected).sort((a,b) => a-b)).toEqual([0, catalog.start.stock]);
    expect((await state(token)).wallet.bits).toBe(catalog.start.stock);
  } finally { await other.stop(); }
});
