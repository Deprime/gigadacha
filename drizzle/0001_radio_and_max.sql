CREATE TABLE "radio_flags" (
	"owner" text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE "radio_orders" (
	"id" text PRIMARY KEY NOT NULL,
	"host" text NOT NULL,
	"guest" text,
	"installed" boolean DEFAULT false NOT NULL,
	CONSTRAINT "radio_orders_host_unique" UNIQUE("host")
);
--> statement-breakpoint
CREATE TABLE "max_sessions" (
	"digest" text PRIMARY KEY NOT NULL,
	"owner" text NOT NULL,
	"expires" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "radio_flags" ADD CONSTRAINT "radio_flags_owner_farms_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."farms"("owner") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_orders" ADD CONSTRAINT "radio_orders_host_farms_owner_fk" FOREIGN KEY ("host") REFERENCES "public"."farms"("owner") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "radio_orders" ADD CONSTRAINT "radio_orders_guest_farms_owner_fk" FOREIGN KEY ("guest") REFERENCES "public"."farms"("owner") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "max_sessions" ADD CONSTRAINT "max_sessions_owner_farms_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."farms"("owner") ON DELETE cascade ON UPDATE no action;