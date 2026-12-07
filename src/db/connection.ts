import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";

export const dbTime = sql`select floor(extract(epoch from clock_timestamp()) * 1000)::bigint as now`;

export function connect(url: string) {
  const client = postgres(url);
  return { db: drizzle(client), close: () => client.end() };
}
