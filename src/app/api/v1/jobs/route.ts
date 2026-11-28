// ─────────────────────────────────────────────────────────────────────────────
// GET /api/v1/jobs — list the calling org's jobs (feat/inbound-api-keys).
//
// Auth: org API key, scope `jobs:read`. The org comes from the key row,
// never from a query parameter. Trashed jobs (deleted_at set) are never
// returned. Query params: limit (default 50, max 100), offset (default
// 0), status (OPEN | CLOSED | DRAFT | ARCHIVED | PENDING).
// ─────────────────────────────────────────────────────────────────────────────
import { NextRequest, NextResponse } from "next/server";
import { authenticate_api_key } from "@/lib/api-keys/auth";
import {
    badRequest,
    paginationEnvelope,
    parsePaginationParams,
} from "@/lib/api-keys/http";
import {
    db_api_list_jobs,
    is_api_job_status,
} from "@/server/queries/drizzle/api-key-queries";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
    const authResult = await authenticate_api_key(req, "jobs:read");
    if (!authResult.ok) return authResult.response;

    const searchParams = req.nextUrl.searchParams;
    const { limit, offset } = parsePaginationParams(searchParams);
    const status = searchParams.get("status");
    if (status && !is_api_job_status(status)) {
        return badRequest(
            "Invalid status. Use one of: OPEN, CLOSED, DRAFT, ARCHIVED, PENDING.",
        );
    }

    const { rows, total } = await db_api_list_jobs(
        authResult.context.orgId,
        { limit, offset, status: status ?? undefined },
    );
    return NextResponse.json({
        data: rows,
        pagination: paginationEnvelope(limit, offset, total),
    });
}
