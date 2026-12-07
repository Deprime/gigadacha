import { afterAll, beforeAll, expect, test } from "bun:test";
import { createHmac, randomInt } from "node:crypto";
import { eq, inArray } from "drizzle-orm";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { connect } from "../src/db/connection";
import { farms, flags, players as identities, radios } from "../src/db/schema";
import { createFarm } from "../src/economy";
import { startApi } from "../src/server";
import { chromium } from "playwright-core";

const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error("Укажите отдельную тестовую базу в TEST_DATABASE_URL");
const connection = connect(url);
const secret = crypto.randomUUID();
const players: string[] = [];
let api: ReturnType<typeof startApi>;

beforeAll(async () => {
  await migrate(connection.db, { migrationsFolder: "drizzle" });
  const saved = [process.env.MAX_BOT_TOKEN, process.env.MAX_BOT_NAME];
  process.env.MAX_BOT_TOKEN = secret;
  process.env.MAX_BOT_NAME = "TestRadioBot";
  try { api = startApi(url!, 0); }
  finally {
    ["MAX_BOT_TOKEN", "MAX_BOT_NAME"].forEach((key, i) => {
      if (saved[i] === undefined) delete process.env[key]; else process.env[key] = saved[i];
    });
  }
});
afterAll(async () => {
  await api?.stop();
  try {
    await connection.db.delete(radios).where(inArray(radios.host, players));
    await connection.db.delete(farms).where(inArray(farms.owner, players));
    await connection.db.delete(identities).where(inArray(identities.owner, players));
  } finally { await connection.close(); }
});

function player() {
  const id = randomInt(1, 2 ** 46);
  players.push("max:" + id);
  return id;
}
function signed(id: number, invite = "", date = Math.floor(Date.now() / 1000)) {
  const fields = { auth_date: String(date), start_param: invite, user: JSON.stringify({ id, first_name: "Анна + Яна" }) };
  const key = createHmac("sha256", "WebAppData").update(secret).digest();
  const hash = createHmac("sha256", key).update(Object.entries(fields).map(([k,v]) => k + "=" + v).join("\n")).digest("hex");
  return new URLSearchParams({ hash, ...fields }).toString();
}
function login(initData: string) {
  return fetch(new URL("api/auth/max", api.url), { method: "POST", body: JSON.stringify({ initData }) });
}

test("MAX v2: два входа открывают одну мастерскую без создания фермы", async () => {
  const id = player();
  const authenticate = () => fetch(new URL("api/v2/auth/max", api.url), {
    method: "POST", body: JSON.stringify({ initData: signed(id) }),
  });
  const first = await (await authenticate()).json();
  const earned = await fetch(new URL("api/v2/commands", api.url), { method: "POST",
    headers: { Authorization: "Bearer " + first.token, "Idempotency-Key": "earn" },
    body: JSON.stringify({ kind: "collect", cell: 1 }) });
  expect(earned.status).toBe(200);
  const second = await (await authenticate()).json();
  expect((await (await request(second.token, "v2/workshop")).json()).workshop.credits).toBe(12);
  expect(await connection.db.select().from(farms).where(eq(farms.owner, "max:" + id))).toHaveLength(0);
});
function request(token: string, route: string, method = "GET") {
  return fetch(new URL("api/" + route, api.url), { method, headers: { Authorization: "Bearer " + token } });
}
async function fund(id: number) {
  const state = createFarm(Date.now());
  state.wallet.hashes = 2;
  await connection.db.update(farms).set({ state }).where(eq(farms.owner, "max:" + id));
}

test("MAX отклоняет подмену, дубликат и просроченный запуск", async () => {
  const id = player();
  for (const raw of [signed(id) + "&extra=1", signed(id) + "&hash=0", signed(id, "", 1)])
    expect((await login(raw)).status).toBe(401);
  expect((await fetch(new URL("api/farms", api.url), { method: "POST" })).status).toBe(401);
});

test("закрытый пилот допускает только приглашённый MAX ID", async () => {
  const member = player(), other = player();
  const env = { MAX_BOT_TOKEN: secret, MAX_BOT_NAME: "TestRadioBot", PILOT_MAX_IDS: String(member) };
  const previous = Object.entries(env).map(([key]) => [key, process.env[key]] as const);
  let closed: ReturnType<typeof startApi> | undefined;
  try {
    Object.assign(process.env, env);
    closed = startApi(url!, 0);
    for (const [id, expected] of [[member, 200], [other, 403]]) {
      const response = await fetch(new URL("api/auth/max", closed.url), { method: "POST", body: JSON.stringify({ initData: signed(id) }) });
      expect(response.status).toBe(expected);
    }
  } finally {
    await closed?.stop();
    for (const [key, value] of previous) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
  }
});

for (const guestFirst of [true, false]) {
  test("один флаг и одно списание, первым помогает " + (guestFirst ? "сосед" : "хозяин"), async () => {
    const host = player(), guest = player();
    const h = (await (await login(signed(host))).json()).token;
    const { order } = await (await request(h, "radio", "POST")).json();
    const route = "radio/" + order.id;
    expect(order.link).toBe("https://max.ru/TestRadioBot?startapp=" + order.id);
    const g = (await (await login(signed(guest, order.id))).json()).token;
    const outsider = (await (await login(signed(player()))).json()).token;
    expect((await request(h, route, "POST")).status).toBe(409);
    await fund(host);
    for (const actor of guestFirst ? [g, h] : [h, g]) {
      const responses = await Promise.all([request(actor, route, "POST"), request(actor, route, "POST")]);
      expect(responses.map(r => r.status)).toEqual([200, 200]);
      if (actor === (guestFirst ? g : h)) expect((await responses[0].json()).flag).toBe(false);
    }
    expect((await request(outsider, route, "POST")).status).toBe(409);
    expect((await (await request(g, route, "POST")).json()).flag).toBe(true);
    const again = (await (await login(signed(host))).json()).token;
    expect((await (await request(again, "farm")).json()).wallet.hashes).toBe(1);
    expect((await (await request(g, "farm")).json()).wallet).toEqual({ bits: 0, hashes: 0 });
    expect((await connection.db.select().from(flags).where(inArray(flags.owner, ["max:" + host, "max:" + guest])))).toHaveLength(2);
  });
}

test.skipIf(!process.env.CHECK_RADIO_SCREEN)("два браузерных профиля открывают подписанное приглашение", async () => {
  const browser = await chromium.launch({ channel: "chrome" });
  try {
    const host = player(), guest = player();
    await login(signed(host));
    await fund(host);
    const h = await browser.newPage(), g = await browser.newPage();
    const launch = (id: number, invite = "") => api.url.href + "#" + new URLSearchParams({ WebAppData: signed(id, invite) });
    await h.goto(launch(host));
    await h.getByRole("button", { name: "Открыть поручение" }).click();
    await h.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await h.getByRole("button", { name: "Скопировать приглашение" }).click();
    await h.getByText("Ссылка скопирована").waitFor();
    const link = new URL(await h.evaluate(() => navigator.clipboard.readText()));
    expect(link.origin + link.pathname).toBe("https://max.ru/TestRadioBot");
    await g.goto(launch(guest, link.searchParams.get("startapp")!));
    await g.getByRole("button", { name: "Настроить антенну" }).click();
    await g.getByText("Вы настроили антенну.").waitFor();
    await h.getByRole("button", { name: /Установить хеш/ }).click();
    await h.getByText(/флажок в коллекции/).waitFor();
    await g.reload();
    await g.getByText(/флажок в коллекции/).waitFor();
    expect(await g.getByRole("button", { name: "Настроить антенну" }).count()).toBe(0);
  } finally { await browser.close(); }
}, 30000);
