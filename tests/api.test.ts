import { beforeAll, afterAll, expect, test } from "bun:test";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { eq } from "drizzle-orm";
import { createHash } from "node:crypto";
import { connect } from "../src/db/connection";
import { farms } from "../src/db/schema";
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
    for (const owner of owners) await connection.db.delete(farms).where(eq(farms.owner, owner));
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
