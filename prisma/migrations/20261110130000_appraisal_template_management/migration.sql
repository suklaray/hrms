ALTER TABLE `appraisal_kpi`
    ADD COLUMN `evaluation_criteria` TEXT NULL;

CREATE TABLE `appraisal_template_eligibility` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `template_id` INTEGER NOT NULL,
    `criterion` ENUM('EMPLOYEE', 'DEPARTMENT', 'DESIGNATION', 'EMPLOYEE_TYPE', 'ROLE') NOT NULL,
    `value` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    UNIQUE INDEX `appraisal_template_eligibility_template_id_criterion_value_key`(`template_id`, `criterion`, `value`),
    INDEX `appraisal_template_eligibility_template_id_criterion_idx`(`template_id`, `criterion`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `appraisal_template_eligibility`
    ADD CONSTRAINT `appraisal_template_eligibility_template_id_fkey`
    FOREIGN KEY (`template_id`) REFERENCES `appraisal_template`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;
