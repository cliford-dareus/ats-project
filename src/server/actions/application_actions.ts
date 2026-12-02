'use server';

import {
    create_application, create_application_for_candidate_db, get_all_applications,
    get_application_by_id, get_application_stage, get_job_all_applications,
    delete_application_db,
    move_application_and_reorder_db,
    update_application,
    update_application_stage
} from "@/server/queries";
import { auth } from "@clerk/nextjs/server";
import { canDeleteApplication, canEditApplication, canMoveApplication, canViewApplication, requirePermission } from "@/server/permissions";
import { record_activity } from "@/server/activity/record-activity";
import { z } from "zod";
import { applicationFormSchema, filterApplicationsSchema, moveAndReorderApplicationSchema, screeningAnswerInputSchema, updateApplicationSchema, updateApplicationStageSchema } from "@/zod";
import { db } from "@/drizzle/db";
import { applications, candidates, stages } from "@/drizzle/schema";
import { send_application_confirmation_with_portal_link, send_portal_link_for_candidate } from "@/server/portal/portal-service";
import { and, eq } from "drizzle-orm";
import { fire_stage_changed_webhooks } from "@/lib/webhooks/enqueue";

/** Candidate + target-stage display names for a stage-move log entry. */
const get_stage_move_context = async (applicationId: number, stageId: number, orgId: string) => {
    const [application] = await db
        .select({ candidateName: candidates.name })
        .from(applications)
        .innerJoin(candidates, eq(candidates.id, applications.candidate))
        .where(and(eq(applications.id, applicationId), eq(applications.organization, orgId)))
        .limit(1);
    const [stage] = await db
        .select({ stageName: stages.stage_name })
        .from(stages)
        .where(eq(stages.id, stageId))
        .limit(1);
    if (!application || !stage) return null;
    return { candidateName: application.candidateName, stageName: stage.stageName };
};

const record_stage_move = async (applicationId: number, stageId: number, orgId: string) => {
    const ctx = await get_stage_move_context(applicationId, stageId, orgId);
    await record_activity({
        action: "application.stage_moved",
        entity_type: "application",
        entity_id: applicationId,
        summary: ctx
            ? `Moved ${ctx.candidateName}'s application to ${ctx.stageName}`
            : "Moved application to a new stage",
    });
};

// NOTE: intentionally NOT permission-gated — this is the public apply
// path (src/app/(public)/[domain]/_components/apply-form.tsx), called by
// unauthenticated applicants. The dashboard "Add Applicant" modal uses
// create_application_for_candidate_action instead (session-gated).
// Do not add a session permission check here without splitting the two flows.
export const create_application_action = async (
    unsafeData: z.infer<typeof applicationFormSchema>,
    // Optional screening answers from the apply form:
    // [{ questionId: number, answer: string }]. Shape-checked here with
    // screeningAnswerInputSchema; per-type rules + required questions are
    // enforced server-side in create_application (validateScreeningAnswers)
    // and failures come back as { success: false, message } for the form
    // to show inline. Existing callers passing one argument are unaffected.
    screeningAnswers?: Array<{ questionId: number; answer: string }>,
) => {
    const { success, data } = await applicationFormSchema.spa(unsafeData);

    if (!success) {
        throw new Error("There was an error");
    }

    let validatedAnswers: Array<{ questionId: number; answer: string }> | undefined;
    if (screeningAnswers !== undefined) {
        const parsedAnswers = await z.array(screeningAnswerInputSchema).spa(screeningAnswers);
        if (!parsedAnswers.success) {
            return { success: false as const, message: "Invalid screening answers" };
        }
        validatedAnswers = parsedAnswers.data;
    }

    const result = await create_application(data, validatedAnswers);

    // Confirmation email with the candidate portal link (path (b) — see
    // send_application_confirmation_with_portal_link for why the direct
    // send_org_email path is used instead of the Resend plugin trigger:
    // create_application does not dispatch `candidate_applied`, and the
    // plugin path the apply form fires cannot send today — its context
    // carries no candidate email. Best-effort: a mail failure must never
    // fail the application, so the result is logged, never thrown, and
    // never changes what the form receives.
    if (
        result.success &&
        result.candidate_id !== undefined &&
        result.job_name !== undefined &&
        result.application_id !== undefined
    ) {
        try {
            const sent = await send_application_confirmation_with_portal_link({
                candidateId: result.candidate_id,
                subdomain: data.subdomain,
                jobTitle: result.job_name,
                applicationId: result.application_id,
            });
            if (!sent.success) {
                console.warn("[application] Confirmation email not sent:", sent.error);
            }
        } catch (err) {
            console.warn("[application] Confirmation email failed:", (err as Error).message);
        }
    }

    return result;
};

// Dashboard-only quick-add: application for an existing candidate.
// Session-gated (application:create) — unlike create_application_action,
// which also serves the public apply form.
export const create_application_for_candidate_action = async (unsafeData: { jobId: number; candidateId: number }) => {
    const { userId, orgId } = await auth();
    const parsed = await z.object({
        jobId: z.number().int().positive(),
        candidateId: z.number().int().positive(),
    }).spa(unsafeData);

    if (!userId || !orgId || !parsed.success) {
        return { success: false as const, message: "Invalid application data" };
    }
    await requirePermission("application:create");

    const result = await create_application_for_candidate_db(parsed.data.jobId, parsed.data.candidateId, orgId);
    if (!result.success) return result;

    // Quick-add sends the candidate their portal link (template
    // portal_link) so a manually added candidate can track the
    // application like a public applicant. Best-effort: a mail
    // failure never fails the quick-add. (Bulk import sends no
    // email — imported candidates are not contacted automatically.)
    let email_sent = false;
    try {
        const sent = await send_portal_link_for_candidate(
            parsed.data.candidateId,
            orgId,
            result.application_id,
        );
        email_sent = sent.success;
        if (!sent.success) {
            console.warn("[application] Quick-add portal email not sent:", sent.error);
        }
    } catch (err) {
        console.warn("[application] Quick-add portal email failed:", (err as Error).message);
    }
    return { ...result, email_sent };
};

/**
 * Flip an application's do-not-contact flag. Application-scoped,
 * application:edit (the neighboring update action's permission).
 * Outreach paths (manual/automation mail, SMS, WhatsApp, rejection
 * email) honor it; transactional mail is exempt by design.
 */
export const set_can_contact_action = async (applicationId: number, canContact: boolean) => {
    const { userId, orgId } = await auth();
    const parsed = z.object({
        applicationId: z.number().int().positive(),
        canContact: z.boolean(),
    }).safeParse({ applicationId, canContact });
    const allowed = await canEditApplication();

    if (!userId || !orgId || !parsed.success || !allowed) {
        return { error: true, message: "There was an error updating contact preferences" };
    }

    const [application] = await db
        .select({ candidateName: candidates.name })
        .from(applications)
        .innerJoin(candidates, eq(candidates.id, applications.candidate))
        .where(and(eq(applications.id, parsed.data.applicationId), eq(applications.organization, orgId)))
        .limit(1);
    if (!application) {
        return { error: true, message: "Application not found" };
    }

    await db
        .update(applications)
        .set({ can_contact: parsed.data.canContact })
        .where(and(eq(applications.id, parsed.data.applicationId), eq(applications.organization, orgId)));

    await record_activity({
        action: "application.can_contact_changed",
        entity_type: "application",
        entity_id: parsed.data.applicationId,
        summary: parsed.data.canContact
            ? `Marked ${application.candidateName} contactable again`
            : `Marked ${application.candidateName} do-not-contact`,
    });

    return { success: true, can_contact: parsed.data.canContact };
};

export const update_application_action = async (unsafeData: z.infer<typeof updateApplicationSchema>) => {
    const { userId, orgId } = await auth();
    const { success, data } = await updateApplicationSchema.spa(unsafeData);
    const allowed = await canEditApplication();

    if (!success || !userId || !orgId || !allowed) {
        return { error: true, message: "There was an error updating your application" }
    }

    return await update_application(data, orgId);
};

export const update_application_stage_action = async (unsafeData: z.infer<typeof updateApplicationStageSchema>) => {
    const { userId, orgId } = await auth();
    const { success, data } = await updateApplicationStageSchema.spa(unsafeData);
    const allowed = await canMoveApplication();

    if (!userId || !orgId || !success || !allowed) {
        return { error: true, message: "There was an error updating application stage" }
    }

    const result = await update_application_stage(data, orgId);
    if (result && "success" in result && result.success) {
        await record_stage_move(data.applicationId, data.new_stage_id, orgId);
    }
    return result;
};

export const get_all_applications_action = async (unsafeData: z.infer<typeof filterApplicationsSchema>) => {
    const { userId, orgId } = await auth();
    const { success, data } = await filterApplicationsSchema.spa(unsafeData);
    const allowed = await canViewApplication();

    if (!userId || !orgId || !success || !allowed) {
        return { error: true, message: "There was an error retrieving applications" }
    }

    // Never trust a client-supplied organization filter — always the session org.
    return await get_all_applications({ ...data, organization: orgId });
};

export const get_application_by_id_action = async (applicationId: number) => {
    const { userId, orgId } = await auth();
    const allowed = await canViewApplication();

    if (!userId || !orgId || !allowed) {
        return { error: true, message: "There was an error retrieving application" }
    }

    return await get_application_by_id(applicationId, orgId);
};

export const get_job_all_applications_action = async (jobId: number) => {
    const { userId, orgId } = await auth();
    const allowed = await canViewApplication();

    if (!userId || !orgId || !allowed) {
        return { error: true, message: "There was an error retrieving job applications" }
    }

    // Org-scoped (B20): the session org is passed down — a job id alone
    // must never return another org's applications.
    return await get_job_all_applications(jobId, orgId);
};

export const get_application_stage_counts_action = async () => {
    const { userId, orgId } = await auth();
    const allowed = await canViewApplication();

    if (!userId || !orgId || !allowed) {
        return { error: true, message: "There was an error retrieving application stage counts" }
    }

    return await get_application_stage(orgId);
};

export const moveApplicationAndReorder = async (unsafeData: z.infer<typeof moveAndReorderApplicationSchema>) => {
    const { userId, orgId } = await auth();
    if (!userId || !orgId) {
        return { success: false, error: "Unauthorized" };
    }

    const allowed = await canMoveApplication();
    if (!allowed) {
        return { success: false, error: "Missing permission: application:move" };
    }

    // S-3: the session org is asserted against the application inside the
    // transaction — a cross-org application id is rejected there.
    const result = await move_application_and_reorder_db(unsafeData, orgId);
    // A kanban drag within the same stage is a reorder, not a stage move —
    // only record when the stage actually changed.
    if (result.success && unsafeData.sourceStageId && unsafeData.sourceStageId !== unsafeData.newStageId) {
        await record_stage_move(unsafeData.applicationId, unsafeData.newStageId, orgId);
        // ── Outbound webhooks (feat/plugin-webhooks) ─────────────────────
        // stage_changed never reaches the BullMQ worker (the kanban only
        // evaluates automation rules client-side), so the delivery jobs
        // are enqueued here, from the server action that performed the
        // move. Fire-and-forget: the helper never throws, so a webhook
        // failure can never break the move.
        void fire_stage_changed_webhooks(
            orgId,
            unsafeData.applicationId,
            unsafeData.sourceStageId,
            unsafeData.newStageId,
        );
    }
    return result;
};

// Move one application to Trash (soft-delete, B21). Permission-gated
// (application:delete) and org-scoped in the query. Only the application
// row gets deleted_at — the candidate row, the candidate's attachments
// and candidate-details record are untouched, and the application's
// interviews/scorecards/notes stay in place until a permanent delete
// from Trash, so Restore brings everything back.
export const delete_application_action = async (applicationId: number) => {
    const { userId, orgId } = await auth();
    const parsed = await z.number().int().positive().spa(applicationId);
    const allowed = await canDeleteApplication();

    if (!userId || !orgId || !allowed || !parsed.success) {
        return { error: true, message: "There was an error deleting the application" }
    }

    const result = await delete_application_db(parsed.data, orgId);
    if (result.success) {
        await record_activity({
            action: "application.deleted",
            entity_type: "application",
            entity_id: parsed.data,
            summary: "Application moved to Trash",
        });
        return { success: true as const, message: "Application moved to Trash" };
    }
    return result;
};
