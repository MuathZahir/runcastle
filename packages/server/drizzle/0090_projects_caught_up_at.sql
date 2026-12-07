ALTER TABLE `projects` ADD `caught_up_at` integer;--> statement-breakpoint
-- Every project starts caught up at the upgrade: the catch-up lists only what lands from here on.
UPDATE `projects` SET `caught_up_at` = CAST(strftime('%s', 'now') AS integer) * 1000;