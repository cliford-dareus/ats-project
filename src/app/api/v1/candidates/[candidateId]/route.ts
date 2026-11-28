// GET /api/v1/candidates/[candidateId] — one candidate for the calling org.
// Auth: org API key, scope `candidates:read`. A candidate from another
// org, or a trashed candidate, is a 404 (callers must not be able to
// tell which).
import { NextRequest, NextResponse } from "next/server";
import { authenticate_api_key } from "@/lib/api-keys/auth";
import { notFound, parseIdParam } from "@/lib/api-keys/http";
import { db_api_get_candidate } from "@/server/queries/drizzle/api-key-queries";

export const runtime = "nodejs";

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ candidateId: string }> },
) {
    const authResult = await authenticate_api_key(req, "candidates:read");
    if (!authResult.ok) return authResult.response;

    const { candidateId } = await params;
    const id = parseIdParam(candidateId);
    if (!id) return notFound("Candidate not found");

    const candidate = await db_api_get_candidate(
        authResult.context.orgId,
        id,
    );
    if (!candidate) return notFound("Candidate not found");
    return NextResponse.json({ data: candidate });
}
