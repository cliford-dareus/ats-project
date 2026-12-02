CREATE TABLE `activity_log` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization_id` varchar(255) NOT NULL,
	`actor_id` varchar(255) NOT NULL,
	`actor_name` varchar(255) NOT NULL,
	`action` varchar(64) NOT NULL,
	`entity_type` enum('job','candidate','application','interview','plugin') NOT NULL,
	`entity_id` int NOT NULL,
	`summary` varchar(512) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `activity_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `applications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`job_id` int,
	`current_stage_id` int,
	`candidate` int,
	`can_contact` boolean DEFAULT false,
	`position_in_stage` int NOT NULL DEFAULT 0,
	`organization` varchar(255) NOT NULL,
	`subdomain` varchar(255) NOT NULL,
	`cover_letter` text,
	`referral_source` varchar(255),
	`expected_salary` varchar(255),
	`earliest_start_date` varchar(255),
	`resume_score` int,
	`resume_score_fit` int,
	`resume_score_skills` int,
	`resume_score_experience` int,
	`resume_score_summary` text,
	`resume_scored_at` timestamp,
	`resume_score_model` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`deleted_at` timestamp,
	CONSTRAINT `applications_id` PRIMARY KEY(`id`),
	CONSTRAINT `application_job_candidate_unique` UNIQUE(`job_id`,`candidate`)
);
--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`file_name` varchar(255) NOT NULL,
	`file_url` varchar(255) NOT NULL,
	`candidate_id` int NOT NULL,
	`attachment_type` enum('RESUME','COVER_LETTER','OFFER_LETTER','OTHER'),
	CONSTRAINT `attachments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `automation_rule` (
	`id` varchar(30) NOT NULL,
	`job_id` int NOT NULL,
	`org_id` varchar(255) NOT NULL,
	`name` varchar(255) NOT NULL,
	`enabled` boolean DEFAULT true,
	`trigger` json NOT NULL DEFAULT ('{"template":"","options":[],"delay":1,"delayFormat":"minutes"}'),
	`delay` json NOT NULL DEFAULT ('{"template":"","options":[],"delay":1,"delayFormat":"minutes"}'),
	`action` json NOT NULL DEFAULT ('{"template":"","options":[],"delay":1,"delayFormat":"minutes"}'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `automation_rule_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `candidate_portal_tokens` (
	`id` int AUTO_INCREMENT NOT NULL,
	`candidate_id` int NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`expires_at` timestamp NOT NULL,
	`revoked_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `candidate_portal_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `candidate_portal_tokens_token_hash_unique` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `candidate` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`email` varchar(255) NOT NULL,
	`phone` varchar(255) NOT NULL,
	`cv_path` varchar(255) NOT NULL,
	`subdomain` varchar(255) NOT NULL,
	`location` varchar(255) NOT NULL,
	`address` varchar(255) NOT NULL,
	`city` varchar(255) NOT NULL,
	`state` varchar(255) NOT NULL,
	`zip_code` varchar(255) NOT NULL,
	`organization` varchar(255) NOT NULL,
	`portfolio_url` varchar(255),
	`linkedin_url` varchar(255),
	`status` enum('ACTIVE','REJECTED','HIRED') DEFAULT 'ACTIVE',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`deleted_at` timestamp,
	CONSTRAINT `candidate_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `checkr_background_checks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`application_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`environment` enum('test','live') NOT NULL DEFAULT 'test',
	`package_slug` varchar(128) NOT NULL,
	`checkr_candidate_id` varchar(128),
	`checkr_invitation_id` varchar(128),
	`checkr_report_id` varchar(128),
	`invitation_status` enum('pending','completed','expired','canceled'),
	`report_status` enum('pending','complete','suspended','dispute','canceled'),
	`report_result` enum('clear','consider'),
	`adjudication` enum('engaged','pre_adverse_action','post_adverse_action'),
	`invitation_url` varchar(500),
	`invitation_expires_at` timestamp,
	`report_completed_at` timestamp,
	`consent_confirmed_by` varchar(255),
	`consent_confirmed_at` timestamp,
	`error_message` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `checkr_background_checks_id` PRIMARY KEY(`id`),
	CONSTRAINT `checkr_application_unique` UNIQUE(`application_id`)
);
--> statement-breakpoint
CREATE TABLE `departments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	CONSTRAINT `departments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `docusign_envelopes` (
	`id` int AUTO_INCREMENT NOT NULL,
	`application_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`environment` enum('demo','production') NOT NULL DEFAULT 'demo',
	`template_id` varchar(128) NOT NULL,
	`template_role_name` varchar(128) NOT NULL DEFAULT 'Candidate',
	`envelope_id` varchar(128),
	`envelope_status` varchar(32),
	`recipient_status` varchar(32),
	`recipient_name` varchar(255),
	`recipient_email` varchar(255),
	`email_subject` varchar(500),
	`sent_by` varchar(255),
	`sent_at` timestamp,
	`completed_at` timestamp,
	`declined_at` timestamp,
	`voided_reason` varchar(200),
	`error_message` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `docusign_envelopes_id` PRIMARY KEY(`id`),
	CONSTRAINT `docusign_application_unique` UNIQUE(`application_id`)
);
--> statement-breakpoint
CREATE TABLE `interview_prep` (
	`id` int AUTO_INCREMENT NOT NULL,
	`application_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`stage_name` varchar(64),
	`model` varchar(255) NOT NULL,
	`questions` json NOT NULL,
	`insights` json NOT NULL,
	`generated_at` timestamp NOT NULL DEFAULT (now()),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `interview_prep_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `interviews` (
	`id` int AUTO_INCREMENT NOT NULL,
	`applications_id` int,
	`locations` varchar(255) NOT NULL,
	`start_at` timestamp,
	`end_at` timestamp,
	`type` enum('VIDEO','PHONE','ONSITE'),
	`organization` varchar(255) NOT NULL,
	`link` varchar(255),
	`status` enum('SCHEDULE','AWAITING_FEEDBACK','COMPLETE','HOLD_PENDING','CANCELLED') DEFAULT 'SCHEDULE',
	`hold_token` varchar(64),
	`hold_status` enum('NONE','TENTATIVE','CONFIRMED','DECLINED','EXPIRED','RELEASED') DEFAULT 'NONE',
	`hold_expires_at` timestamp,
	`hold_email_sent_at` timestamp,
	`reminder_sent_at` timestamp,
	`cancel_reason` varchar(255),
	`calendar_event_id` varchar(255),
	`calendar_owner_id` varchar(255),
	`scheduling_provider` enum('google','calendly','zoom') NOT NULL DEFAULT 'google',
	`calendly_event_type_uri` varchar(255),
	`calendly_event_type_name` varchar(255),
	`calendly_event_uri` varchar(255),
	`calendly_invitee_uri` varchar(255),
	`zoom_meeting_id` varchar(64),
	`interviewer_ids` json DEFAULT ('[]'),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `interviews_id` PRIMARY KEY(`id`),
	CONSTRAINT `interviews_hold_token_uid` UNIQUE(`hold_token`)
);
--> statement-breakpoint
CREATE TABLE `job_listing` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`location` varchar(255) NOT NULL,
	`description` text NOT NULL,
	`salary_up_to` varchar(255) NOT NULL,
	`salary_from` varchar(255),
	`department` int NOT NULL,
	`subdomain` varchar(255) NOT NULL,
	`organization` varchar(255) NOT NULL,
	`status` enum('OPEN','CLOSED','DRAFT','ARCHIVED','PENDING') DEFAULT 'PENDING',
	`type` enum('FULL_TIME','PART_TIME','REMOTE','INTERNSHIP','CONTRACT') DEFAULT 'FULL_TIME',
	`created_by` varchar(255) NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	`deleted_at` timestamp,
	CONSTRAINT `job_listing_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `job_syndication` (
	`id` int AUTO_INCREMENT NOT NULL,
	`job_id` int NOT NULL,
	`board_id` varchar(32) NOT NULL,
	`status` enum('not_syndicated','syndicated','failed','posted') NOT NULL DEFAULT 'not_syndicated',
	`external_url` varchar(500),
	`error_message` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `job_syndication_id` PRIMARY KEY(`id`),
	CONSTRAINT `job_syndication_job_board_unique` UNIQUE(`job_id`,`board_id`)
);
--> statement-breakpoint
CREATE TABLE `job_technologies` (
	`id` int AUTO_INCREMENT NOT NULL,
	`job_id` int NOT NULL,
	`technology_id` int NOT NULL,
	CONSTRAINT `job_technologies_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `org_api_keys` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization` varchar(255) NOT NULL,
	`name` varchar(100) NOT NULL,
	`key_prefix` varchar(32) NOT NULL,
	`key_hash` varchar(64) NOT NULL,
	`key_last4` varchar(4) NOT NULL,
	`scopes` json NOT NULL,
	`created_by` varchar(255),
	`last_used_at` timestamp,
	`expires_at` timestamp,
	`revoked_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `org_api_keys_id` PRIMARY KEY(`id`),
	CONSTRAINT `org_api_keys_key_hash_unique` UNIQUE(`key_hash`)
);
--> statement-breakpoint
CREATE TABLE `org_to_department` (
	`id` int AUTO_INCREMENT NOT NULL,
	`department_id` int NOT NULL,
	`organization_id` varchar(255) NOT NULL,
	CONSTRAINT `org_to_department_id` PRIMARY KEY(`id`),
	CONSTRAINT `unique_org_dept` UNIQUE(`department_id`,`organization_id`)
);
--> statement-breakpoint
CREATE TABLE `organization` (
	`clerk_id` varchar(255) NOT NULL,
	`name` varchar(255) NOT NULL,
	`locations` varchar(255) NOT NULL DEFAULT 'New-York',
	`phone` varchar(255) NOT NULL DEFAULT '305-555-0100',
	`email` varchar(255) NOT NULL DEFAULT 'company@example.com',
	`primary_color` varchar(255) NOT NULL DEFAULT 'purple',
	`font_family` varchar(255) NOT NULL DEFAULT 'sans',
	`subdomain` varchar(255) NOT NULL,
	`logo_url` varchar(500),
	`tagline` varchar(160),
	`plugins` json NOT NULL DEFAULT ('{"enabled":[],"settings":{}}'),
	`theme` json,
	CONSTRAINT `organization_clerk_id` PRIMARY KEY(`clerk_id`),
	CONSTRAINT `organization_subdomain_unique` UNIQUE(`subdomain`)
);
--> statement-breakpoint
CREATE TABLE `organization_member` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` varchar(255) NOT NULL,
	`organization_id` varchar(255) NOT NULL,
	`role` varchar(64) NOT NULL DEFAULT 'org:member',
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `organization_member_id` PRIMARY KEY(`id`),
	CONSTRAINT `unique_user_org` UNIQUE(`user_id`,`organization_id`)
);
--> statement-breakpoint
CREATE TABLE `report_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization` varchar(255) NOT NULL,
	`report_type` varchar(100) NOT NULL,
	`date_from` timestamp NOT NULL,
	`date_to` timestamp NOT NULL,
	`metrics` text,
	`generated_by` varchar(255) NOT NULL,
	`generated_by_name` varchar(255),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `report_history_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `score_cards` (
	`id` int AUTO_INCREMENT NOT NULL,
	`interviews_id` int,
	`interviewer` varchar(255) NOT NULL,
	`decision` enum('ADVANCE IMMEDIATELY','REJECT IMMEDIATELY','NO_DECISION') DEFAULT 'NO_DECISION',
	`overall_recommendations` enum('DEFINITELY_NO','NO','YES','STRONG_YES','NO_DECISION') DEFAULT 'NO_DECISION',
	`feedback` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `score_cards_id` PRIMARY KEY(`id`),
	CONSTRAINT `score_cards_interview_unique` UNIQUE(`interviews_id`)
);
--> statement-breakpoint
CREATE TABLE `screening_answers` (
	`id` int AUTO_INCREMENT NOT NULL,
	`application_id` int NOT NULL,
	`question_id` int,
	`question_text` text NOT NULL,
	`question_type` varchar(32) NOT NULL,
	`sort_order` int NOT NULL DEFAULT 0,
	`answer_text` text NOT NULL,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `screening_answers_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `screening_questions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`job_id` int NOT NULL,
	`question_text` text NOT NULL,
	`type` enum('short_text','long_text','yes_no','single_choice','number') NOT NULL,
	`options` json,
	`is_required` boolean NOT NULL DEFAULT false,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `screening_questions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sms_consents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`candidate_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`status` enum('consented','opted_out') NOT NULL DEFAULT 'consented',
	`source` enum('apply_form','recruiter','sms_reply') NOT NULL DEFAULT 'recruiter',
	`recorded_by` varchar(255),
	`recorded_at` timestamp NOT NULL DEFAULT (now()),
	`note` varchar(500),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `sms_consents_id` PRIMARY KEY(`id`),
	CONSTRAINT `sms_consents_candidate_org_unique` UNIQUE(`candidate_id`,`organization`)
);
--> statement-breakpoint
CREATE TABLE `stages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`job_id` int NOT NULL,
	`stage_name` enum('Applied','New Candidate','Screening','Phone Interview','Interview','Offer','Drafted'),
	`stage_order_id` int NOT NULL,
	`color` varchar(255),
	`need_schedule` boolean DEFAULT true,
	`assign_to` varchar(255),
	CONSTRAINT `stages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `sterling_background_checks` (
	`id` int AUTO_INCREMENT NOT NULL,
	`application_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`environment` enum('test','live') NOT NULL DEFAULT 'test',
	`package_id` varchar(128) NOT NULL,
	`package_name` varchar(255),
	`sterling_candidate_id` varchar(128),
	`sterling_screening_id` varchar(128),
	`status` varchar(64),
	`sub_status` varchar(64),
	`result` varchar(32),
	`report_url` varchar(500),
	`invite_url` varchar(500),
	`invite_method` enum('email','link') NOT NULL DEFAULT 'email',
	`submitted_at` timestamp,
	`estimated_completion_at` timestamp,
	`consent_confirmed_by` varchar(255),
	`consent_confirmed_at` timestamp,
	`error_message` text,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `sterling_background_checks_id` PRIMARY KEY(`id`),
	CONSTRAINT `sterling_application_unique` UNIQUE(`application_id`)
);
--> statement-breakpoint
CREATE TABLE `technologies` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(255) NOT NULL,
	`years_experience` int,
	CONSTRAINT `technologies_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `users_table` (
	`id` varchar(255) NOT NULL,
	`name` varchar(255) NOT NULL,
	`email` varchar(255) NOT NULL,
	`image_url` varchar(512),
	`username` varchar(64),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `users_table_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_table_email_unique` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `webhook_deliveries` (
	`id` int AUTO_INCREMENT NOT NULL,
	`delivery_id` varchar(36) NOT NULL,
	`subscription_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`event` varchar(64) NOT NULL,
	`event_id` varchar(36) NOT NULL,
	`attempt` int NOT NULL DEFAULT 1,
	`status` enum('delivered','failed','error') NOT NULL,
	`status_code` int,
	`response_snippet` text,
	`error_message` varchar(512),
	`duration_ms` int,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	CONSTRAINT `webhook_deliveries_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `webhook_subscriptions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization` varchar(255) NOT NULL,
	`url` varchar(2048) NOT NULL,
	`events` json NOT NULL,
	`signing_secret` text NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_by` varchar(255),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `webhook_subscriptions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `whatsapp_consents` (
	`id` int AUTO_INCREMENT NOT NULL,
	`organization` varchar(255) NOT NULL,
	`candidate_id` int NOT NULL,
	`phone_e164` varchar(32) NOT NULL,
	`source` varchar(64) NOT NULL DEFAULT 'manual',
	`consented_by` varchar(255),
	`consented_at` timestamp,
	`revoked_by` varchar(255),
	`revoked_at` timestamp,
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `whatsapp_consents_id` PRIMARY KEY(`id`),
	CONSTRAINT `whatsapp_consents_org_candidate_unique` UNIQUE(`organization`,`candidate_id`)
);
--> statement-breakpoint
CREATE TABLE `whatsapp_messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`application_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`candidate_id` int NOT NULL,
	`to_phone` varchar(32) NOT NULL,
	`template_content_sid` varchar(64) NOT NULL,
	`template_variables` json NOT NULL DEFAULT ('{}'),
	`twilio_message_sid` varchar(64),
	`status` varchar(32),
	`error_message` text,
	`sent_by` varchar(255),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `whatsapp_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `activity_log` ADD CONSTRAINT `activity_log_organization_id_organization_clerk_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_job_id_job_listing_id_fk` FOREIGN KEY (`job_id`) REFERENCES `job_listing`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_current_stage_id_stages_id_fk` FOREIGN KEY (`current_stage_id`) REFERENCES `stages`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `applications` ADD CONSTRAINT `applications_candidate_candidate_id_fk` FOREIGN KEY (`candidate`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `automation_rule` ADD CONSTRAINT `automation_rule_job_id_job_listing_id_fk` FOREIGN KEY (`job_id`) REFERENCES `job_listing`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `automation_rule` ADD CONSTRAINT `automation_rule_org_id_organization_clerk_id_fk` FOREIGN KEY (`org_id`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `candidate_portal_tokens` ADD CONSTRAINT `candidate_portal_tokens_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `checkr_background_checks` ADD CONSTRAINT `checkr_background_checks_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `docusign_envelopes` ADD CONSTRAINT `docusign_envelopes_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `interview_prep` ADD CONSTRAINT `interview_prep_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `interviews` ADD CONSTRAINT `interviews_applications_id_applications_id_fk` FOREIGN KEY (`applications_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `job_syndication` ADD CONSTRAINT `job_syndication_job_id_job_listing_id_fk` FOREIGN KEY (`job_id`) REFERENCES `job_listing`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `job_technologies` ADD CONSTRAINT `job_technologies_job_id_job_listing_id_fk` FOREIGN KEY (`job_id`) REFERENCES `job_listing`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `job_technologies` ADD CONSTRAINT `job_technologies_technology_id_technologies_id_fk` FOREIGN KEY (`technology_id`) REFERENCES `technologies`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `org_api_keys` ADD CONSTRAINT `org_api_keys_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `org_to_department` ADD CONSTRAINT `org_to_department_department_id_departments_id_fk` FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `org_to_department` ADD CONSTRAINT `org_to_department_organization_id_organization_clerk_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`clerk_id`) ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_member` ADD CONSTRAINT `organization_member_user_id_users_table_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users_table`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `organization_member` ADD CONSTRAINT `organization_member_organization_id_organization_clerk_id_fk` FOREIGN KEY (`organization_id`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `report_history` ADD CONSTRAINT `report_history_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `score_cards` ADD CONSTRAINT `score_cards_interviews_id_interviews_id_fk` FOREIGN KEY (`interviews_id`) REFERENCES `interviews`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `screening_answers` ADD CONSTRAINT `screening_answers_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `screening_answers` ADD CONSTRAINT `screening_answers_question_id_screening_questions_id_fk` FOREIGN KEY (`question_id`) REFERENCES `screening_questions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `screening_questions` ADD CONSTRAINT `screening_questions_job_id_job_listing_id_fk` FOREIGN KEY (`job_id`) REFERENCES `job_listing`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sms_consents` ADD CONSTRAINT `sms_consents_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stages` ADD CONSTRAINT `stages_job_id_job_listing_id_fk` FOREIGN KEY (`job_id`) REFERENCES `job_listing`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `stages` ADD CONSTRAINT `stages_assign_to_users_table_id_fk` FOREIGN KEY (`assign_to`) REFERENCES `users_table`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sterling_background_checks` ADD CONSTRAINT `sterling_background_checks_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_subscription_id_webhook_subscriptions_id_fk` FOREIGN KEY (`subscription_id`) REFERENCES `webhook_subscriptions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_subscriptions` ADD CONSTRAINT `webhook_subscriptions_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_consents` ADD CONSTRAINT `whatsapp_consents_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `activity_log_org_created_idx` ON `activity_log` (`organization_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `stage_position_idx` ON `applications` (`current_stage_id`,`position_in_stage`);--> statement-breakpoint
CREATE INDEX `applications_job_idx` ON `applications` (`job_id`);--> statement-breakpoint
CREATE INDEX `candidate_idx` ON `applications` (`candidate`);--> statement-breakpoint
CREATE INDEX `job_automation_index` ON `automation_rule` (`job_id`);--> statement-breakpoint
CREATE INDEX `org_automation_index` ON `automation_rule` (`org_id`);--> statement-breakpoint
CREATE INDEX `candidate_portal_tokens_candidate_idx` ON `candidate_portal_tokens` (`candidate_id`);--> statement-breakpoint
CREATE INDEX `checkr_org_idx` ON `checkr_background_checks` (`organization`);--> statement-breakpoint
CREATE INDEX `docusign_org_idx` ON `docusign_envelopes` (`organization`);--> statement-breakpoint
CREATE INDEX `interview_prep_application_idx` ON `interview_prep` (`application_id`);--> statement-breakpoint
CREATE INDEX `interview_prep_org_idx` ON `interview_prep` (`organization`);--> statement-breakpoint
CREATE INDEX `interviews_org_idx` ON `interviews` (`organization`);--> statement-breakpoint
CREATE INDEX `interviews_hold_expiry_idx` ON `interviews` (`hold_status`,`hold_expires_at`);--> statement-breakpoint
CREATE INDEX `interviews_application_idx` ON `interviews` (`applications_id`);--> statement-breakpoint
CREATE INDEX `org_api_keys_org_created_idx` ON `org_api_keys` (`organization`,`created_at`);--> statement-breakpoint
CREATE INDEX `org_members_org_idx` ON `organization_member` (`organization_id`);--> statement-breakpoint
CREATE INDEX `report_history_org_created_idx` ON `report_history` (`organization`,`created_at`);--> statement-breakpoint
CREATE INDEX `screening_answers_application_idx` ON `screening_answers` (`application_id`);--> statement-breakpoint
CREATE INDEX `screening_questions_job_idx` ON `screening_questions` (`job_id`);--> statement-breakpoint
CREATE INDEX `sms_consents_org_idx` ON `sms_consents` (`organization`);--> statement-breakpoint
CREATE INDEX `job_stage_unique` ON `stages` (`job_id`,`stage_name`);--> statement-breakpoint
CREATE INDEX `stages_job_idx` ON `stages` (`job_id`);--> statement-breakpoint
CREATE INDEX `sterling_org_idx` ON `sterling_background_checks` (`organization`);--> statement-breakpoint
CREATE INDEX `users_username_idx` ON `users_table` (`username`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_org_created_idx` ON `webhook_deliveries` (`organization`,`created_at`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_subscription_created_idx` ON `webhook_deliveries` (`subscription_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_delivery_idx` ON `webhook_deliveries` (`delivery_id`);--> statement-breakpoint
CREATE INDEX `webhook_subscriptions_org_active_idx` ON `webhook_subscriptions` (`organization`,`active`);--> statement-breakpoint
CREATE INDEX `whatsapp_consents_org_idx` ON `whatsapp_consents` (`organization`);--> statement-breakpoint
CREATE INDEX `whatsapp_messages_org_idx` ON `whatsapp_messages` (`organization`);--> statement-breakpoint
CREATE INDEX `whatsapp_messages_application_idx` ON `whatsapp_messages` (`application_id`);