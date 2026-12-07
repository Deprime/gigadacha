CREATE TABLE "pilot_events" (
	"owner" text NOT NULL,
	"kind" text NOT NULL,
	"scope" text DEFAULT '' NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pilot_events_owner_kind_scope_pk" PRIMARY KEY("owner","kind","scope")
);
--> statement-breakpoint
ALTER TABLE "pilot_events" ADD CONSTRAINT "pilot_events_owner_farms_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."farms"("owner") ON DELETE cascade ON UPDATE no action;