import { NextResponse } from "next/server";

/**
 * Checkr webhook receiver (skeleton).
 *
 * TODO — full implementation:
 * 1. Verify the webhook signature using Checkr's signing secret.
 * 2. Parse the event (report.completed, invitation.completed, etc.).
 * 3. Look up the matching checkr_background_checks row by Checkr candidate/report id.
 * 4. Update status / result / adjudication fields from the payload.
 * 5. Optionally emit an activity log entry and notify the recruiter.
 *
 * Current state: status is refreshed on demand from the application card.
 * Registering a webhook in the Checkr dashboard and pointing it here
 * will enable real-time updates once the handler is completed.
 *
 * Environment note: use the correct host (staging vs live) when creating
 * the webhook in Checkr.
 */
export async function POST(req: Request) {
    // Placeholder — accept and log for now so the endpoint exists.
    const body = await req.text();
    console.log("[Checkr webhook] received (skeleton):", body.slice(0, 500));

    return NextResponse.json({
        received: true,
        message: "Checkr webhook endpoint is ready. Full processing is not yet implemented.",
    });
}
