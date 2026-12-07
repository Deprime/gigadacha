CREATE TABLE "farms" (
	"owner" text PRIMARY KEY NOT NULL,
	"state" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "command_receipts" (
	"owner" text NOT NULL,
	"request_key" text NOT NULL,
	"command" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	CONSTRAINT "command_receipts_owner_request_key_pk" PRIMARY KEY("owner","request_key")
);
--> statement-breakpoint
ALTER TABLE "command_receipts" ADD CONSTRAINT "command_receipts_owner_farms_owner_fk" FOREIGN KEY ("owner") REFERENCES "public"."farms"("owner") ON DELETE cascade ON UPDATE no action;