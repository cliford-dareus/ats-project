/**
 * Human copy for the rejection-email outcome fields returned by
 * update_candidate_action ({ emailed, email_failed, email_skipped })
 * and bulk_update_candidate_status_action. Returns null when the
 * result carries no email outcome (e.g. the candidate was already
 * rejected, so no email was attempted) — the UI then makes no claim
 * about email at all.
 */
export function rejection_email_message(result: unknown): string | null {
    if (!result || typeof result !== "object") return null;
    const counts = result as {
        emailed?: number;
        email_failed?: number;
        email_skipped?: number;
        email_sent?: boolean;
    };
    const emailed = counts.emailed ?? (counts.email_sent ? 1 : 0);
    const failed = counts.email_failed ?? 0;
    const skipped = counts.email_skipped ?? 0;
    if (emailed === 0 && failed === 0 && skipped === 0) return null;
    const parts: string[] = [];
    if (emailed > 0) parts.push("Candidate notified by email");
    if (failed > 0) parts.push("Rejection email failed to send");
    if (skipped > 0) parts.push("Email skipped — do not contact");
    return parts.join("; ");
}

/** Bulk variant with counts, e.g. "3 notified by email; 1 email skipped — do not contact". */
export function bulk_rejection_email_message(counts: {
    emailed?: number;
    email_failed?: number;
    email_skipped?: number;
}): string | null {
    const emailed = counts.emailed ?? 0;
    const failed = counts.email_failed ?? 0;
    const skipped = counts.email_skipped ?? 0;
    if (emailed === 0 && failed === 0 && skipped === 0) return null;
    const parts: string[] = [];
    if (emailed > 0) parts.push(`${emailed} notified by email`);
    if (failed > 0) parts.push(`${failed} rejection email${failed === 1 ? "" : "s"} failed`);
    if (skipped > 0) parts.push(`${skipped} email${skipped === 1 ? "" : "s"} skipped — do not contact`);
    return parts.join("; ");
}
