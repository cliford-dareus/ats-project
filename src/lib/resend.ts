// Server/worker-only. Deliberately NOT "use server" (would expose an open mail relay).
//
// The ONLY Resend send primitive. All product mail goes through
// send_org_email (src/server/email/org-mailer.ts), which owns credential
// resolution, logging, and the From contract — callers must not call
// sendEmail directly with their own key resolution.

import { Resend } from "resend";

interface SendEmailParams {
    apiKey: string;
    from: string;           // e.g. "ATS <hiring@acme.com>"
    to: string | string[];
    subject: string;
    html: string;
    /** Plain-text alternative part. */
    text?: string;
    replyTo?: string;
    tags?: { name: string; value: string }[];
    /** Resend Idempotency-Key header — retries with the same key don't double-send. */
    idempotencyKey?: string;
}

export const sendEmail = async (params: SendEmailParams) => {
    const resend = new Resend(params.apiKey);

    const { data, error } = await resend.emails.send(
        {
            from: params.from,
            to: params.to,
            subject: params.subject,
            html: params.html,
            text: params.text,
            replyTo: params.replyTo,
            tags: params.tags,
        },
        params.idempotencyKey ? { idempotencyKey: params.idempotencyKey } : undefined,
    );

    if (error) throw new Error(error.message);
    return { id: data!.id };
};
