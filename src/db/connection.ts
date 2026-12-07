import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";

export function connect(url: string) {
  const client = postgres(url);
  return { db: drizzle(client), close: () => client.end() };
}
