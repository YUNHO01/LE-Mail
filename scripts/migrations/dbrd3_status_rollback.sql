-- DBRD-3 Rollback Script: revert blocked/review status enum expansion safely
-- 1. Map expanded statuses back to legacy values before shrinking ENUM
UPDATE `desk_tasks` SET `status` = 'backlog' WHERE `status` = 'blocked';
UPDATE `desk_tasks` SET `status` = 'doing' WHERE `status` = 'review';

UPDATE `desk_lanes` SET `status` = 'backlog' WHERE `status` = 'blocked';
UPDATE `desk_lanes` SET `status` = 'doing' WHERE `status` = 'review';

-- 2. Shrink ENUM columns back to legacy 4-value set
ALTER TABLE `desk_lanes`
  MODIFY COLUMN `status` ENUM('backlog', 'todo', 'doing', 'done') NOT NULL DEFAULT 'todo';

ALTER TABLE `desk_tasks`
  MODIFY COLUMN `status` ENUM('backlog', 'todo', 'doing', 'done') NOT NULL DEFAULT 'backlog';
