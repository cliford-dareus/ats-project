// ─────────────────────────────────────────────────────────────────────────────
// Inbound org API keys — DB queries (feat/inbound-api-keys).
//
// Worker-safe: no Clerk, no server-only imports. Every query is
// org-scoped: a key row is only ever read/revoked for the org that owns
// it, and the auth lookup (by hash) returns the org from the stored row
// — the org is never taken from a request parameter.
//
// The v1 read queries below are the ONLY data paths the API-key routes
// use. They select explicit columns (no internal fields such as resume
// scores or cv_path) and always filter `deleted_at IS NULL`, so a
// trashed job/candidate/application is invisible to API callers exactly
// as it is in the dashboard.
// ─────────────────────────────────────────────────────────────────────────────
import { db } from "@/drizzle/db";
import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import {
    applications,
    candidates,
    job_listings,
    org_api_keys,
} from "@/drizzle/schema";
import type { ApiKeyScope } from "@/lib/api-keys/scopes";

// ── Key rows ────────────────────────────────────────────────────────────────

export type OrgApiKeyRow = typeof org_api_keys.$inferSelect;

/** All keys for one org, newest first (hashes included — the caller must strip them before returning). */
export async function db_list_org_api_keys(
    orgId: string,
): Promise<OrgApiKeyRow[]> {
    return db
        .select()
        .from(org_api_keys)
        .where(eq(org_api_keys.organization, orgId))
        .orderBy(desc(org_api_keys.created_at));
}

/** The single row for a presented key, looked up by its sha256 hash. */
export async function db_get_api_key_by_hash(
    keyHash: string,
): Promise<OrgApiKeyRow | null> {
    const [row] = await db
        .select()
        .from(org_api_keys)
        .where(eq(org_api_keys.key_hash, keyHash))
        .limit(1);
    return row ?? null;
}

export async function db_create_org_api_key(args: {
    orgId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    keyLast4: string;
    scopes: ApiKeyScope[];
    expiresAt: Date | null;
    createdBy: string | null;
}): Promise<OrgApiKeyRow> {
    const [row] = await db
        .insert(org_api_keys)
        .values({
            organization: args.orgId,
            name: args.name,
            key_prefix: args.keyPrefix,
            key_hash: args.keyHash,
            key_last4: args.keyLast4,
            scopes: args.scopes,
            expires_at: args.expiresAt,
            created_by: args.createdBy,
        })
        .$returningId();
    if (!row) throw new Error("Failed to create API key");
    const created = await db
        .select()
        .from(org_api_keys)
        .where(eq(org_api_keys.id, row.id))
        .limit(1);
    if (!created[0]) throw new Error("Failed to read back API key");
    return created[0];
}

/** Revoke a key (sets revoked_at — the row is kept for audit). Org-checked. */
export async function db_revoke_org_api_key(
    orgId: string,
    keyId: number,
): Promise<boolean> {
    const result = await db
        .update(org_api_keys)
        .set({ revoked_at: new Date() })
        .where(
            and(
                eq(org_api_keys.id, keyId),
                eq(org_api_keys.organization, orgId),
                isNull(org_api_keys.revoked_at),
            ),
        );
    return (result[0]?.affectedRows ?? 0) > 0;
}

/**
 * Count the org's ACTIVE keys — non-revoked and not expired. These are
 * the keys that consume plan slots: a revoked or expired key can never
 * authenticate again, so it must not block creating or using a live
 * key. Used by the create action's plan-limit check.
 */
export async function db_count_active_api_keys(
    orgId: string,
    now: Date = new Date(),
): Promise<number> {
    const [row] = await db
        .select({ count: sql<number>`count(*)` })
        .from(org_api_keys)
        .where(
            and(
                eq(org_api_keys.organization, orgId),
                isNull(org_api_keys.revoked_at),
                or(
                    isNull(org_api_keys.expires_at),
                    gt(org_api_keys.expires_at, now),
                ),
            ),
        );
    return Number(row?.count ?? 0);
}

/**
 * Rank of one key among the org's active keys: how many active keys
 * were created BEFORE it (created_at, then id as the tiebreak). The
 * auth path compares this rank against the plan's api_keys limit —
 * on downgrade the OLDEST keys keep working and keys ranked at or
 * beyond the limit are rejected.
 */
export async function db_count_active_api_keys_before(
    orgId: string,
    createdAt: Date,
    id: number,
    now: Date = new Date(),
): Promise<number> {
    const [row] = await db
        .select({ count: sql<number>`count(*)` })
        .from(org_api_keys)
        .where(
            and(
                eq(org_api_keys.organization, orgId),
                isNull(org_api_keys.revoked_at),
                or(
                    isNull(org_api_keys.expires_at),
                    gt(org_api_keys.expires_at, now),
                ),
                or(
                    lt(org_api_keys.created_at, createdAt),
                    and(
                        eq(org_api_keys.created_at, createdAt),
                        lt(org_api_keys.id, id),
                    ),
                ),
            ),
        );
    return Number(row?.count ?? 0);
}

/** Best-effort last-used stamp. Callers must never fail a request on this. */
export async function db_touch_api_key_last_used(keyId: number): Promise<void> {
    await db
        .update(org_api_keys)
        .set({ last_used_at: new Date() })
        .where(eq(org_api_keys.id, keyId));
}

// ── v1 public reads ─────────────────────────────────────────────────────────

const parsePagination = (opts?: { limit?: number; offset?: number }) => {
    const limit = Math.min(
        Math.max(Math.floor(opts?.limit ?? 50), 1),
        100,
    );
    const offset = Math.max(Math.floor(opts?.offset ?? 0), 0);
    return { limit, offset };
};

export type ApiJob = {
    id: number;
    name: string;
    location: string;
    description: string;
    salary_from: string | null;
    salary_up_to: string;
    department_id: number;
    status: string | null;
    type: string | null;
    created_at: Date;
    updated_at: Date;
};

export async function db_api_list_jobs(
    orgId: string,
    opts?: { limit?: number; offset?: number; status?: string },
): Promise<{ rows: ApiJob[]; total: number }> {
    const { limit, offset } = parsePagination(opts);
    const conditions = [
        eq(job_listings.organization, orgId),
        isNull(job_listings.deleted_at),
    ];
    if (opts?.status) conditions.push(eq(job_listings.status, opts.status as never));
    const where = and(...conditions);
    const [rows, totalRows] = await Promise.all([
        db
            .select({
                id: job_listings.id,
                name: job_listings.name,
                location: job_listings.location,
                description: job_listings.description,
                salary_from: job_listings.salary_from,
                salary_up_to: job_listings.salary_up_to,
                department_id: job_listings.department,
                status: job_listings.status,
                type: job_listings.type,
                created_at: job_listings.created_at,
                updated_at: job_listings.updated_at,
            })
            .from(job_listings)
            .where(where)
            .orderBy(desc(job_listings.created_at))
            .limit(limit)
            .offset(offset),
        db
            .select({ count: sql<number>`count(*)` })
            .from(job_listings)
            .where(where),
    ]);
    return { rows, total: totalRows[0]?.count ?? 0 };
}

export async function db_api_get_job(
    orgId: string,
    jobId: number,
): Promise<ApiJob | null> {
    const [row] = await db
        .select({
            id: job_listings.id,
            name: job_listings.name,
            location: job_listings.location,
            description: job_listings.description,
            salary_from: job_listings.salary_from,
            salary_up_to: job_listings.salary_up_to,
            department_id: job_listings.department,
            status: job_listings.status,
            type: job_listings.type,
            created_at: job_listings.created_at,
            updated_at: job_listings.updated_at,
        })
        .from(job_listings)
        .where(
            and(
                eq(job_listings.id, jobId),
                eq(job_listings.organization, orgId),
                isNull(job_listings.deleted_at),
            ),
        )
        .limit(1);
    return row ?? null;
}

export type ApiCandidate = {
    id: number;
    name: string;
    email: string;
    phone: string;
    location: string;
    status: string | null;
    created_at: Date;
    updated_at: Date;
};

export async function db_api_list_candidates(
    orgId: string,
    opts?: { limit?: number; offset?: number; status?: string },
): Promise<{ rows: ApiCandidate[]; total: number }> {
    const { limit, offset } = parsePagination(opts);
    const conditions = [
        eq(candidates.organization, orgId),
        isNull(candidates.deleted_at),
    ];
    if (opts?.status) conditions.push(eq(candidates.status, opts.status as never));
    const where = and(...conditions);
    const [rows, totalRows] = await Promise.all([
        db
            .select({
                id: candidates.id,
                name: candidates.name,
                email: candidates.email,
                phone: candidates.phone,
                location: candidates.location,
                status: candidates.status,
                created_at: candidates.created_at,
                updated_at: candidates.updated_at,
            })
            .from(candidates)
            .where(where)
            .orderBy(desc(candidates.created_at))
            .limit(limit)
            .offset(offset),
        db
            .select({ count: sql<number>`count(*)` })
            .from(candidates)
            .where(where),
    ]);
    return { rows, total: totalRows[0]?.count ?? 0 };
}

export async function db_api_get_candidate(
    orgId: string,
    candidateId: number,
): Promise<ApiCandidate | null> {
    const [row] = await db
        .select({
            id: candidates.id,
            name: candidates.name,
            email: candidates.email,
            phone: candidates.phone,
            location: candidates.location,
            status: candidates.status,
            created_at: candidates.created_at,
            updated_at: candidates.updated_at,
        })
        .from(candidates)
        .where(
            and(
                eq(candidates.id, candidateId),
                eq(candidates.organization, orgId),
                isNull(candidates.deleted_at),
            ),
        )
        .limit(1);
    return row ?? null;
}

export type ApiApplication = {
    id: number;
    job_id: number | null;
    candidate_id: number | null;
    current_stage_id: number | null;
    position_in_stage: number;
    created_at: Date;
    updated_at: Date;
};

export async function db_api_list_applications(
    orgId: string,
    opts?: { limit?: number; offset?: number; jobId?: number },
): Promise<{ rows: ApiApplication[]; total: number }> {
    const { limit, offset } = parsePagination(opts);
    const conditions = [
        eq(applications.organization, orgId),
        isNull(applications.deleted_at),
    ];
    if (opts?.jobId) conditions.push(eq(applications.job_id, opts.jobId));
    const where = and(...conditions);
    const [rows, totalRows] = await Promise.all([
        db
            .select({
                id: applications.id,
                job_id: applications.job_id,
                candidate_id: applications.candidate,
                current_stage_id: applications.current_stage_id,
                position_in_stage: applications.position_in_stage,
                created_at: applications.created_at,
                updated_at: applications.updated_at,
            })
            .from(applications)
            .where(where)
            .orderBy(desc(applications.created_at))
            .limit(limit)
            .offset(offset),
        db
            .select({ count: sql<number>`count(*)` })
            .from(applications)
            .where(where),
    ]);
    return { rows, total: totalRows[0]?.count ?? 0 };
}

export async function db_api_get_application(
    orgId: string,
    applicationId: number,
): Promise<ApiApplication | null> {
    const [row] = await db
        .select({
            id: applications.id,
            job_id: applications.job_id,
            candidate_id: applications.candidate,
            current_stage_id: applications.current_stage_id,
            position_in_stage: applications.position_in_stage,
            created_at: applications.created_at,
            updated_at: applications.updated_at,
        })
        .from(applications)
        .where(
            and(
                eq(applications.id, applicationId),
                eq(applications.organization, orgId),
                isNull(applications.deleted_at),
            ),
        )
        .limit(1);
    return row ?? null;
}

// Re-exported for the v1 routes' status-filter validation.
export const API_JOB_STATUSES = [
    "OPEN",
    "CLOSED",
    "DRAFT",
    "ARCHIVED",
    "PENDING",
] as const;

export const API_CANDIDATE_STATUSES = ["ACTIVE", "REJECTED", "HIRED"] as const;

export const is_api_job_status = (value: string): boolean =>
    (API_JOB_STATUSES as readonly string[]).includes(value);

export const is_api_candidate_status = (value: string): boolean =>
    (API_CANDIDATE_STATUSES as readonly string[]).includes(value);
