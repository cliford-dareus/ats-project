"use server";

// ─────────────────────────────────────────────────────────────────────────────
// Public trigger dispatch as a server action.
//
// The public career pages (bridge.apliko.com, hisgra.apliko.com, …) used to
// POST to /api/trigger/public directly from the browser, which forced the
// shared trigger secret into a NEXT_PUBLIC_ env var — i.e. shipped to every
// visitor in the client bundle. This action replaces that call: the browser
// only sends the event + context, and all verification + queueing happens
// server-side. No secret is involved at all.
//
// Mirrors the checks in src/app/api/trigger/public/route.ts:
//   1. zod-validate event + context (only candidate_applied / resume_uploaded)
//   2. resolve the org from the subdomain — never trust a client orgId
//   3. verify the job belongs to that org
//   4. verify the candidate (when supplied) belongs to that org
//   5. enqueue via enqueueTrigger with the DB-resolved org id
//
// Never throws — the apply form fires this fire-and-forget, and a failed
// integration must never block the applicant.
// ─────────────────────────────────────────────────────────────────────────────

import { z } from "zod";
import { db } from "@/drizzle/db";
import { eq, and, isNull } from "drizzle-orm";
import { applications, candidates, job_listings, organization } from "@/drizzle/schema";
import { enqueueTrigger } from "@/lib/enqueue-trigger";
import { get_client_ip, rate_limit } from "@/lib/rate-limit";
import { ATSContext } from "@/types";

// ── Validation (mirrors /api/trigger/public) ─────────────────────────────────
const PublicEventSchema = z.discriminatedUnion("type", [
    z.object({
        type: z.literal("candidate_applied"),
        candidateId: z.string().min(1),
        jobId: z.string().min(1),
        // applications.id — distinct from candidateId (candidates.id).
        applicationId: z.number().min(1).optional(),
    }),
    z.object({
        type: z.literal("resume_uploaded"),
        candidateId: z.string().min(1),
        fileUrl: z.string().url(),
        applicationId: z.number().min(1).optional(),
    }),
]);

const PublicContextSchema = z.object({
    subdomain: z.string().min(1).max(63).regex(/^[a-z0-9-]+$/),
    jobId: z.number().min(1),
    candidate: z.object({
        id: z.number().min(1),
        name: z.string().min(1).optional(),
        email: z.string().email().optional(),
        cv_path: z.string().min(1).optional(),
    }).optional(),
    job: z.object({
        id: z.number().min(1),
        job_name: z.string().min(1).optional(),
        job_description: z.string().min(1).optional(),
        department: z.string().default(""),
    }).optional(),
    // Settings allowlist: only applicationId may cross this boundary.
    settings: z.object({ applicationId: z.number().int().positive().optional() }).strip().default({}),
});

const RequestSchema = z.object({
    event: PublicEventSchema,
    context: PublicContextSchema,
});

type FirePublicTriggerResult =
    | { ok: true; jobId: string }
    | { ok: false; error: string };

// B11: the /api/trigger/public route has a 30/min per-IP limit; this
// action (the path the apply form actually uses) had none. Same budget
// and key as the route (`trigger-public:<ip>`) so both entry points
// share one limit. NOTE: the route calls rate_limit() without awaiting
// it, so its limit is currently a no-op — fixing the route is a
// follow-up (route.ts is outside this batch); this action awaits it.
const RATE_LIMIT_WINDOW_MS = 60_000;
const RATE_LIMIT_MAX = 30;

export async function fire_public_trigger_action(
    unsafeInput: unknown
): Promise<FirePublicTriggerResult> {
    try {
        const ip = await get_client_ip();
        const allowed = await rate_limit(`trigger-public:${ip}`, RATE_LIMIT_MAX, RATE_LIMIT_WINDOW_MS);
        if (!allowed) {
            console.warn("[trigger-action] Rate limited", ip);
            return { ok: false, error: "Too many requests — please try again shortly" };
        }

        const parsed = RequestSchema.safeParse(unsafeInput);
        if (!parsed.success) {
            console.warn("[trigger-action] Validation failed", parsed.error.flatten());
            return { ok: false, error: "Validation failed" };
        }

        const { event, context } = parsed.data;

        // ── 1. Resolve org from subdomain (never from client) ────────────────
        const [org] = await db
            .select({ orgId: organization.clerk_id, orgName: organization.name })
            .from(organization)
            .where(eq(organization.subdomain, context.subdomain))
            .limit(1);

        if (!org) {
            console.warn("[trigger-action] Organization not found", context.subdomain);
            return { ok: false, error: "Organization not found" };
        }

        // ── 2. Verify job belongs to this org ────────────────────────────────
        const [job] = await db
            .select({
                job_id: job_listings.id,
                job_name: job_listings.name,
                job_description: job_listings.description,
                job_subdomain: job_listings.subdomain,
            })
            .from(job_listings)
            .where(and(eq(job_listings.id, context.jobId), eq(job_listings.organization, org.orgId), isNull(job_listings.deleted_at)))
            .limit(1);

        if (!job) {
            console.warn("[trigger-action] Job not found or wrong org", context.jobId);
            return { ok: false, error: "Job not found" };
        }

        // ── 3. Resolve the candidate from the DB (event id, org-scoped) ─────
        // The queued context's candidate is rebuilt from this row below —
        // caller-supplied candidate name/email are NEVER forwarded (they
        // used to flow into integration sends, letting a caller spoof
        // who gets emailed).
        const eventCandidateId = Number(event.candidateId);
        if (!Number.isInteger(eventCandidateId) || eventCandidateId <= 0) {
            return { ok: false, error: "Candidate not found" };
        }
        const [candidate] = await db
            .select({ id: candidates.id, name: candidates.name, email: candidates.email })
            .from(candidates)
            .where(and(eq(candidates.id, eventCandidateId), eq(candidates.organization, org.orgId), isNull(candidates.deleted_at)))
            .limit(1);

        if (!candidate) {
            console.warn("[trigger-action] Candidate not found or wrong org", event.candidateId);
            return { ok: false, error: "Candidate not found" };
        }

        // ── 3a. Verify event.candidateId agrees with the context candidate ───
        // B11: event.candidateId was never verified — a caller could fire
        // triggers naming another candidate. Both values come from the
        // caller, so they must agree when both are present; the
        // application check below verifies the event against the DB.
        if (context.candidate?.id && event.candidateId !== String(context.candidate.id)) {
            console.warn("[trigger-action] Candidate mismatch between event and context", event.candidateId, context.candidate.id);
            return { ok: false, error: "Candidate mismatch" };
        }

        // ── 3b. Verify the application belongs to this org + job (when supplied)
        if (event.applicationId) {
            const [application] = await db
                .select({ id: applications.id, candidate: applications.candidate })
                .from(applications)
                .where(and(
                    eq(applications.id, event.applicationId),
                    eq(applications.job_id, context.jobId),
                    eq(applications.organization, org.orgId),
                    isNull(applications.deleted_at),
                ))
                .limit(1);

            if (!application) {
                console.warn("[trigger-action] Application not found or wrong org/job", event.applicationId);
                return { ok: false, error: "Application not found" };
            }

            // The application's candidate must be the event's candidate.
            if (String(application.candidate) !== event.candidateId) {
                console.warn("[trigger-action] Application candidate does not match event candidate", event.applicationId);
                return { ok: false, error: "Candidate mismatch" };
            }
        }

        // ── 4. Build context — orgId from DB, job from DB ────────────────────
        const atsContext: ATSContext = {
            organization_id: org.orgId,
            user_id: "system", // no user on public pages
            // DB row only — never the caller's candidate fields.
            candidate: { id: candidate.id, name: candidate.name, email: candidate.email },
            job: job,
            settings: context.settings,
        };

        const jobId = await enqueueTrigger({
            event,
            context: { ...atsContext, subdomain: job.job_subdomain as string },
        });

        return { ok: true, jobId };
    } catch (error) {
        console.error("[trigger-action] Failed to dispatch trigger", error);
        return { ok: false, error: "Failed to dispatch trigger" };
    }
}
