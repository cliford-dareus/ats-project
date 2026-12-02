CREATE TABLE `sms_messages` (
	`id` int AUTO_INCREMENT NOT NULL,
	`application_id` int NOT NULL,
	`candidate_id` int NOT NULL,
	`organization` varchar(255) NOT NULL,
	`to_phone` varchar(32) NOT NULL,
	`from_phone` varchar(32),
	`body` text NOT NULL,
	`twilio_sid` varchar(64),
	`status` varchar(32),
	`error_message` text,
	`sent_by` varchar(255),
	`created_at` timestamp NOT NULL DEFAULT (now()),
	`updated_at` timestamp NOT NULL DEFAULT (now()) ON UPDATE CURRENT_TIMESTAMP,
	CONSTRAINT `sms_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `applications` MODIFY COLUMN `can_contact` boolean DEFAULT true;--> statement-breakpoint
ALTER TABLE `interviews` ADD `invite_email_sent_at` timestamp;--> statement-breakpoint
ALTER TABLE `sms_consents` ADD `phone_e164` varchar(32);--> statement-breakpoint
ALTER TABLE `sms_messages` ADD CONSTRAINT `sms_messages_application_id_applications_id_fk` FOREIGN KEY (`application_id`) REFERENCES `applications`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sms_messages` ADD CONSTRAINT `sms_messages_candidate_id_candidate_id_fk` FOREIGN KEY (`candidate_id`) REFERENCES `candidate`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `sms_messages_org_idx` ON `sms_messages` (`organization`);--> statement-breakpoint
CREATE INDEX `sms_messages_application_idx` ON `sms_messages` (`application_id`);--> statement-breakpoint
CREATE INDEX `sms_messages_candidate_idx` ON `sms_messages` (`candidate_id`);--> statement-breakpoint
-- can_contact backfill: the column defaulted to false and nothing ever
-- set it meaningfully, so every existing row reads as do-not-contact.
-- Reset to true; recruiters mark do-not-contact explicitly from now on.
UPDATE `applications` SET `can_contact` = true;
