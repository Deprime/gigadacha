import { pgTable, text, jsonb, primaryKey, boolean, timestamp } from "drizzle-orm/pg-core";
import type { Command, Farm } from "../economy";
import type { Action, Workshop } from "../v2/workshop";

export const players = pgTable("players", { owner: text("owner").primaryKey() });

export const workshops = pgTable("workshops_v2", {
  owner: text("owner").primaryKey().references(() => players.owner, { onDelete: "cascade" }),
  state: jsonb("state").$type<Workshop>().notNull(),
});

export const workshopReceipts = pgTable("workshop_receipts_v2", {
  owner: text("owner").notNull().references(() => workshops.owner, { onDelete: "cascade" }),
  key: text("request_key").notNull(),
  command: jsonb("command").$type<Action>().notNull(),
  state: jsonb("state").$type<Workshop>().notNull(),
}, table => [primaryKey({ columns: [table.owner, table.key] })]);

export const workshopEvents = pgTable("workshop_events_v2", {
  owner: text("owner").notNull().references(() => workshops.owner, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  at: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.owner, table.kind] })]);

export const farms = pgTable("farms", {
  owner: text("owner").primaryKey(),
  state: jsonb("state").$type<Farm>().notNull(),
});

export type CommandResult = { farm: Farm; collected: number };
export const receipts = pgTable("command_receipts", {
  owner: text("owner").notNull().references(() => farms.owner, { onDelete: "cascade" }),
  key: text("request_key").notNull(),
  command: jsonb("command").$type<Command>().notNull(),
  result: jsonb("result").$type<CommandResult>().notNull(),
}, table => [primaryKey({ columns: [table.owner, table.key] })]);

export const sessions = pgTable("max_sessions", {
  digest: text("digest").primaryKey(),
  owner: text("owner").notNull().references(() => players.owner, { onDelete: "cascade" }),
  expires: timestamp("expires", { withTimezone: true }).notNull(),
});

export const radios = pgTable("radio_orders", {
  id: text("id").primaryKey(),
  host: text("host").notNull().unique().references(() => farms.owner, { onDelete: "cascade" }),
  guest: text("guest").references(() => farms.owner),
  installed: boolean("installed").default(false).notNull(),
});

export const flags = pgTable("radio_flags", {
  owner: text("owner").primaryKey().references(() => farms.owner, { onDelete: "cascade" }),
});

export const pilotEvents = pgTable("pilot_events", {
  owner: text("owner").notNull().references(() => farms.owner, { onDelete: "cascade" }),
  kind: text("kind").notNull(),
  scope: text("scope").notNull().default(""),
  at: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
}, table => [primaryKey({ columns: [table.owner, table.kind, table.scope] })]);
