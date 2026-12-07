// Run only on a fresh drill database. Data remains available for the restore exercise.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { connect } from "../src/db/connection";
import { startApi } from "../src/server";
import { pilotReport } from "../src/pilot";
import { catalog } from "../src/catalog";

const url = process.env.TEST_DATABASE_URL;
if (!url || !/^\/pilot_drill_[a-z0-9_]+$/.test(new URL(url).pathname))
  throw new Error("Укажите отдельную базу pilot_drill_* в TEST_DATABASE_URL");
const { db, close } = connect(url);
const api = startApi(url, 0);
try {
  const [existing] = await db.execute(sql`select count(*) as n from farms`);
  assert.equal(Number(existing.n), 0);
  async function call(path: string, method: string, token = "", body?: object, key = "") {
    const res = await fetch(new URL("api/" + path, api.url), {
      method, headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", "Idempotency-Key": key },
      body: body && JSON.stringify(body),
    });
    assert.ok(res.ok, method + " " + path + " " + res.status);
    return res.status === 204 ? null : res.json();
  }
  const { token: host } = await call("farms", "POST");
  const { token: guest } = await call("farms", "POST");
  const lookup = (token: string) => createHash("sha256").update(token).digest("hex");
  const command = (kind: string, cell: number) => call("commands", "POST", host, { kind, cell }, kind);
  await Promise.all([command("collect", 0), command("collect", 0)]);
  await command("start", 1);
  await Bun.sleep(catalog.computer.durationMs + 50);
  await command("claim", 1);
  await command("plant", 2);
  // Supply an extra hash solely for the radio branch of this fixture.
  await db.execute(sql`update farms set state=jsonb_set(state,'{wallet,hashes}','1') where owner=${lookup(host)}`);
  const { order } = await call("radio", "POST", host);
  const path = "radio/" + order.id;
  await call("radio", "POST", host);
  await call(path, "GET", guest);
  await call(path, "POST", guest);
  await Promise.all([call(path, "POST", host), call(path, "POST", host)]);

  const visit = (token: string) => call("visit", "POST", token);
  await visit(guest);
  let report = await pilotReport(db);
  assert.equal(Number(report.loop.planted_in_5m), 1);
  assert.equal(report.loop.d1_pct, null);
  // Move only fixture timestamps. D1 must ignore same-day, D2 and duplicate launches.
  await db.execute(sql`update pilot_events set occurred_at=occurred_at - interval '1 day' where owner=${lookup(host)}`);
  await Promise.all([visit(host), visit(host)]);
  await db.execute(sql`update pilot_events set occurred_at=occurred_at - interval '1 day' where owner=${lookup(host)}`);
  await db.execute(sql`update pilot_events set occurred_at=occurred_at - interval '2 days' where owner=${lookup(guest)}`);
  await visit(guest);
  report = await pilotReport(db);
  for (const [metric, expected] of Object.entries({
    started: 2, collected: 1, computed: 1, claimed: 1, planted: 1, loop_pct: 50,
    d1_eligible: 2, d1_returned: 1, d1_pct: 50,
  })) assert.equal(Number(report.loop[metric]), expected, metric);
  for (const [metric, expected] of Object.entries({ opened: 1, visited: 1, helped: 1, completed: 1, completion_pct: 100 }))
    assert.equal(Number(report.radio[metric]), expected, metric);
  const [returns] = await db.execute(sql`select count(*) as n from pilot_events where kind='return_d1'`);
  assert.equal(Number(returns.n), 1);
  console.log(JSON.stringify(report));
} finally {
  await api.stop();
  await close();
}
