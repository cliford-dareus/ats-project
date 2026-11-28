// ─────────────────────────────────────────────────────────────────────────────
// GET /api/v1/applications — list the calling org's applications
// (feat/inbound-api-keys).
//
// Auth: org API key, scope `applications:read`. The org comes from the
// key row, never from a query parameter. Trashed applications
// (deleted_at set) are never returned. Query params: limit (default 50,
// max 100), offset (default 0), job_id (only applications for that job
// — the job must belong to the calling org, otherwise the filter simply
// matches nothing).
// ─────────────────────────────────────────────────────────────────────────────
import { NextRequest, NextResponse } from "next/server";
import { authenticate_api_key } from "@/lib/api-keys/auth";
import {
    badRequest,
    paginationEnvelope,
    parseIdParam,
    parsePaginationParams,
} from "@/lib/api-keys/http";
import { db_api_list_applications } from "@/server/queries/drizzle/api-key-queries";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
    const authResult = await authenticate_api_key(req, "applications:read");
    if (!authResult.ok) return authResult.response;

    const searchParams = req.nextUrl.searchParams;
    const { limit, offset } = parsePaginationParams(searchParams);
    const rawJobId = searchParams.get("job_id");
    let jobId: number | undefined;
    if (rawJobId !== null) {
        jobId = parseIdParam(rawJobId) ?? undefined;
        if (jobId === undefined) {
            return badRequest("Invalid job_id. Use a positive integer.");
        }
    }

    const { rows, total } = await db_api_list_applications(
        authResult.context.orgId,
        { limit, offset, jobId },
    );
    return NextResponse.json({
        data: rows,
        pagination: paginationEnvelope(limit, offset, total),
    });
}
