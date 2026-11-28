// GET /api/v1/applications/[applicationId] — one application for the calling org.
// Auth: org API key, scope `applications:read`. An application from
// another org, or a trashed application, is a 404 (callers must not be
// able to tell which).
import { NextRequest, NextResponse } from "next/server";
import { authenticate_api_key } from "@/lib/api-keys/auth";
import { notFound, parseIdParam } from "@/lib/api-keys/http";
import { db_api_get_application } from "@/server/queries/drizzle/api-key-queries";

export const runtime = "nodejs";

export async function GET(
    req: NextRequest,
    { params }: { params: Promise<{ applicationId: string }> },
) {
    const authResult = await authenticate_api_key(req, "applications:read");
    if (!authResult.ok) return authResult.response;

    const { applicationId } = await params;
    const id = parseIdParam(applicationId);
    if (!id) return notFound("Application not found");

    const application = await db_api_get_application(
        authResult.context.orgId,
        id,
    );
    if (!application) return notFound("Application not found");
    return NextResponse.json({ data: application });
}
