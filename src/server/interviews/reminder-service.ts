// Server/worker-only interview reminder service. Deliberately NOT "use server".
//
// Sends the 24h reminder for confirmed/direct-scheduled interviews
// starting in the next 24h. Claim-before-send: each due interview is
// claimed with a conditional update (reminder_sent_at null → now)
// before any mail goes out, so concurrent sweepers can never
// double-send; a failed candidate send clears the claim for retry.

import { db_get_org_members_by_ids } from "@/server/queries/drizzle/organization";
import {
    claim_reminder_db,
    clear_reminder_claim_db,
    get_due_interview_reminders_db,
} from "@/server/queries/drizzle/interview";
import { format_interview_time } from "@/server/holds/hold-service";
import {
    get_org_profile,
    render_org_template,
    send_org_email,
} from "@/server/email/org-mailer";

export type ReminderSweepResult = {
    sent: number;
    failed: number;
};

/** Join/location lines for reminder bodies ("" when neither applies). */
function detail_lines(row: { link: string | null; locations: string | null; type: string | null }): string {
    const lines: string[] = [];
    if (row.link) lines.push(`Join link: ${row.link}`);
    const location = row.locations?.trim();
    // Direct-scheduled rows store the type word ("VIDEO") as location;
    // only surface a location that adds information.
    if (location && location.toUpperCase() !== (row.type ?? "").toUpperCase()) {
        lines.push(`Location: ${location}`);
    }
    return lines.join("\n");
}

export async function send_interview_reminders(): Promise<ReminderSweepResult> {
    const due = await get_due_interview_reminders_db();
    let sent = 0;
    let failed = 0;

    for (const row of due) {
        // Claim first: only the sweeper that wins the conditional
        // update sends. Losers skip silently (already owned).
        let claimed = false;
        try {
            claimed = await claim_reminder_db(row.interview_id);
        } catch (error) {
            console.error(`[reminders] Claim failed for interview ${row.interview_id}:`, error);
            failed++;
            continue;
        }
        if (!claimed) continue;

        try {
            if (!row.candidate_email) {
                console.warn(
                    `[reminders] Interview ${row.interview_id} has no candidate email; releasing claim.`
                );
                await clear_reminder_claim_db(row.interview_id);
                failed++;
                continue;
            }

            const org = await get_org_profile(row.organization);
            const companyName = org?.name ?? "Applico";
            const when = format_interview_time(row.start_at, row.end_at);
            const candidateFirstName =
                row.candidate_name?.split(" ")[0] ?? "there";
            const details = detail_lines(row);

            const rendered = await render_org_template(
                row.organization,
                "interview_reminder",
                {
                    candidateName: candidateFirstName,
                    jobTitle: row.job_name ?? "the role",
                    interviewDate: when,
                    detailLines: details,
                    companyName,
                }
            );
            const candidateResult = await send_org_email({
                orgId: row.organization,
                to: row.candidate_email,
                toName: row.candidate_name ?? undefined,
                subject: rendered.subject,
                text: rendered.text,
                type: "interview_reminder",
                templateId: rendered.templateId,
                candidateId: row.candidate_id ?? undefined,
                threadCandidateId: row.candidate_id ?? undefined,
                applicationId: row.applications_id ?? undefined,
            });

            if (!candidateResult.success) {
                console.error(
                    `[reminders] Candidate reminder failed for interview ${row.interview_id}: ${candidateResult.error}`
                );
                await clear_reminder_claim_db(row.interview_id);
                failed++;
                continue;
            }

            // Interviewer reminders (best-effort — they never block the
            // candidate reminder or its claim). Interviewer copy names
            // the candidate, so it reads as their own reminder.
            const interviewer_ids = row.interviewer_ids ?? [];
            if (interviewer_ids.length > 0) {
                try {
                    const members = await db_get_org_members_by_ids(
                        row.organization,
                        interviewer_ids
                    );
                    for (const member of members) {
                        if (!member.email) continue;
                        try {
                            const interviewerRendered =
                                await render_org_template(
                                    row.organization,
                                    "interview_reminder_interviewer",
                                    {
                                        interviewerName:
                                            member.name?.split(" ")[0] ?? "there",
                                        candidateName: row.candidate_name ?? "the candidate",
                                        jobTitle: row.job_name ?? "the role",
                                        interviewDate: when,
                                        detailLines: details,
                                        companyName,
                                    }
                                );
                            const interviewerResult = await send_org_email({
                                orgId: row.organization,
                                to: member.email,
                                toName: member.name ?? undefined,
                                subject: interviewerRendered.subject,
                                text: interviewerRendered.text,
                                type: "interview_reminder",
                                templateId: interviewerRendered.templateId,
                                candidateId: row.candidate_id ?? undefined,
                                applicationId: row.applications_id ?? undefined,
                            });
                            if (!interviewerResult.success) {
                                console.error(
                                    `[reminders] Interviewer reminder failed for interview ${row.interview_id} (${member.email}): ${interviewerResult.error}`
                                );
                            }
                        } catch (error) {
                            console.error(
                                `[reminders] Interviewer reminder failed for interview ${row.interview_id} (${member.email}):`,
                                error
                            );
                        }
                    }
                } catch (error) {
                    console.error(
                        `[reminders] Failed to resolve interviewers for interview ${row.interview_id}:`,
                        error
                    );
                }
            }

            sent++;
        } catch (error) {
            console.error(
                `[reminders] Reminder failed for interview ${row.interview_id}:`,
                error
            );
            await clear_reminder_claim_db(row.interview_id).catch(() => undefined);
            failed++;
        }
    }

    return { sent, failed };
}
