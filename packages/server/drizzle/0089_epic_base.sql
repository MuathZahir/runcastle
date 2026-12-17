ALTER TABLE `sessions` ADD `epic_base` text;--> statement-breakpoint
-- Epics that exist already keep the branch they were cut from
-- (you-choose-the-branch-when-work-starts decision 4): the event their cut left
-- names it.
UPDATE `sessions`
SET `epic_base` = (
  SELECT json_extract(`events`.`data`, '$.base')
  FROM `events`
  WHERE `events`.`type` = 'epic.branch_cut'
    AND json_extract(`events`.`data`, '$.sessionId') = `sessions`.`id`
    AND json_extract(`events`.`data`, '$.branch') = `sessions`.`epic_branch`
  ORDER BY `events`.`id` DESC
  LIMIT 1
)
WHERE `epic_branch` IS NOT NULL AND `epic_base` IS NULL;
--> statement-breakpoint
-- One whose event is gone takes the branch its project has stored, when it has one.
UPDATE `sessions`
SET `epic_base` = (SELECT `session_branch` FROM `projects` WHERE `projects`.`id` = `sessions`.`project_id`)
WHERE `epic_branch` IS NOT NULL AND `epic_base` IS NULL;
