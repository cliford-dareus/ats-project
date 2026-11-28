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
ALTER TABLE `interviews` MODIFY COLUMN `scheduling_provider` enum('google','calendly','zoom') NOT NULL DEFAULT 'google';--> statement-breakpoint
ALTER TABLE `interviews` ADD `zoom_meeting_id` varchar(64);--> statement-breakpoint
ALTER TABLE `docusign_envelopes` ADD CONSTRAINT `docusign_envelopes_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sms_consents` ADD CONSTRAINT `sms_consents_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_subscription_id_webhook_subscriptions_id_fk` FOREIGN KEY (`subscription_id`) REFERENCES `webhook_subscriptions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_deliveries` ADD CONSTRAINT `webhook_deliveries_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `webhook_subscriptions` ADD CONSTRAINT `webhook_subscriptions_organization_organization_clerk_id_fk` FOREIGN KEY (`organization`) REFERENCES `organization`(`clerk_id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_consents` ADD CONSTRAINT `whatsapp_consents_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `whatsapp_messages` ADD CONSTRAINT `whatsapp_messages_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `docusign_org_idx` ON `docusign_envelopes` (`organization`);--> statement-breakpoint
CREATE INDEX `sms_consents_org_idx` ON `sms_consents` (`organization`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_org_created_idx` ON `webhook_deliveries` (`organization`,`created_at`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_subscription_created_idx` ON `webhook_deliveries` (`subscription_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `webhook_deliveries_delivery_idx` ON `webhook_deliveries` (`delivery_id`);--> statement-breakpoint
CREATE INDEX `webhook_subscriptions_org_active_idx` ON `webhook_subscriptions` (`organization`,`active`);--> statement-breakpoint
CREATE INDEX `whatsapp_consents_org_idx` ON `whatsapp_consents` (`organization`);--> statement-breakpoint
CREATE INDEX `whatsapp_messages_org_idx` ON `whatsapp_messages` (`organization`);--> statement-breakpoint
CREATE INDEX `whatsapp_messages_application_idx` ON `whatsapp_messages` (`application_id`);