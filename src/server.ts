import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { apply, createFarm, type Command } from "./economy";
import { catalog } from "./catalog";
import { connect, dbTime } from "./db/connection";
import { farms, players, receipts, sessions } from "./db/schema";
import { workshopRequest } from "./v2/api";
import { radioRequest } from "./radio";
import { verifyLaunch } from "./max";
import { ApiError } from "./api-error";
import { milestone, recordVisit } from "./pilot";


const ownerId = (token: string) => createHash("sha256").update(token).digest("hex");

async function readCommand(req: Request): Promise<Command> {
  const body = await req.json().catch(() => null);
  if (!body || Object.keys(body).length !== 2 ||
      !["collect", "start", "claim", "plant"].includes(body.kind) || !Number.isSafeInteger(body.cell))
    throw new ApiError(400, "Ожидаются kind и целочисленная cell");
  return { kind: body.kind, cell: body.cell };
}

export function startApi(url: string, port = 3000, hostname = "127.0.0.1") {
  const botToken = process.env.MAX_BOT_TOKEN;
  const bot = process.env.MAX_BOT_NAME;
  const allowed = process.env.PILOT_MAX_IDS?.split(",").map(id => "max:" + id.trim());
  if (allowed && (!botToken || allowed.some(id => !/^max:[1-9]\d*$/.test(id))))
    throw new Error("PILOT_MAX_IDS требует режим MAX и числовые ID через запятую");
  if ((bot || botToken || process.env.NODE_ENV === "production") && (!botToken || !bot || !/^\w+$/.test(bot)))
    throw new Error("Для MAX задайте MAX_BOT_NAME и MAX_BOT_TOKEN");
  const { db, close } = connect(url);
  const server = Bun.serve({
    hostname, port, maxRequestBodySize: 4096,
    async fetch(req) {
      try {
        const path = new URL(req.url).pathname;
        const gamePage = path === "/" || path === "/workshop" || path === "/workshop/";
        if (req.method === "GET" && (gamePage || /^\/assets\/[\w.-]+\.(js|css|webp)$/.test(path))) {
          const file = Bun.file(gamePage ? "dist/index.html" : "dist" + path);
          if (await file.exists()) return new Response(file);
          throw new ApiError(404, "Сначала выполните bun run build");
        }
        if ((path === "/api/auth/max" || path === "/api/v2/auth/max") && req.method === "POST" && botToken) {
          const launch = verifyLaunch((await req.json().catch(() => null))?.initData, botToken);
          if (!launch) throw new ApiError(401, "Откройте игру заново из MAX");
          if (allowed && !allowed.includes(launch.owner)) throw new ApiError(403, "Этот аккаунт пока вне закрытого пилота");
          const token = randomBytes(32).toString("hex");
          await db.transaction(async tx => {
            const [{ now }] = await tx.execute(dbTime);
            await tx.insert(players).values({ owner: launch.owner }).onConflictDoNothing();
            if (path === "/api/auth/max") {
              const created = await tx.insert(farms).values({ owner: launch.owner, state: createFarm(Number(now)) }).onConflictDoNothing().returning({ owner: farms.owner });
              if (created.length) await milestone(tx, launch.owner, "first_start");
            }
            await tx.insert(sessions).values({ owner: launch.owner, digest: ownerId(token), expires: new Date(Number(now) + 86400000) });
          });
          return Response.json({ token, invite: launch.invite }, { headers: { "Cache-Control": "no-store" } });
        }
        if ((path === "/api/farms" || path === "/api/v2/auth/local") && req.method === "POST" && !botToken) {
          const token = randomBytes(32).toString("hex");
          const owner = ownerId(token);
          if (path === "/api/v2/auth/local") {
            await db.insert(players).values({ owner });
            return Response.json({ token }, { status: 201, headers: { "Cache-Control": "no-store" } });
          }
          const [{ now }] = await db.execute(dbTime);
          const farm = createFarm(Number(now));
          await db.transaction(async tx => {
            await tx.insert(players).values({ owner });
            await tx.insert(farms).values({ owner, state: farm });
            await milestone(tx, owner, "first_start");
          });
          return Response.json({ token, farm }, { status: 201, headers: { "Cache-Control": "no-store" } });
        }
        const token = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.get("authorization") ?? "")?.[1];
        if (!token) throw new ApiError(401, "Нужен токен дачи");
        let owner = ownerId(token);
        if (botToken) {
          const [session] = await db.select().from(sessions).where(and(eq(sessions.digest, owner), gt(sessions.expires, new Date())));
          if (!session) throw new ApiError(401, "Откройте игру заново из MAX");
          if (allowed && !allowed.includes(session.owner)) throw new ApiError(403, "Этот аккаунт пока вне закрытого пилота");
          owner = session.owner;
        }
        if (path.startsWith("/api/v2/")) return await workshopRequest(db, owner, req, path);
        const ownFarm = eq(farms.owner, owner);
        if (path === "/api/visit" && req.method === "POST") {
          if (!(await db.select({ owner: farms.owner }).from(farms).where(ownFarm)).length) throw new ApiError(401, "Неизвестный игрок");
          await recordVisit(db, owner);
          return new Response(null, { status: 204 });
        }
        const radio = /^\/api\/radio(?:\/([a-f0-9-]{36}))?$/.exec(path);
        if (radio) {
          if (!(await db.select({ owner: farms.owner }).from(farms).where(ownFarm)).length) throw new ApiError(401, "Неизвестный игрок");
          return Response.json(await radioRequest(db, owner, radio[1], req.method, bot), { headers: { "Cache-Control": "no-store" } });
        }
        if (path === "/api/farm" && req.method === "GET") {
          const [row] = await db.select().from(farms).where(ownFarm);
          if (!row) throw new ApiError(401, "Неизвестный токен");
          const [{ now }] = await db.execute(dbTime);
          return Response.json(row.state, { headers: { "Cache-Control": "no-store", "X-Server-Time": String(now) } });
        }
        if (path !== "/api/commands" || req.method !== "POST") throw new ApiError(404, "Маршрут не найден");
        const key = req.headers.get("Idempotency-Key") ?? "";
        if (!/^[\w-]{1,128}$/.test(key)) throw new ApiError(400, "Нужен Idempotency-Key");
        const command = await readCommand(req);
        const result = await db.transaction(async tx => {
          const [row] = await tx.select().from(farms).where(ownFarm).for("update");
          if (!row) throw new ApiError(401, "Неизвестный токен");
          const [previous] = await tx.select().from(receipts)
            .where(and(eq(receipts.owner, owner), eq(receipts.key, key)));
          if (previous) {
            if (previous.command.kind !== command.kind || previous.command.cell !== command.cell)
              throw new ApiError(409, "Ключ использован для другой команды");
            return previous.result;
          }
          const [{ now }] = await tx.execute(dbTime);
          let farm;
          try { farm = apply(row.state, command, Math.max(Number(now), row.state.time)); }
          catch (err) { throw new ApiError(409, (err as Error).message); }
          const resource = catalog.potato.resource;
          const collected = command.kind === "collect" ? farm.wallet[resource] - row.state.wallet[resource] : 0;
          const result = { farm, collected };
          await tx.update(farms).set({ state: farm }).where(ownFarm);
          await tx.insert(receipts).values({ owner, key, command, result });
          const stages = { collect: "first_collect", start: "first_compute", claim: "first_claim", plant: "first_plant" } as const;
          if (command.kind !== "collect" || collected > 0) await milestone(tx, owner, stages[command.kind]);
          return result;
        });
        return Response.json(result);
      } catch (error) {
        if (error instanceof ApiError) return Response.json({ error: error.message }, { status: error.status });
        console.error("Ошибка обработки запроса", (error as Error).name);
        return Response.json({ error: "Внутренняя ошибка" }, { status: 500 });
      }
    },
  });
  return { url: server.url, async stop() { await server.stop(true); await close(); } };
}

if (import.meta.main) {
  if (!process.env.DATABASE_URL) throw new Error("Укажите DATABASE_URL");
  const api = startApi(process.env.DATABASE_URL, Number(process.env.PORT ?? 3000));
  console.log(api.url.href);
}
