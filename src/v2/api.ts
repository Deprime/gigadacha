import { and, eq } from "drizzle-orm";
import { isDeepStrictEqual } from "node:util";
import { ApiError } from "../api-error";
import { dbTime, type connect } from "../db/connection";
import { players, workshopEvents, workshopReceipts, workshops } from "../db/schema";
import { act, advance, createWorkshop, isStableRig, type Workshop } from "./workshop";
import { parseAction, readSnapshot } from "./validation";

type Database = ReturnType<typeof connect>["db"];

export async function workshopRequest(db: Database, owner: string, req: Request, path: string) {
  const commandRoute = path === "/api/v2/commands" && req.method === "POST";
  if (!commandRoute && !(path === "/api/v2/workshop" && req.method === "GET"))
    throw new ApiError(404, "Маршрут мастерской не найден");
  const key = req.headers.get("Idempotency-Key") ?? "";
  if (commandRoute && !/^[\w-]{1,128}$/.test(key)) throw new ApiError(400, "Нужен Idempotency-Key");
  const command = commandRoute ? parseAction(await req.json().catch(() => null)) : null;

  const workshop = await db.transaction(async tx => {
    // The identity row also serializes two first visits before a workshop exists.
    const [player] = await tx.select().from(players).where(eq(players.owner, owner)).for("update");
    if (!player) throw new ApiError(401, "Неизвестный игрок");
    const own = eq(workshops.owner, owner);
    const [row] = await tx.select().from(workshops).where(own).for("update");
    const [{ now }] = await tx.execute(dbTime);
    const initial = row ? readSnapshot(row.state) : createWorkshop(Number(now));
    if (!row) {
      await tx.insert(workshops).values({ owner, state: initial });
      await tx.insert(workshopEvents).values({ owner, kind: "first_start" });
    }
    const time = Math.max(Number(now), initial.time);
    if (!command) return advance(initial, time);

    const [prior] = await tx.select().from(workshopReceipts)
      .where(and(eq(workshopReceipts.owner, owner), eq(workshopReceipts.key, key)));
    if (prior) {
      if (!isDeepStrictEqual(command, prior.command)) throw new ApiError(409, "Ключ использован для другой команды");
      return readSnapshot(prior.state);
    }
    if (command.cell >= initial.cells.length) throw new ApiError(400, "Клетка вне мастерской");
    let updated: Workshop;
    try { updated = act(initial, command, time); }
    catch (error) { throw new ApiError(409, (error as Error).message); }
    await tx.update(workshops).set({ state: updated }).where(own);
    await tx.insert(workshopReceipts).values({ owner, key, command, state: updated });
    const milestones: string[] = [];
    if (command.kind === "collect" && updated.credits > initial.credits) milestones.push("first_collect");
    if (command.kind === "install") milestones.push("first_install");
    if (isStableRig(updated)) milestones.push("first_stable");
    if (milestones.length) await tx.insert(workshopEvents).values(milestones.map(kind => ({ owner, kind }))).onConflictDoNothing();
    return updated;
  });
  return Response.json({ workshop }, { headers: { "Cache-Control": "no-store" } });
}
