// Server-only rejection email helper. Deliberately NOT "use server".
//
// Every reject path (application header, candidate page, review page,
// bulk reject) funnels through update_candidate_action /
// bulk_update_candidate_status_action, which call this after the
// status change lands. Best-effort by contract: it never throws and
// never fails the rejection — the caller reports email_sent /
// skipped / failed alongside the reject result. A do-not-contact
// application (can_contact=false) is skipped, not emailed.

import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { applications, candidates, job_listings } from "@/drizzle/schema";
import { render_org_template, send_org_email } from "@/server/email/org-mailer";

export type RejectionEmailResult = {
    sent: boolean;
    skipped?: boolean;
    error?: string;
};

export async function send_rejection_email(input: {
    orgId: string;
    applicationId: number;
    sentBy?: string;
}): Promise<RejectionEmailResult> {
    try {
        const [row] = await db
            .select({
                candidateId: candidates.id,
                candidateName: candidates.name,
                candidateEmail: candidates.email,
                jobTitle: job_listings.name,
                canContact: applications.can_contact,
            })
            .from(applications)
            .innerJoin(candidates, eq(candidates.id, applications.candidate))
            .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
            .where(
                and(
                    eq(applications.id, input.applicationId),
                    eq(applications.organization, input.orgId),
                    isNull(applications.deleted_at),
                ),
            )
            .limit(1);
        if (!row) return { sent: false, error: "Application not found" };
        if (row.canContact !== true) {
            return { sent: false, skipped: true, error: "Candidate is marked do-not-contact" };
        }
        if (!row.candidateEmail) {
            return { sent: false, error: "Candidate has no email address" };
        }

        const { get_org_profile } = await import("@/server/email/org-mailer");
        const org = await get_org_profile(input.orgId);
        const rendered = await render_org_template(input.orgId, "application_rejected", {
            candidateName: row.candidateName?.split(" ")[0] ?? "there",
            jobTitle: row.jobTitle ?? "the role",
            companyName: org?.name ?? "Talent Team",
        });

        const result = await send_org_email({
            orgId: input.orgId,
            to: row.candidateEmail,
            toName: row.candidateName,
            subject: rendered.subject,
            text: rendered.text,
            type: "rejection",
            templateId: rendered.templateId,
            candidateId: row.candidateId,
            threadCandidateId: row.candidateId,
            applicationId: input.applicationId,
            sentBy: input.sentBy,
        });
        return result.success
            ? { sent: true }
            : { sent: false, error: result.error ?? "Rejection email failed to send" };
    } catch (error) {
        console.error("[rejection] Failed to send rejection email:", error);
        return { sent: false, error: error instanceof Error ? error.message : String(error) };
    }
}

/**
 * Rejection emails for every live application of a candidate (the
 * candidate-level REJECTED status rejects all of them). Returns
 * aggregate counts for bulk reporting.
 */
export async function send_rejection_emails_for_candidate(input: {
    orgId: string;
    candidateId: number;
    sentBy?: string;
}): Promise<{ emailed: number; email_failed: number; email_skipped: number }> {
    const rows = await db
        .select({ id: applications.id })
        .from(applications)
        .where(
            and(
                eq(applications.candidate, input.candidateId),
                eq(applications.organization, input.orgId),
                isNull(applications.deleted_at),
            ),
        );
    let emailed = 0;
    let email_failed = 0;
    let email_skipped = 0;
    for (const row of rows) {
        const result = await send_rejection_email({
            orgId: input.orgId,
            applicationId: row.id,
            sentBy: input.sentBy,
        });
        if (result.sent) emailed++;
        else if (result.skipped) email_skipped++;
        else email_failed++;
    }
    return { emailed, email_failed, email_skipped };
}
