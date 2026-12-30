ALTER TABLE `sessions` ADD `orchestrator` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `new_chat_ended_at` integer;--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_one_orchestrator` ON `sessions` (`project_id`) WHERE "sessions"."orchestrator" = 1;