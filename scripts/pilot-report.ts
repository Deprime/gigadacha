import { connect } from "../src/db/connection";
import { pilotReport } from "../src/pilot";

if (!process.env.DATABASE_URL) throw new Error("Укажите DATABASE_URL");
const connection = connect(process.env.DATABASE_URL);
try {
  console.log(JSON.stringify(await pilotReport(connection.db), null, 2));
} finally { await connection.close(); }
