ALTER TABLE `appraisal_cycle`
    ADD COLUMN `description` TEXT NULL,
    ADD COLUMN `cycle_type` ENUM('ANNUAL', 'HALF_YEARLY', 'QUARTERLY', 'PROBATION') NOT NULL DEFAULT 'ANNUAL',
    ADD COLUMN `self_assessment_deadline` DATE NULL,
    ADD COLUMN `manager_review_deadline` DATE NULL;

CREATE TABLE `appraisal_cycle_eligibility` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `cycle_id` INTEGER NOT NULL,
    `criterion` ENUM('EMPLOYEE', 'DEPARTMENT', 'DESIGNATION', 'EMPLOYEE_TYPE', 'ROLE') NOT NULL,
    `value` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `appraisal_cycle_eligibility_cycle_id_criterion_value_key`(`cycle_id`, `criterion`, `value`),
    INDEX `appraisal_cycle_eligibility_cycle_id_criterion_idx`(`cycle_id`, `criterion`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `appraisal_cycle_eligibility`
    ADD CONSTRAINT `appraisal_cycle_eligibility_cycle_id_fkey`
    FOREIGN KEY (`cycle_id`) REFERENCES `appraisal_cycle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
