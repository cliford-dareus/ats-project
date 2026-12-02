// ─────────────────────────────────────────────────────────────────────────────
// server/twilio-messaging.ts — the ONE path that texts a candidate.
//
// Shared by the automation engine's send_sms action (worker + server
// action paths) and the manual send card on the application page, so
// both enforce the same gates. This module is worker-safe: no
// "use server", no Clerk import — the org always arrives as an argument
// from a caller that already proved it (session org in server actions,
// queue-verified org in the worker). Auth, permission and org-scoping
// live in those callers; this module only re-resolves facts from the DB.
//
// Gates, in order — every failure throws with a message the caller
// surfaces verbatim (automation: as automation.execution_failed;
// manual card: inline). NOTHING is silently skipped:
//   1. Twilio connected for the org (active plugin + SID/token +
//      sender number, decrypted server-side only).
//   2. Candidate exists in this org (phone comes from the DB-resolved
//      candidate row — never from caller input).
//   3. Consent: a 'consented' row in sms_consents for this candidate
//      in this org. No row, or an opted_out row, refuses to send.
//   4. Phone normalizes to E.164 (Twilio rejects anything else).
//   5. Twilio's real send result — a TwilioApiError propagates with
//      Twilio's own message (trial-account, unverified number, bad
//      sender, 429, …).
//
// The Auth Token is never logged or returned. Activity recording is
// the caller's job (worker-safe record_activity_system in the executor,
// session record_activity in server actions) so the actor is correct
// on each path.
// ─────────────────────────────────────────────────────────────────────────────

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { sms_messages } from "@/drizzle/schema";
import { normalize_phone_e164, sendTwilioSms, TwilioApiError } from "@/server/twilio";
import { db_get_sms_consent } from "@/server/queries/drizzle/twilio-queries";
import { DO_NOT_CONTACT_MESSAGE, is_application_contactable } from "./org-asserts";

/** Twilio's per-message text limit (concatenated SMS). Longer bodies are
 * refused with a clear error rather than silently truncated. */
export const TWILIO_SMS_MAX_LENGTH = 1600;

export type TwilioOrgConfig = {
    accountSid: string;
    authToken: string;
    fromNumber: string;
};

/**
 * Decrypted Twilio settings for one org (server-only use). Mirrors
 * getOrgResendSettings in the automation executor: read the raw blob
 * and decrypt ONLY Twilio's credentials, so another plugin's bad key
 * can never break SMS. Null when the plugin is not active or has no
 * credentials — the caller turns that into its "not connected" error.
 */
export async function loadTwilioOrgConfig(orgId: string): Promise<TwilioOrgConfig | null> {
    try {
        const { db_get_organization_plugins_raw } = await import(
            "@/server/queries/drizzle/plugin-queries"
        );
        const { decrypt_plugin_secret } = await import("@/lib/plugin-encryption");
        const record = await db_get_organization_plugins_raw(orgId);
        const stored = record.settings?.["twilio"];
        if (!stored || stored.active !== true) return null;
        const encryptedSid = stored.credentials?.accountSid;
        const encryptedToken = stored.credentials?.authToken;
        if (!encryptedSid || !encryptedToken) return null;
        const fromNumber =
            typeof stored.config?.fromNumber === "string"
                ? (stored.config.fromNumber as string).trim()
                : "";
        if (!fromNumber) return null;
        try {
            return {
                accountSid: decrypt_plugin_secret(encryptedSid),
                authToken: decrypt_plugin_secret(encryptedToken),
                fromNumber,
            };
        } catch (err) {
            console.warn(
                `[Twilio] Twilio credentials for org ${orgId} could not be decrypted — SMS disabled (${err instanceof Error ? err.message : String(err)})`,
            );
            return null;
        }
    } catch (err) {
        console.warn(
            `[Twilio] Could not load Twilio settings for org ${orgId}:`,
            err instanceof Error ? err.message : String(err),
        );
        return null;
    }
}

export type CandidateSmsTarget = {
    id: number;
    name: string;
    phone: string;
};

/** DB-resolved candidate (id + org), with the phone Applico holds. */
export async function loadCandidateSmsTarget(
    candidateId: number,
    orgId: string,
): Promise<CandidateSmsTarget | null> {
    const { db } = await import("@/drizzle/db");
    const { candidates } = await import("@/drizzle/schema");
    const { and, eq, isNull } = await import("drizzle-orm");
    const [row] = await db
        .select({ id: candidates.id, name: candidates.name, phone: candidates.phone })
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

export type SentSms = {
    messageSid: string;
    to: string;
    from: string;
    status: string;
    /** sms_messages ledger row id (null only if the ledger write failed). */
    smsMessageId: number | null;
};

async function insert_sms_message(values: {
    applicationId: number;
    candidateId: number;
    orgId: string;
    toPhone: string;
    fromPhone?: string | null;
    body: string;
    twilioSid?: string | null;
    status?: string | null;
    errorMessage?: string | null;
    sentBy?: string | null;
}): Promise<number | null> {
    try {
        const [result] = await db.insert(sms_messages).values({
            application_id: values.applicationId,
            candidate_id: values.candidateId,
            organization: values.orgId,
            to_phone: values.toPhone.slice(0, 32),
            from_phone: values.fromPhone ?? null,
            body: values.body,
            twilio_sid: values.twilioSid ?? null,
            status: values.status ?? null,
            error_message: values.errorMessage ?? null,
            sent_by: values.sentBy ?? null,
        });
        return result.insertId ?? null;
    } catch (error) {
        // The ledger write must not mask the send outcome.
        console.error("[Twilio] Failed to record sms_messages row:", error);
        return null;
    }
}

/**
 * Text one candidate. Throws (never silently skips) when the
 * application is do-not-contact, Twilio is not connected, the
 * candidate is missing, consent is absent/revoked or bound to a
 * different phone number, the phone is unusable, the message is too
 * long, or Twilio rejects the send. TwilioApiError carries Twilio's
 * real error. Every attempt that reaches a resolved candidate
 * writes an sms_messages ledger row — success, Twilio failure, and
 * gate refusals alike.
 *
 * Consent is phone-bound: when the consent row carries phone_e164
 * and the candidate's current phone normalizes differently, the
 * send refuses until consent is re-recorded. Legacy consents
 * without phone_e164 (recorded before the column existed) still
 * send; the next consent record stamps the binding.
 */
export async function send_candidate_sms(input: {
    orgId: string;
    candidateId: number;
    applicationId: number;
    message: string;
    sentBy?: string;
}): Promise<SentSms> {
    const message = input.message?.trim();
    if (!message) {
        throw new Error("Cannot send SMS: message is empty");
    }
    if (message.length > TWILIO_SMS_MAX_LENGTH) {
        throw new Error(
            `Cannot send SMS: message is ${message.length} characters (Twilio limit is ${TWILIO_SMS_MAX_LENGTH}) — shorten it and try again`,
        );
    }

    const candidate = await loadCandidateSmsTarget(input.candidateId, input.orgId);
    if (!candidate) {
        throw new Error("Cannot send SMS: candidate not found in this organization");
    }

    const to = normalize_phone_e164(candidate.phone);
    const ledgerBase = {
        applicationId: input.applicationId,
        candidateId: candidate.id,
        orgId: input.orgId,
        toPhone: to || (candidate.phone ?? "").slice(0, 32),
        body: message,
        sentBy: input.sentBy ?? null,
    };
    const refuse = async (errorMessage: string): Promise<never> => {
        await insert_sms_message({ ...ledgerBase, errorMessage });
        throw new Error(errorMessage);
    };

    if (!(await is_application_contactable(input.applicationId, input.orgId))) {
        await refuse(`Cannot send SMS: ${DO_NOT_CONTACT_MESSAGE}`);
    }

    const config = await loadTwilioOrgConfig(input.orgId);
    if (!config) {
        await refuse(
            "Twilio SMS is not connected for this organization. Connect it in Settings → Twilio first (Account SID + Auth Token + sender number).",
        );
    }

    // Consent gate — a missing row and an opted_out row both refuse.
    // The message names which one it was so the recruiter knows the fix.
    const consent = await db_get_sms_consent(candidate.id, input.orgId);
    if (!consent) {
        await refuse(
            `Cannot send SMS: ${candidate.name} has not consented to text messages — no message sent. Record consent on the application page first.`,
        );
    }
    if (consent!.status !== "consented") {
        await refuse(
            `Cannot send SMS: ${candidate.name} has opted out of text messages — no message sent.`,
        );
    }
    if (consent!.phone_e164 && consent!.phone_e164 !== to) {
        await refuse(
            `Cannot send SMS: ${candidate.name}'s SMS consent was recorded for a different phone number — re-record consent for the current number before texting.`,
        );
    }

    if (!to) {
        await refuse(
            `Cannot send SMS: ${candidate.name}'s phone number "${candidate.phone}" is not a valid phone number (Twilio needs E.164, e.g. +13055550100) — fix it on the candidate record first.`,
        );
    }

    try {
        const sent = await sendTwilioSms(config!.accountSid, config!.authToken, {
            to: to!,
            from: config!.fromNumber,
            body: message,
        });
        const smsMessageId = await insert_sms_message({
            ...ledgerBase,
            fromPhone: config!.fromNumber,
            twilioSid: sent.sid,
            status: sent.status,
        });
        console.log(
            `[Twilio] SMS sent → ${candidate.name} (${to}) via ${config!.fromNumber} (SID ${sent.sid}, status ${sent.status})`,
        );
        return {
            messageSid: sent.sid,
            to: to!,
            from: config!.fromNumber,
            status: sent.status,
            smsMessageId,
        };
    } catch (error) {
        const detail = error instanceof TwilioApiError ? error.detail : (error as Error).message;
        await insert_sms_message({
            ...ledgerBase,
            fromPhone: config!.fromNumber,
            errorMessage: detail,
        });
        throw error;
    }
}

// ── SMS history / status refresh ─────────────────────────────────────────

export type SmsMessageRow = {
    id: number;
    applicationId: number;
    candidateId: number;
    toPhone: string;
    fromPhone: string | null;
    body: string;
    twilioSid: string | null;
    status: string | null;
    errorMessage: string | null;
    sentBy: string | null;
    createdAt: Date;
    updatedAt: Date;
};

function to_sms_message_row(row: typeof sms_messages.$inferSelect): SmsMessageRow {
    return {
        id: row.id,
        applicationId: row.application_id,
        candidateId: row.candidate_id,
        toPhone: row.to_phone,
        fromPhone: row.from_phone,
        body: row.body,
        twilioSid: row.twilio_sid,
        status: row.status,
        errorMessage: row.error_message,
        sentBy: row.sent_by,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
}

/** SMS history for one application, newest first. */
export async function list_sms_messages(orgId: string, applicationId: number): Promise<SmsMessageRow[]> {
    const rows = await db
        .select()
        .from(sms_messages)
        .where(
            and(
                eq(sms_messages.organization, orgId),
                eq(sms_messages.application_id, applicationId),
            ),
        )
        .orderBy(desc(sms_messages.created_at), desc(sms_messages.id))
        .limit(100);
    return rows.map(to_sms_message_row);
}

export async function get_sms_message(orgId: string, smsMessageId: number): Promise<SmsMessageRow | null> {
    const [row] = await db
        .select()
        .from(sms_messages)
        .where(and(eq(sms_messages.id, smsMessageId), eq(sms_messages.organization, orgId)))
        .limit(1);
    return row ? to_sms_message_row(row) : null;
}

export async function update_sms_message_status(
    orgId: string,
    smsMessageId: number,
    status: string,
    errorMessage?: string | null,
): Promise<SmsMessageRow | null> {
    await db
        .update(sms_messages)
        .set({ status, ...(errorMessage !== undefined ? { error_message: errorMessage } : {}) })
        .where(and(eq(sms_messages.id, smsMessageId), eq(sms_messages.organization, orgId)));
    return get_sms_message(orgId, smsMessageId);
}
