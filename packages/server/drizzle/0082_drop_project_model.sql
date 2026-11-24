-- A project's single model becomes its own Default row (a-models-page-you-can-scan decision 13): its every kind of work still runs on it.
UPDATE `projects` SET `model_rows` = json_object('default', json_object('model', `model`)) WHERE `model` IS NOT NULL AND `model` != '';
--> statement-breakpoint
ALTER TABLE `projects` DROP COLUMN `model`;
