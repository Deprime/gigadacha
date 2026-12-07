import { eq } from "drizzle-orm";
import { farms, flags, radios } from "./db/schema";
import type { connect } from "./db/connection";
import { ApiError } from "./api-error";
import { catalog } from "./catalog";
import { milestone } from "./pilot";

type Database = ReturnType<typeof connect>["db"];

export async function radioRequest(db: Database, owner: string, id: string | undefined, method: string, bot?: string) {
  if (method !== "GET" && method !== "POST") throw new ApiError(405, "Метод недоступен");
  return db.transaction(async tx => {
    if (!id && method === "POST") {
      const created = await tx.insert(radios).values({ id: crypto.randomUUID(), host: owner }).onConflictDoNothing().returning({ id: radios.id });
      if (created.length) await milestone(tx, owner, "radio_open", created[0].id);
    }
    const query = tx.select().from(radios).where(id ? eq(radios.id, id) : eq(radios.host, owner));
    const [order] = method === "POST" ? await query.for("update") : await query;
    if (id && !order) throw new ApiError(404, "Поручение не найдено");
    if (order && id && method === "GET" && owner !== order.host) await milestone(tx, owner, "radio_visit", id);
    if (order && id && method === "POST") {
      if (order.host === owner && !order.installed) {
        const [row] = await tx.select().from(farms).where(eq(farms.owner, owner)).for("update");
        const cost = catalog.radio.cost;
        if (row.state.wallet[cost.resource] < cost.amount) throw new ApiError(409, "Нужен хеш для приёмника");
        row.state.wallet[cost.resource] -= cost.amount;
        await tx.update(farms).set({ state: row.state }).where(eq(farms.owner, owner));
        order.installed = true;
      } else if (order.host !== owner) {
        if (order.guest && order.guest !== owner) throw new ApiError(409, "Антенну уже настроил другой сосед");
        if (!order.guest) await milestone(tx, owner, "radio_help", id);
        order.guest = owner;
      }
      await tx.update(radios).set({ guest: order.guest, installed: order.installed }).where(eq(radios.id, id));
      if (order.installed && order.guest) {
        await milestone(tx, order.host, "radio_complete", id);
        await tx.insert(flags).values([order.host, order.guest].sort().map(owner => ({ owner }))).onConflictDoNothing();
      }
    }
    const [flag] = await tx.select().from(flags).where(eq(flags.owner, owner));
    if (!order) return { flag: !!flag, order: null };
    const [host] = await tx.select().from(farms).where(eq(farms.owner, order.host));
    return { flag: !!flag, order: {
      id: order.id, mine: order.host === owner, helped: order.guest === owner, tuned: !!order.guest,
      installed: order.installed, cells: host.state.cells.map(cell => cell?.kind ?? null),
      link: bot ? "https://max.ru/" + bot + "?startapp=" + order.id : "/?visit=" + order.id,
    } };
  });
}
