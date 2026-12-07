import { sql } from "drizzle-orm";
import type { connect } from "./db/connection";
import { pilotEvents } from "./db/schema";

type Database = ReturnType<typeof connect>["db"];
type Writer = Pick<Database, "insert">;
type Milestone = "first_start" | "first_collect" | "first_compute" | "first_claim" | "first_plant"
  | "radio_open" | "radio_visit" | "radio_help" | "radio_complete";

export function milestone(db: Writer, owner: string, kind: Milestone, scope = "") {
  return db.insert(pilotEvents).values({ owner, kind, scope }).onConflictDoNothing();
}

// Only launch/foreground requests reach this query. The database dates both visits.
export function recordVisit(db: Database, owner: string) {
  return db.execute(sql`
    insert into pilot_events (owner, kind)
    select owner, 'return_d1' from pilot_events
    where owner = ${owner} and kind = 'first_start'
      and (now() at time zone 'Asia/Yekaterinburg')::date =
          (occurred_at at time zone 'Asia/Yekaterinburg')::date + 1
    on conflict do nothing
  `);
}

export async function pilotReport(db: Database) {
  const [loop] = await db.execute(sql`
    with cohort as (
      select s.owner, (s.occurred_at at time zone 'Asia/Yekaterinburg')::date as day,
        array_agg(e.kind) as events,
        bool_or(e.kind='first_plant' and e.occurred_at <= s.occurred_at + interval '5 minutes') as planted_5m
      from pilot_events s join pilot_events e on e.owner = s.owner
      where s.kind = 'first_start' group by s.owner, s.occurred_at
    ), counts as (
      select count(*) as started,
        count(*) filter (where 'first_collect' = any(events)) as collected,
        count(*) filter (where 'first_compute' = any(events)) as computed,
        count(*) filter (where 'first_claim' = any(events)) as claimed,
        count(*) filter (where 'first_plant' = any(events)) as planted,
        count(*) filter (where planted_5m) as planted_in_5m,
        count(*) filter (where mature) as d1_eligible,
        count(*) filter (where mature and 'return_d1' = any(events)) as d1_returned
      from (select *, day + 1 < (now() at time zone 'Asia/Yekaterinburg')::date as mature from cohort) c
    ) select *, round(100.0 * planted / nullif(started,0),1) as loop_pct,
       round(100.0 * d1_returned / nullif(d1_eligible,0),1) as d1_pct from counts
  `);
  const [radio] = await db.execute(sql`
    with orders as (
      select o.scope, bool_or(e.kind='radio_visit') as visited, bool_or(e.kind='radio_help') as helped,
        bool_or(e.kind='radio_complete') as completed
      from pilot_events o join pilot_events e on e.scope=o.scope
      where o.kind='radio_open' group by o.scope
    ) select count(*) as opened, count(*) filter (where visited) as visited,
       count(*) filter (where helped) as helped, count(*) filter (where completed) as completed,
       round(100.0 * count(*) filter (where completed) / nullif(count(*),0),1) as completion_pct from orders
  `);
  return { loop, radio };
}
