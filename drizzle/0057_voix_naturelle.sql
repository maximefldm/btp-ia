ALTER TABLE "ai_usage" ADD COLUMN "voice_seconds" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "plans" ADD COLUMN "max_voice_minutes" integer;--> statement-breakpoint
UPDATE "plans" SET "max_voice_minutes" = CASE "code" WHEN 'pro' THEN 600 WHEN 'entreprise' THEN 2000 ELSE 20 END WHERE "code" IN ('pro', 'entreprise', 'testeurs');
