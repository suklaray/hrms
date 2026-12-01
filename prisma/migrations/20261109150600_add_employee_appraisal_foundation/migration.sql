CREATE TABLE `appraisal_rating_scale` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uid` VARCHAR(191) NOT NULL,
    `company_id` VARCHAR(191) NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `appraisal_rating_scale_uid_key`(`uid`),
    UNIQUE INDEX `appraisal_rating_scale_company_id_code_key`(`company_id`, `code`),
    INDEX `appraisal_rating_scale_company_id_idx`(`company_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_rating_band` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `rating_scale_id` INTEGER NOT NULL,
    `rating_value` DECIMAL(5, 2) NOT NULL,
    `label` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,

    UNIQUE INDEX `appraisal_rating_band_rating_scale_id_rating_value_key`(`rating_scale_id`, `rating_value`),
    INDEX `appraisal_rating_band_rating_scale_id_idx`(`rating_scale_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_template` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uid` VARCHAR(191) NOT NULL,
    `company_id` VARCHAR(191) NOT NULL,
    `rating_scale_id` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `version` INTEGER NOT NULL DEFAULT 1,
    `description` TEXT NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'ARCHIVED') NOT NULL DEFAULT 'DRAFT',
    `created_by` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `appraisal_template_uid_key`(`uid`),
    UNIQUE INDEX `appraisal_template_company_id_code_version_key`(`company_id`, `code`, `version`),
    INDEX `appraisal_template_company_id_status_idx`(`company_id`, `status`),
    INDEX `appraisal_template_rating_scale_id_idx`(`rating_scale_id`),
    INDEX `appraisal_template_created_by_idx`(`created_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_template_section` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `template_id` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `sequence` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `appraisal_template_section_template_id_code_key`(`template_id`, `code`),
    INDEX `appraisal_template_section_template_id_sequence_idx`(`template_id`, `sequence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_kpi` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `section_id` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `code` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `weight` DECIMAL(5, 2) NOT NULL,
    `is_required` BOOLEAN NOT NULL DEFAULT true,
    `sequence` INTEGER NOT NULL DEFAULT 0,

    UNIQUE INDEX `appraisal_kpi_section_id_code_key`(`section_id`, `code`),
    INDEX `appraisal_kpi_section_id_sequence_idx`(`section_id`, `sequence`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_cycle` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uid` VARCHAR(191) NOT NULL,
    `company_id` VARCHAR(191) NOT NULL,
    `template_id` INTEGER NOT NULL,
    `name` VARCHAR(191) NOT NULL,
    `review_start` DATE NOT NULL,
    `review_end` DATE NOT NULL,
    `opens_at` DATETIME(3) NULL,
    `closes_at` DATETIME(3) NULL,
    `status` ENUM('DRAFT', 'OPEN', 'IN_PROGRESS', 'CLOSED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `created_by` VARCHAR(191) NOT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `appraisal_cycle_uid_key`(`uid`),
    INDEX `appraisal_cycle_company_id_status_idx`(`company_id`, `status`),
    INDEX `appraisal_cycle_template_id_idx`(`template_id`),
    INDEX `appraisal_cycle_created_by_idx`(`created_by`),
    INDEX `appraisal_cycle_review_start_review_end_idx`(`review_start`, `review_end`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `uid` VARCHAR(191) NOT NULL,
    `company_id` VARCHAR(191) NOT NULL,
    `cycle_id` INTEGER NOT NULL,
    `template_id` INTEGER NOT NULL,
    `employee_id` VARCHAR(191) NOT NULL,
    `created_by` VARCHAR(191) NOT NULL,
    `employee_name_snapshot` VARCHAR(191) NOT NULL,
    `employee_position_snapshot` VARCHAR(191) NULL,
    `employee_role_snapshot` VARCHAR(191) NULL,
    `status` ENUM('SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'PENDING_APPROVAL', 'RETURNED', 'REJECTED', 'FINALIZED', 'CANCELLED') NOT NULL DEFAULT 'SELF_ASSESSMENT',
    `final_rating` DECIMAL(5, 2) NULL,
    `outcome` ENUM('PROMOTION', 'SALARY_REVISION', 'BONUS', 'PIP', 'NO_CHANGE', 'OTHER') NULL,
    `outcome_comment` TEXT NULL,
    `compensation_recommendation` DECIMAL(12, 2) NULL,
    `acknowledgment_status` ENUM('PENDING', 'ACKNOWLEDGED', 'DISPUTED', 'NOT_REQUIRED') NOT NULL DEFAULT 'PENDING',
    `acknowledged_at` DATETIME(3) NULL,
    `acknowledgment_comment` TEXT NULL,
    `payroll_implementation_status` ENUM('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED', 'IMPLEMENTED') NOT NULL DEFAULT 'NOT_REQUIRED',
    `payroll_implementation_reference` VARCHAR(191) NULL,
    `finalized_at` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `appraisal_uid_key`(`uid`),
    UNIQUE INDEX `appraisal_cycle_id_employee_id_key`(`cycle_id`, `employee_id`),
    INDEX `appraisal_company_id_status_idx`(`company_id`, `status`),
    INDEX `appraisal_employee_id_createdAt_idx`(`employee_id`, `createdAt`),
    INDEX `appraisal_template_id_idx`(`template_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_assessment` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `appraisal_id` INTEGER NOT NULL,
    `assessment_type` ENUM('SELF', 'MANAGER') NOT NULL,
    `reviewer_empid` VARCHAR(191) NOT NULL,
    `assigned_by` VARCHAR(191) NOT NULL,
    `status` ENUM('DRAFT', 'SUBMITTED') NOT NULL DEFAULT 'DRAFT',
    `overall_rating` DECIMAL(5, 2) NULL,
    `overall_comment` TEXT NULL,
    `submitted_at` DATETIME(3) NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `appraisal_assessment_assignment_key`(`appraisal_id`, `assessment_type`, `reviewer_empid`),
    INDEX `appraisal_assessment_reviewer_empid_status_idx`(`reviewer_empid`, `status`),
    INDEX `appraisal_assessment_assigned_by_idx`(`assigned_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_kpi_rating` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `assessment_id` INTEGER NOT NULL,
    `kpi_id` INTEGER NOT NULL,
    `kpi_name_snapshot` VARCHAR(191) NOT NULL,
    `weight_snapshot` DECIMAL(5, 2) NOT NULL,
    `rating` DECIMAL(5, 2) NOT NULL,
    `rating_label_snapshot` VARCHAR(191) NOT NULL,
    `comment` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `appraisal_kpi_rating_assessment_id_kpi_id_key`(`assessment_id`, `kpi_id`),
    INDEX `appraisal_kpi_rating_kpi_id_idx`(`kpi_id`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_approval` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `appraisal_id` INTEGER NOT NULL,
    `actor_empid` VARCHAR(191) NOT NULL,
    `decision` ENUM('APPROVED', 'REJECTED', 'RETURNED') NOT NULL,
    `stage` INTEGER NOT NULL DEFAULT 1,
    `comment` TEXT NULL,
    `acted_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `appraisal_approval_appraisal_id_acted_at_idx`(`appraisal_id`, `acted_at`),
    INDEX `appraisal_approval_actor_empid_acted_at_idx`(`actor_empid`, `acted_at`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_evidence` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `appraisal_id` INTEGER NOT NULL,
    `added_by` VARCHAR(191) NOT NULL,
    `source` ENUM('EMPLOYEE', 'ATTENDANCE', 'LEAVE', 'TASK', 'PAYROLL', 'DOCUMENT', 'OTHER') NOT NULL,
    `source_record_id` VARCHAR(191) NULL,
    `title` VARCHAR(191) NOT NULL,
    `description` TEXT NULL,
    `storage_key` VARCHAR(191) NULL,
    `file_name` VARCHAR(191) NULL,
    `mime_type` VARCHAR(191) NULL,
    `metadata` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `appraisal_evidence_appraisal_id_source_idx`(`appraisal_id`, `source`),
    INDEX `appraisal_evidence_source_source_record_id_idx`(`source`, `source_record_id`),
    INDEX `appraisal_evidence_added_by_idx`(`added_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_pip` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `appraisal_id` INTEGER NOT NULL,
    `created_by` VARCHAR(191) NOT NULL,
    `start_date` DATE NOT NULL,
    `end_date` DATE NOT NULL,
    `status` ENUM('DRAFT', 'ACTIVE', 'COMPLETED', 'CANCELLED') NOT NULL DEFAULT 'DRAFT',
    `summary` TEXT NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    UNIQUE INDEX `appraisal_pip_appraisal_id_key`(`appraisal_id`),
    INDEX `appraisal_pip_status_end_date_idx`(`status`, `end_date`),
    INDEX `appraisal_pip_created_by_idx`(`created_by`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_pip_goal` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `pip_id` INTEGER NOT NULL,
    `title` VARCHAR(191) NOT NULL,
    `measure` TEXT NOT NULL,
    `due_date` DATE NOT NULL,
    `status` ENUM('NOT_STARTED', 'IN_PROGRESS', 'MET', 'NOT_MET') NOT NULL DEFAULT 'NOT_STARTED',
    `employee_comment` TEXT NULL,
    `reviewer_comment` TEXT NULL,
    `sequence` INTEGER NOT NULL DEFAULT 0,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    `updatedAt` DATETIME(3) NOT NULL,

    INDEX `appraisal_pip_goal_pip_id_sequence_idx`(`pip_id`, `sequence`),
    INDEX `appraisal_pip_goal_due_date_status_idx`(`due_date`, `status`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `appraisal_audit_log` (
    `id` INTEGER NOT NULL AUTO_INCREMENT,
    `appraisal_id` INTEGER NOT NULL,
    `actor_empid` VARCHAR(191) NOT NULL,
    `action` VARCHAR(191) NOT NULL,
    `old_status` ENUM('SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'PENDING_APPROVAL', 'RETURNED', 'REJECTED', 'FINALIZED', 'CANCELLED') NULL,
    `new_status` ENUM('SELF_ASSESSMENT', 'MANAGER_ASSESSMENT', 'PENDING_APPROVAL', 'RETURNED', 'REJECTED', 'FINALIZED', 'CANCELLED') NULL,
    `details` JSON NULL,
    `createdAt` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),

    INDEX `appraisal_audit_log_appraisal_id_createdAt_idx`(`appraisal_id`, `createdAt`),
    INDEX `appraisal_audit_log_actor_empid_createdAt_idx`(`actor_empid`, `createdAt`),
    INDEX `appraisal_audit_log_action_idx`(`action`),
    PRIMARY KEY (`id`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

ALTER TABLE `appraisal_rating_scale`
    ADD CONSTRAINT `appraisal_rating_scale_company_id_fkey`
    FOREIGN KEY (`company_id`) REFERENCES `company`(`uid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_rating_band`
    ADD CONSTRAINT `appraisal_rating_band_rating_scale_id_fkey`
    FOREIGN KEY (`rating_scale_id`) REFERENCES `appraisal_rating_scale`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_template`
    ADD CONSTRAINT `appraisal_template_company_id_fkey`
    FOREIGN KEY (`company_id`) REFERENCES `company`(`uid`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_template_rating_scale_id_fkey`
    FOREIGN KEY (`rating_scale_id`) REFERENCES `appraisal_rating_scale`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_template_created_by_fkey`
    FOREIGN KEY (`created_by`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_template_section`
    ADD CONSTRAINT `appraisal_template_section_template_id_fkey`
    FOREIGN KEY (`template_id`) REFERENCES `appraisal_template`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_kpi`
    ADD CONSTRAINT `appraisal_kpi_section_id_fkey`
    FOREIGN KEY (`section_id`) REFERENCES `appraisal_template_section`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_cycle`
    ADD CONSTRAINT `appraisal_cycle_company_id_fkey`
    FOREIGN KEY (`company_id`) REFERENCES `company`(`uid`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_cycle_template_id_fkey`
    FOREIGN KEY (`template_id`) REFERENCES `appraisal_template`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_cycle_created_by_fkey`
    FOREIGN KEY (`created_by`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal`
    ADD CONSTRAINT `appraisal_company_id_fkey`
    FOREIGN KEY (`company_id`) REFERENCES `company`(`uid`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_cycle_id_fkey`
    FOREIGN KEY (`cycle_id`) REFERENCES `appraisal_cycle`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_template_id_fkey`
    FOREIGN KEY (`template_id`) REFERENCES `appraisal_template`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_employee_id_fkey`
    FOREIGN KEY (`employee_id`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_created_by_fkey`
    FOREIGN KEY (`created_by`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_assessment`
    ADD CONSTRAINT `appraisal_assessment_appraisal_id_fkey`
    FOREIGN KEY (`appraisal_id`) REFERENCES `appraisal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_assessment_reviewer_empid_fkey`
    FOREIGN KEY (`reviewer_empid`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_assessment_assigned_by_fkey`
    FOREIGN KEY (`assigned_by`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_kpi_rating`
    ADD CONSTRAINT `appraisal_kpi_rating_assessment_id_fkey`
    FOREIGN KEY (`assessment_id`) REFERENCES `appraisal_assessment`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_kpi_rating_kpi_id_fkey`
    FOREIGN KEY (`kpi_id`) REFERENCES `appraisal_kpi`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_approval`
    ADD CONSTRAINT `appraisal_approval_appraisal_id_fkey`
    FOREIGN KEY (`appraisal_id`) REFERENCES `appraisal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_approval_actor_empid_fkey`
    FOREIGN KEY (`actor_empid`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_evidence`
    ADD CONSTRAINT `appraisal_evidence_appraisal_id_fkey`
    FOREIGN KEY (`appraisal_id`) REFERENCES `appraisal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_evidence_added_by_fkey`
    FOREIGN KEY (`added_by`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_pip`
    ADD CONSTRAINT `appraisal_pip_appraisal_id_fkey`
    FOREIGN KEY (`appraisal_id`) REFERENCES `appraisal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_pip_created_by_fkey`
    FOREIGN KEY (`created_by`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_pip_goal`
    ADD CONSTRAINT `appraisal_pip_goal_pip_id_fkey`
    FOREIGN KEY (`pip_id`) REFERENCES `appraisal_pip`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE `appraisal_audit_log`
    ADD CONSTRAINT `appraisal_audit_log_appraisal_id_fkey`
    FOREIGN KEY (`appraisal_id`) REFERENCES `appraisal`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD CONSTRAINT `appraisal_audit_log_actor_empid_fkey`
    FOREIGN KEY (`actor_empid`) REFERENCES `users`(`empid`) ON DELETE RESTRICT ON UPDATE CASCADE;
