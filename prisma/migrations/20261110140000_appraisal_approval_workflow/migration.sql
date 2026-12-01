ALTER TABLE `appraisal_cycle`
    ADD COLUMN `requires_department_head_review` BOOLEAN NOT NULL DEFAULT false;

ALTER TABLE `appraisal`
    ADD COLUMN `current_approval_stage` ENUM('DEPARTMENT_HEAD', 'HR', 'FINAL') NULL,
    ADD COLUMN `returned_to` ENUM('EMPLOYEE', 'MANAGER') NULL;

ALTER TABLE `appraisal_approval`
    ADD COLUMN `returned_to` ENUM('EMPLOYEE', 'MANAGER') NULL;

UPDATE `appraisal` AS a
INNER JOIN `appraisal_cycle` AS c ON c.`id` = a.`cycle_id`
SET a.`current_approval_stage` = CASE
    WHEN c.`requires_department_head_review` = true THEN 'DEPARTMENT_HEAD'
    ELSE 'HR'
END
WHERE a.`status` = 'PENDING_APPROVAL';

UPDATE `appraisal`
SET `returned_to` = 'MANAGER'
WHERE `status` = 'RETURNED';

ALTER TABLE `appraisal_approval`
    MODIFY COLUMN `decision` ENUM('FORWARDED', 'APPROVED', 'REJECTED', 'RETURNED') NOT NULL,
    ADD COLUMN `stage_name` ENUM('DEPARTMENT_HEAD', 'HR', 'FINAL') NULL;

UPDATE `appraisal_approval`
SET `returned_to` = 'MANAGER'
WHERE `decision` = 'RETURNED';
