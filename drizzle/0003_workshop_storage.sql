CREATE TABLE "players" (
	"owner" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workshop_events_v2" (
	"owner" text NOT NULL,
	"kind" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_events_v2_owner_kind_pk" PRIMARY KEY("owner","kind")
);
--> statement-breakpoint
CREATE TABLE "workshop_receipts_v2" (
	"owner" text NOT NULL,
	"request_key" text NOT NULL,
	"command" jsonb NOT NULL,
	"state" jsonb NOT NULL,
	CONSTRAINT "workshop_receipts_v2_owner_request_key_pk" PRIMARY KEY("owner","request_key")
);
--> statement-breakpoint
CREATE TABLE "workshops_v2" (
	"owner" text PRIMARY KEY NOT NULL,
	"state" jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "max_sessions" DROP CONSTRAINT "max_sessions_owner_farms_owner_fk";
--> statement-breakpoint
INSERT INTO "players" ("owner") SELECT "owner" FROM "farms";
--> statement-breakpoint
ALTER TABLE "workshop_events_v2" ADD CONSTRAINT "workshop_events_v2_owner_workshops_v2_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."workshops_v2"("owner") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_receipts_v2" ADD CONSTRAINT "workshop_receipts_v2_owner_workshops_v2_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."workshops_v2"("owner") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshops_v2" ADD CONSTRAINT "workshops_v2_owner_players_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."players"("owner") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "max_sessions" ADD CONSTRAINT "max_sessions_owner_players_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."players"("owner") ON DELETE cascade ON UPDATE no action;
