import { randomBytes } from "crypto";
import { z } from "zod";
import { and, asc, eq, gt, inArray, isNull, lte, lt, ne } from "drizzle-orm";
import { newInterviewSchema } from "@/zod";
import { db } from "@/drizzle/db";
import { applications, candidates, interviews, job_listings, organization } from "@/drizzle/schema";
import { CACHE_TAGS, revalidateDbCache } from "@/lib/cache";

export const create_interview_db = async (data: z.infer<typeof newInterviewSchema>,orgId: string) => {
    // Refuse to schedule on a trashed (or cross-org) application — the
    // schedule modal only ever offers live applications, but the id here
    // comes from the client.
    const [application] = await db
        .select({ id: applications.id })
        .from(applications)
        .where(and(eq(applications.id, data.applicationId), eq(applications.organization, orgId), isNull(applications.deleted_at)))
        .limit(1);
    if (!application) {
        throw new Error("Application not found");
    }

    const existingInterview = await db
        .select()
        .from(interviews)
        .where(eq(interviews.applications_id, data.applicationId));
    if (existingInterview.length > 0) {
        throw new Error("Application already has an interview");
    }

    // Return the new interview id so callers (activity log) can reference it.
    const [inserted] = await db.insert(interviews).values({
        applications_id: data.applicationId,
        locations: data.location,
        start_at: data.start_at,
        end_at: data.end_at,
        type: data.type,
        link: data.link,
        status: data.status,
        organization: orgId,
        hold_status: "NONE",
        interviewer_ids: data.interviewer_ids ?? [],
        calendar_event_id: data.calendar_event_id,
        calendar_owner_id: data.calendar_owner_id,
        scheduling_provider: data.scheduling_provider ?? "google",
        calendly_event_type_uri: data.calendly_event_type_uri,
        calendly_event_type_name: data.calendly_event_type_name,
        calendly_event_uri: data.calendly_event_uri,
        calendly_invitee_uri: data.calendly_invitee_uri,
        zoom_meeting_id: data.zoom_meeting_id,
    }).$returningId();

    revalidateDbCache({
        tag: CACHE_TAGS.applications,
        id: String(data.applicationId),
        orgId: orgId,
    });

    revalidateDbCache({
        tag: CACHE_TAGS.applications,
        id: String(data.job_id),
        orgId: orgId,
    });

    return inserted?.id ?? null;
};

export type CreateHoldInput = {
    applicationId: number;
    job_id: number;
    start_at: Date;
    end_at: Date;
    type: "VIDEO" | "PHONE" | "ONSITE";
    location: string;
    calendar_event_id?: string;
    calendar_owner_id: string;
    interviewer_ids?: string[];
    link?: string;
    hold_hours?: number; // default 48
};

export const create_interview_hold_db = async (data: CreateHoldInput, orgId: string) => {
    // Same guard as create_interview_db: no hold on a trashed application.
    const [application] = await db
        .select({ id: applications.id })
        .from(applications)
        .where(and(eq(applications.id, data.applicationId), eq(applications.organization, orgId), isNull(applications.deleted_at)))
        .limit(1);
    if (!application) {
        throw new Error("Application not found");
    }

    const existing = await db
        .select({ id: interviews.id })
        .from(interviews)
        .where(eq(interviews.applications_id, data.applicationId))
        .limit(1);

    if (existing.length > 0) {
        throw new Error("Application already has an interview");
    }

    const hold_token = randomBytes(24).toString("hex");
    const hours = data.hold_hours ?? 48;
    const hold_expires_at = new Date(Date.now() + hours * 60 * 60 * 1000);

    const result = await db.insert(interviews).values({
        applications_id: data.applicationId,
        locations: data.location,
        start_at: data.start_at,
        end_at: data.end_at,
        type: data.type,
        link: data.link,
        status: "HOLD_PENDING",
        organization: orgId,
        hold_token,
        hold_status: "TENTATIVE",
        hold_expires_at,
        calendar_event_id: data.calendar_event_id,
        calendar_owner_id: data.calendar_owner_id,
        interviewer_ids: data.interviewer_ids ?? [],
    });

    revalidateDbCache({
        tag: CACHE_TAGS.applications,
        id: String(data.applicationId),
        orgId,
    });

    return {
        hold_token,
        hold_expires_at,
        // mysql insert id when available
        insertId: (result as { insertId?: number })?.insertId,
    };
};

export const get_interview_by_hold_token = async (token: string) => {
    const rows = await db
        .select({
            interview_id: interviews.id,
            applications_id: interviews.applications_id,
            start_at: interviews.start_at,
            end_at: interviews.end_at,
            type: interviews.type,
            locations: interviews.locations,
            link: interviews.link,
            status: interviews.status,
            hold_status: interviews.hold_status,
            hold_expires_at: interviews.hold_expires_at,
            calendar_event_id: interviews.calendar_event_id,
            calendar_owner_id: interviews.calendar_owner_id,
            organization: interviews.organization,
            organization_name: organization.name,
            candidate_id: candidates.id,
            candidate_name: candidates.name,
            candidate_email: candidates.email,
            job_name: job_listings.name,
        })
        .from(interviews)
        .leftJoin(
            applications,
            eq(applications.id, interviews.applications_id)
        )
        .leftJoin(candidates, eq(candidates.id, applications.candidate))
        .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
        .leftJoin(organization, eq(organization.clerk_id, interviews.organization))
        .where(and(eq(interviews.hold_token, token), isNull(applications.deleted_at)))
        .limit(1);

    return rows[0] ?? null;
};

export const get_interview_by_application_db = async (applicationId: number) => {
    const rows = await db
        .select({ id: interviews.id })
        .from(interviews)
        .where(eq(interviews.applications_id, applicationId))
        .limit(1);

    return rows[0] ?? null;
};

/**
 * Full interview detail for one interview, org-scoped — the shape the
 * reschedule/cancel actions and the direct-schedule invite email need:
 * the row plus candidate name/email, job name and org, via the same joins
 * as get_interview_by_hold_token.
 */
const interview_detail_select = {
    interview_id: interviews.id,
    applications_id: interviews.applications_id,
    start_at: interviews.start_at,
    end_at: interviews.end_at,
    type: interviews.type,
    locations: interviews.locations,
    link: interviews.link,
    status: interviews.status,
    hold_status: interviews.hold_status,
    hold_expires_at: interviews.hold_expires_at,
    calendar_event_id: interviews.calendar_event_id,
    calendar_owner_id: interviews.calendar_owner_id,
    scheduling_provider: interviews.scheduling_provider,
    calendly_event_type_uri: interviews.calendly_event_type_uri,
    calendly_event_type_name: interviews.calendly_event_type_name,
    calendly_event_uri: interviews.calendly_event_uri,
    calendly_invitee_uri: interviews.calendly_invitee_uri,
    zoom_meeting_id: interviews.zoom_meeting_id,
    interviewer_ids: interviews.interviewer_ids,
    reminder_sent_at: interviews.reminder_sent_at,
    invite_email_sent_at: interviews.invite_email_sent_at,
    hold_token: interviews.hold_token,
    cancel_reason: interviews.cancel_reason,
    organization: interviews.organization,
    candidate_id: candidates.id,
    candidate_name: candidates.name,
    candidate_email: candidates.email,
    job_name: job_listings.name,
};

export type InterviewDetailRow = NonNullable<
    Awaited<ReturnType<typeof get_interview_by_id_db>>
>;

export const get_interview_by_id_db = async (
    interviewId: number,
    orgId: string
) => {
    const rows = await db
        .select(interview_detail_select)
        .from(interviews)
        .leftJoin(
            applications,
            eq(applications.id, interviews.applications_id)
        )
        .leftJoin(candidates, eq(candidates.id, applications.candidate))
        .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
        .where(
            and(
                eq(interviews.id, interviewId),
                eq(interviews.organization, orgId),
                isNull(applications.deleted_at)
            )
        )
        .limit(1);

    return rows[0] ?? null;
};

/** Same detail shape, looked up by application (direct-schedule invite email). */
export const get_interview_details_for_application_db = async (
    applicationId: number,
    orgId: string
) => {
    const rows = await db
        .select(interview_detail_select)
        .from(interviews)
        .leftJoin(
            applications,
            eq(applications.id, interviews.applications_id)
        )
        .leftJoin(candidates, eq(candidates.id, applications.candidate))
        .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
        .where(
            and(
                eq(interviews.applications_id, applicationId),
                eq(interviews.organization, orgId),
                isNull(applications.deleted_at)
            )
        )
        .limit(1);

    return rows[0] ?? null;
};

export type RescheduleInterviewInput = {
    start_at: Date;
    end_at: Date;
    type?: "VIDEO" | "PHONE" | "ONSITE";
    location?: string;
    calendar_event_id?: string | null;
    link?: string | null;
    calendly_event_uri?: string | null;
    calendly_invitee_uri?: string | null;
    calendly_event_type_uri?: string | null;
    calendly_event_type_name?: string | null;
    zoom_meeting_id?: string | null;
    hold_expires_at?: Date | null;
};

/**
 * Move a live interview to a new slot. Also clears reminder_sent_at so the
 * reminder sweep re-sends for the new time instead of skipping it.
 */
export const update_interview_schedule_db = async (
    interviewId: number,
    orgId: string,
    updates: RescheduleInterviewInput
) => {
    await db
        .update(interviews)
        .set({
            start_at: updates.start_at,
            end_at: updates.end_at,
            ...(updates.type ? { type: updates.type } : {}),
            ...(updates.location !== undefined
                ? { locations: updates.location }
                : {}),
            ...(updates.calendar_event_id !== undefined
                ? { calendar_event_id: updates.calendar_event_id }
                : {}),
            ...(updates.link !== undefined ? { link: updates.link } : {}),
            ...(updates.calendly_event_uri !== undefined
                ? { calendly_event_uri: updates.calendly_event_uri }
                : {}),
            ...(updates.calendly_invitee_uri !== undefined
                ? { calendly_invitee_uri: updates.calendly_invitee_uri }
                : {}),
            ...(updates.calendly_event_type_uri !== undefined
                ? { calendly_event_type_uri: updates.calendly_event_type_uri }
                : {}),
            ...(updates.calendly_event_type_name !== undefined
                ? { calendly_event_type_name: updates.calendly_event_type_name }
                : {}),
            ...(updates.zoom_meeting_id !== undefined
                ? { zoom_meeting_id: updates.zoom_meeting_id }
                : {}),
            ...(updates.hold_expires_at !== undefined
                ? { hold_expires_at: updates.hold_expires_at }
                : {}),
            reminder_sent_at: null,
        })
        .where(
            and(
                eq(interviews.id, interviewId),
                eq(interviews.organization, orgId)
            )
        );

    revalidateDbCache({ tag: CACHE_TAGS.applications, orgId });
};

/** Cancel a live interview. The caller decides the resulting hold_status. */
export const cancel_interview_db = async (
    interviewId: number,
    orgId: string,
    opts: {
        hold_status: "RELEASED" | "NONE";
        reason?: string;
    }
) => {
    await db
        .update(interviews)
        .set({
            status: "CANCELLED",
            hold_status: opts.hold_status,
            cancel_reason: opts.reason ?? null,
        })
        .where(
            and(
                eq(interviews.id, interviewId),
                eq(interviews.organization, orgId)
            )
        );

    revalidateDbCache({ tag: CACHE_TAGS.applications, orgId });
};

/**
 * Interviews due a 24h reminder: confirmed/direct-scheduled, starting in
 * the next 24h, never reminded. Worker-safe: plain select, no cache calls.
 */
export const get_due_interview_reminders_db = async () => {
    const now = new Date();
    const horizon = new Date(now.getTime() + 24 * 60 * 60 * 1000);
    return db
        .select({
            interview_id: interviews.id,
            applications_id: interviews.applications_id,
            start_at: interviews.start_at,
            end_at: interviews.end_at,
            organization: interviews.organization,
            interviewer_ids: interviews.interviewer_ids,
            link: interviews.link,
            locations: interviews.locations,
            type: interviews.type,
            candidate_id: candidates.id,
            candidate_name: candidates.name,
            candidate_email: candidates.email,
            job_name: job_listings.name,
        })
        .from(interviews)
        .leftJoin(
            applications,
            eq(applications.id, interviews.applications_id)
        )
        .leftJoin(candidates, eq(candidates.id, applications.candidate))
        .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
        .where(
            and(
                eq(interviews.status, "SCHEDULE"),
                inArray(interviews.hold_status, ["CONFIRMED", "NONE"]),
                gt(interviews.start_at, now),
                lte(interviews.start_at, horizon),
                isNull(interviews.reminder_sent_at),
                isNull(applications.deleted_at)
            )
        )
        .orderBy(asc(interviews.start_at), asc(interviews.id))
        .limit(100);
};

/**
 * Claim one interview's reminder before sending: the conditional
 * update stamps reminder_sent_at only while it is still null, so
 * exactly one sweeper owns the send. Returns true for the owner.
 * Worker-safe.
 */
export const claim_reminder_db = async (interviewId: number): Promise<boolean> => {
    const [result] = await db
        .update(interviews)
        .set({ reminder_sent_at: new Date() })
        .where(and(eq(interviews.id, interviewId), isNull(interviews.reminder_sent_at)));
    return result.affectedRows === 1;
};

/**
 * Release a reminder claim after a failed send so the next sweep
 * retries. Only the claim owner reaches this path (other sweepers
 * cannot claim a stamped row), so clearing by id is safe.
 */
export const clear_reminder_claim_db = async (interviewId: number): Promise<void> => {
    await db
        .update(interviews)
        .set({ reminder_sent_at: null })
        .where(eq(interviews.id, interviewId));
};

/** Stamp invite_email_sent_at after a successful booking-details email. */
export const mark_invite_email_sent_db = async (interviewId: number, orgId: string) => {
    await db
        .update(interviews)
        .set({ invite_email_sent_at: new Date() })
        .where(and(eq(interviews.id, interviewId), eq(interviews.organization, orgId)));
};

/**
 * Confirm a tentative hold. Guarded on hold_status='TENTATIVE': only
 * the call that actually transitions the row returns true, so a
 * double-confirm (double click, retry) can never re-notify.
 */
export const mark_hold_confirmed_db = async (
    interviewId: number,
    orgId: string,
    updates?: { calendar_event_id?: string; link?: string }
): Promise<boolean> => {
    const [result] = await db
        .update(interviews)
        .set({
            hold_status: "CONFIRMED",
            status: "SCHEDULE",
            ...(updates?.calendar_event_id
                ? { calendar_event_id: updates.calendar_event_id }
                : {}),
            ...(updates?.link ? { link: updates.link } : {}),
        })
        .where(
            and(
                eq(interviews.id, interviewId),
                eq(interviews.organization, orgId),
                eq(interviews.hold_status, "TENTATIVE")
            )
        );

    if (result.affectedRows === 1) {
        revalidateDbCache({ tag: CACHE_TAGS.applications, orgId });
        return true;
    }
    return false;
};

export const mark_hold_released_db = async (
    interviewId: number,
    orgId: string,
    hold_status: "DECLINED" | "EXPIRED" | "RELEASED"
) => {
    // Only the hold outcome changes. The interview status stays HOLD_PENDING:
    // a declined/expired/released hold was never confirmed, so it must not
    // read as SCHEDULE — SCHEDULE-filtered queries (upcoming interviews,
    // alerts) would otherwise surface a dead hold as a live interview.
    // This matches mark_hold_expired_db, which likewise leaves status alone;
    // the outcome lives in hold_status, which the UI keys off.
    await db
        .update(interviews)
        .set({ hold_status })
        .where(
            and(
                eq(interviews.id, interviewId),
                eq(interviews.organization, orgId)
            )
        );

    revalidateDbCache({ tag: CACHE_TAGS.applications, orgId });
};

/** Tentative holds past their expiry. Worker-safe: plain select, no cache calls.
 * Calendly interviews are excluded explicitly: they never have a tentative
 * hold (no Google event exists to release), even though the TENTATIVE
 * filter below would already skip them — belt and braces, so a future
 * hold_status change can't sweep a Calendly row into the Google release path. */
export const get_stale_holds_db = async () => {
    const now = new Date();
    return db
        .select({
            id: interviews.id,
            applications_id: interviews.applications_id,
            organization: interviews.organization,
            calendar_event_id: interviews.calendar_event_id,
            calendar_owner_id: interviews.calendar_owner_id,
            start_at: interviews.start_at,
            end_at: interviews.end_at,
            candidate_name: candidates.name,
            candidate_email: candidates.email,
            job_name: job_listings.name,
        })
        .from(interviews)
        .leftJoin(
            applications,
            eq(applications.id, interviews.applications_id)
        )
        .leftJoin(candidates, eq(candidates.id, applications.candidate))
        .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
        .where(
            and(
                eq(interviews.hold_status, "TENTATIVE"),
                ne(interviews.scheduling_provider, "calendly"),
                lt(interviews.hold_expires_at, now),
                isNull(applications.deleted_at)
            )
        )
        .limit(100);
};

/**
 * Find a live Calendly interview by its Calendly scheduled-event URI —
 * the webhook route's lookup. The org comes from the ROW, never from the
 * request: the route trusts no client-supplied orgId.
 */
export const get_interview_by_calendly_event_uri = async (
    eventUri: string
) => {
    const rows = await db
        .select({
            interview_id: interviews.id,
            applications_id: interviews.applications_id,
            organization: interviews.organization,
            status: interviews.status,
            hold_status: interviews.hold_status,
            calendly_event_uri: interviews.calendly_event_uri,
            start_at: interviews.start_at,
            end_at: interviews.end_at,
            candidate_id: candidates.id,
            candidate_name: candidates.name,
            candidate_email: candidates.email,
            job_name: job_listings.name,
            // The interview's creator for notifications: interviews have
            // no created_by column, so the job's creator (the recruiter
            // who owns the pipeline) is the accountable owner.
            creator_id: job_listings.created_by,
        })
        .from(interviews)
        .leftJoin(
            applications,
            eq(applications.id, interviews.applications_id)
        )
        .leftJoin(candidates, eq(candidates.id, applications.candidate))
        .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
        .where(
            and(
                eq(interviews.calendly_event_uri, eventUri),
                eq(interviews.scheduling_provider, "calendly"),
                isNull(applications.deleted_at)
            )
        )
        .limit(1);
    return rows[0] ?? null;
};

/**
 * Mark one hold expired. Worker-safe: no Next cache revalidation
 * (revalidateTag is unavailable outside the Next runtime — see
 * db_save_resume_score, which skips revalidation for the same reason).
 *
 * Guarded: only a row still TENTATIVE is transitioned, and the return
 * value says whether this call did the transition — so the worker sweep
 * and the cron route can notify exactly once per hold and never
 * double-notify the same expiry.
 */
export const mark_hold_expired_db = async (
    interviewId: number
): Promise<boolean> => {
    const [result] = await db
        .update(interviews)
        .set({ hold_status: "EXPIRED" })
        .where(
            and(
                eq(interviews.id, interviewId),
                eq(interviews.hold_status, "TENTATIVE")
            )
        );
    return result.affectedRows === 1;
};

/**
 * Mark expired tentative holds (call from cron / worker). Returns only the
 * rows this call actually transitioned, so callers can notify per hold
 * without double-notifying.
 */
export const expire_stale_holds_db = async () => {
    const stale = await get_stale_holds_db();

    const transitioned = [];
    for (const row of stale) {
        if (await mark_hold_expired_db(row.id)) {
            transitioned.push(row);
        }
    }

    return transitioned;
};
