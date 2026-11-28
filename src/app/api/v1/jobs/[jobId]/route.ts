// GET /api/v1/jobs/[jobId] — one job for the calling org.
// Auth: org API key, scope `jobs:read`. A job from another org, or a
// trashed job, is a 404 (callers must not be able to tell which).
import { NextRequest, NextResponse } from "next/server";
import { authenticate_api_key } from "@/lib/api-keys/auth";
import { notFound, parseIdParam } from "@/lib/api-keys/http";
import { db_api_get_job } from "@/server/queries/drizzle/api-key-queries";

export const runtime = "nodejs";

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ jobId: string }> },
) {
    const authResult = await authenticate_api_key(req, "jobs:read");
    if (!authResult.ok) return authResult.response;

    const { jobId } = await params;
    const id = parseIdParam(jobId);
    if (!id) return notFound("Job not found");

    const job = await db_api_get_job(authResult.context.orgId, id);
    if (!job) return notFound("Job not found");
    return NextResponse.json({ data: job });
}
