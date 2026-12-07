import { migrate } from "drizzle-orm/postgres-js/migrator";
import { connect } from "../src/db/connection";

if (!process.env.DATABASE_URL) throw new Error("Укажите DATABASE_URL");
const connection = connect(process.env.DATABASE_URL);
try {
  await migrate(connection.db, { migrationsFolder: "drizzle" });
} finally {
  await connection.close();
}
