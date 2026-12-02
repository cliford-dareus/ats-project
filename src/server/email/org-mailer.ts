// Server/worker-only org mailer. Deliberately NOT "use server".
//
// The ONE product email path. Every outbound email in Applico goes
// through send_org_email, which:
//  - resolves Resend credentials for the org (org plugin key → platform
//    RESEND_API_KEY), failing CLOSED when the org's configured key is
//    broken instead of silently sending from the platform key,
//  - writes the CommunicationLog record FIRST (status "pending") and
//    sends with the log id as the Resend idempotency key, so a retry
//    can never double-send and every attempt is auditable,
//  - updates the log to sent/failed with the real Resend id or error —
//    nothing fabricates "sent" (dev without a key stays "pending"
//    with an explicit not-sent error),
//  - attaches the log to the candidate's Thread when the mail is
//    addressed to that candidate (threadCandidateId).
//
// render_org_template renders org templates ({{placeholders}}) with
// system-template fallback.

import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { organization } from "@/drizzle/schema";
import mongodb from "@/lib/mongodb";
import { ROOT_DOMAIN } from "@/lib/marketing";
import { sendEmail } from "@/lib/resend";
import { SYSTEM_TEMPLATES } from "@/lib/constant";
import CommunicationLog, { CommunicationType } from "@/models/communication-log";
import EmailTemplate from "@/models/email-templates";
import { db_get_organization_plugins_raw } from "@/server/queries/drizzle/plugin-queries";
import { decrypt_plugin_secret } from "@/lib/plugin-encryption";
import { thread_last_message, upsert_candidate_thread } from "@/server/queries/mongo/thread";

export type TemplateVars = Record<string, string | number | null | undefined>;

/**
 * Fill {{placeholders}}. A placeholder with no supplied value renders
 * as "" (never left as a raw {{token}} in candidate mail) and is
 * reported once per render so a broken template is visible in logs.
 * A key supplied as null/undefined counts as an intentional empty
 * value and does not warn.
 */
export function fill_template(text: string, vars: TemplateVars): string {
    const unknown = new Set<string>();
    const filled = text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, key: string) => {
        if (!(key in vars)) {
            unknown.add(key);
            return "";
        }
        const value = vars[key];
        return value === undefined || value === null ? "" : String(value);
    });
    if (unknown.size > 0) {
        console.warn(
            `[org-mailer] Template placeholders with no value (rendered empty): ${[...unknown].map((k) => `{{${k}}}`).join(", ")}`,
        );
    }
    return filled;
}

function escape_html(text: string) {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

export { escape_html };

/** Plain text → safe HTML. All content is escaped; bare URLs become links. */
export function text_to_html(text: string): string {
    const body = text
        .split("\n")
        .map((line) => {
            const safe = escape_html(line).replace(
                /(https?:\/\/[^\s<]+)/g,
                (url) => `<a href="${url}" style="color:#4f46e5">${url}</a>`
            );
            return `<p style="margin:0 0 12px;line-height:1.6">${safe || "&nbsp;"}</p>`;
        })
        .join("");
    return `<div style="font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;font-size:14px;color:#18181b">${body}</div>`;
}

/**
 * Wrap a body in the org's simple branded shell: logo header (when
 * the org has a logo) + org-name footer. Everything interpolated is
 * escaped; the body HTML is already-escaped content from text_to_html
 * or a caller-supplied html part.
 */
function wrap_email_html(org: { name: string; subdomain?: string | null; logo_url?: string | null } | null, bodyHtml: string): string {
    const orgName = org?.name ?? "Talent Team";
    const logoUrl =
        org?.logo_url && org?.subdomain
            ? `https://${org.subdomain}.${ROOT_DOMAIN}/api/orgs/${org.subdomain}/logo`
            : null;
    const header = logoUrl
        ? `<div style="margin:0 0 16px"><img src="${escape_html(logoUrl)}" alt="${escape_html(orgName)}" style="max-height:40px" /></div>`
        : "";
    const footer = `<div style="margin:24px 0 0;padding:12px 0 0;border-top:1px solid #e4e4e7;color:#71717a;font-size:12px">${escape_html(orgName)}</div>`;
    return `<div style="font-family:ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;font-size:14px;color:#18181b">${header}${bodyHtml}${footer}</div>`;
}

export async function get_org_profile(orgId: string) {
    const [org] = await db
        .select({
            name: organization.name,
            email: organization.email,
            subdomain: organization.subdomain,
            logo_url: organization.logo_url,
        })
        .from(organization)
        .where(eq(organization.clerk_id, orgId))
        .limit(1);
    return org ?? null;
}

/** Org template by templateId, falling back to the built-in system template. */
export async function render_org_template(orgId: string, templateId: string, vars: TemplateVars) {
    await mongodb();
    const custom = await EmailTemplate.findOne({ organizationId: orgId, templateId }).lean<{
        subject: string;
        body: string;
    }>();
    const system = SYSTEM_TEMPLATES.find((t) => t.templateId === templateId);
    const source = custom ?? system;
    if (!source) throw new Error(`Unknown email template: ${templateId}`);

    return {
        templateId,
        subject: fill_template(source.subject, vars),
        text: fill_template(source.body, vars),
    };
}

// ── Resend resolution ─────────────────────────────────────────────────────

/** Loose email shape check for send-time validation (not a deliverability claim). */
export function is_valid_email_address(value: string | undefined | null): value is string {
    return typeof value === "string" && /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value.trim());
}

/**
 * Parse a From value that may be "Name <addr>" or a bare address down
 * to the bare address. Returns undefined when nothing email-shaped is
 * in there.
 */
export function parse_bare_email_address(raw: string | undefined | null): string | undefined {
    if (!raw) return undefined;
    const angled = raw.match(/<([^<>]+)>/);
    const candidate = (angled ? angled[1] : raw).trim();
    return is_valid_email_address(candidate) ? candidate : undefined;
}

/** Display-name sanitization: no header-breaking characters, single spaces. */
export function sanitize_display_name(raw: string | undefined | null): string {
    return (raw ?? "").replace(/[<>"\r\n]/g, " ").replace(/\s+/g, " ").trim();
}

export type ResolvedResend = {
    apiKey: string;
    /** Bare From address (never "Name <addr>"). */
    fromAddress: string;
    /** Resend config companyName, when set (display-name source). */
    companyName?: string;
    /** Stored staff recipients — only present while Resend is active. */
    recruiterEmail?: string;
    hiringManagerEmail?: string;
    resendBroken: boolean;
    resendError?: string;
};

/**
 * Resolve the Resend key + From for an org, distinguishing:
 *
 *   1. Resend configured + active, key loads → org key + org From
 *      (platform From when the org From is unset/invalid).
 *   2. Resend configured + active but the key cannot be loaded
 *      (decrypt failure / credentialsError) → resendBroken — the
 *      caller must FAIL, never fall back to the platform key.
 *   3. Resend deactivated or never configured → platform key +
 *      PLATFORM From (never the org From with the platform key).
 *   4. The raw plugin read itself throws → resendBroken (fail
 *      closed: configured-ness cannot be determined, so platform
 *      fallback could send org mail from the wrong identity).
 *
 * Only Resend's own key is decrypted, so a bad Google key can never
 * break Resend sends. Staff recipients (recruiter/hiring-manager
 * emails) come from the stored config ONLY while Resend is active —
 * callers must re-validate them as emails at send time.
 */
export async function resolve_resend(orgId: string): Promise<ResolvedResend> {
    const platformKey = process.env.RESEND_API_KEY ?? "";
    const platformFrom = parse_bare_email_address(process.env.RESEND_FROM_EMAIL) ?? "onboarding@resend.dev";

    let record;
    try {
        record = await db_get_organization_plugins_raw(orgId);
    } catch (err) {
        return {
            apiKey: "",
            fromAddress: platformFrom,
            resendBroken: true,
            resendError: `Resend settings for this organization could not be loaded (${err instanceof Error ? err.message : String(err)}) — email was not sent. Check Settings → Resend.`,
        };
    }

    const stored = record.settings?.["resend"];
    const config = stored?.config ?? {};
    const configString = (key: string): string | undefined => {
        const value = config?.[key];
        return typeof value === "string" && value.trim() ? value : undefined;
    };
    const companyName = configString("companyName");
    const active = stored?.active === true;
    const encryptedKey = stored?.credentials?.apiKey;

    // Deactivated or never configured → platform identity (case 3).
    if (!active || !encryptedKey) {
        return { apiKey: platformKey, fromAddress: platformFrom, companyName, resendBroken: false };
    }

    const staff = {
        recruiterEmail: configString("recruiterEmail"),
        hiringManagerEmail: configString("hiringManagerEmail"),
    };

    if (stored?.credentialsError) {
        return {
            apiKey: "",
            fromAddress: platformFrom,
            companyName,
            ...staff,
            resendBroken: true,
            resendError: "Resend is configured for this organization but its API key could not be loaded — email was not sent. Reconnect Resend in Settings → Resend.",
        };
    }

    try {
        const apiKey = decrypt_plugin_secret(encryptedKey);
        return {
            apiKey,
            fromAddress: parse_bare_email_address(configString("fromAddress")) ?? platformFrom,
            companyName,
            ...staff,
            resendBroken: false,
        };
    } catch (err) {
        return {
            apiKey: "",
            fromAddress: platformFrom,
            companyName,
            ...staff,
            resendBroken: true,
            resendError: `Resend is configured for this organization but its API key could not be loaded (${err instanceof Error ? err.message : String(err)}) — email was not sent. Reconnect Resend in Settings → Resend.`,
        };
    }
}

export type SendOrgEmailInput = {
    orgId: string;
    to: string;
    toName?: string;
    subject: string;
    /** Plain-text body; converted to escaped HTML unless `html` is supplied. */
    text: string;
    html?: string;
    type: CommunicationType;
    /** Candidate this mail is about (log linkage + timeline). */
    candidateId?: number;
    /**
     * Candidate whose Thread this mail attaches to. Set ONLY when the
     * recipient IS that candidate — staff mail about a candidate sets
     * candidateId (log linkage) but never threadCandidateId, so it
     * does not appear in the candidate's thread as if sent to them.
     */
    threadCandidateId?: number;
    applicationId?: number;
    templateId?: string;
    /** Clerk user id of the sender, or undefined for system mail. */
    sentBy?: string;
    authorName?: string;
    authorAvatar?: string | null;
};

export type SendOrgEmailResult = {
    success: boolean;
    resendId?: string;
    error?: string;
    logId?: string;
    threadId?: string;
};

/**
 * Send one org email. Never throws past the result contract: every
 * failure returns { success: false, error } and, once the log record
 * exists, is persisted on it. The one failure that cannot be logged
 * is the log write itself failing — then the send is refused
 * (auditability first) and the error says so.
 */
export async function send_org_email(input: SendOrgEmailInput): Promise<SendOrgEmailResult> {
    const logCandidateId = input.candidateId ?? input.threadCandidateId;

    let org: Awaited<ReturnType<typeof get_org_profile>> | null = null;
    try {
        org = await get_org_profile(input.orgId);
    } catch (error) {
        // resolve_resend reads the same store and will fail closed with
        // its own error; the log below still records the attempt.
        console.warn("[org-mailer] could not load org profile", error);
    }
    const companyName = org?.name ?? "Talent Team";

    // Log FIRST (status pending). If the audit record cannot be
    // written, do not send unlogged mail.
    let log;
    try {
        await mongodb();
        log = await CommunicationLog.create({
            organizationId: input.orgId,
            sender: input.sentBy ? "recruiter" : "system",
            authorName: input.authorName ?? (input.sentBy ? "Recruiter" : companyName),
            authorAvatar: input.authorAvatar ?? undefined,
            text: input.text,
            channel: "Email",
            type: input.type,
            status: "pending",
            to: input.to,
            subject: input.subject,
            candidateId: logCandidateId,
            applicationId: input.applicationId,
            templateId: input.templateId,
            sentBy: input.sentBy,
            mentions: [],
            mentionedUserIds: [],
        });
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error("[org-mailer] CommunicationLog write failed — email not sent", error);
        return { success: false, error: `Email was not sent: the communication log could not be written (${message})` };
    }
    const logId = String(log._id);

    // Attach to the candidate's thread up front so failed sends are
    // visible in the inbox too (with their failed status).
    let threadId: string | undefined;
    if (input.threadCandidateId) {
        try {
            threadId = await upsert_candidate_thread({
                orgId: input.orgId,
                candidateId: input.threadCandidateId,
                lastMessage: thread_last_message(input.subject, input.text),
                messageId: logId,
                fallbackName: input.toName,
                fallbackEmail: input.to,
            });
        } catch (error) {
            console.error("[org-mailer] Thread upsert failed (email log kept)", error);
        }
    }

    const { apiKey, fromAddress, companyName: configCompanyName, resendBroken, resendError } =
        await resolve_resend(input.orgId);

    let status: "sent" | "failed" | "pending" = "pending";
    let resendId: string | undefined;
    let error: string | undefined;

    if (resendBroken) {
        status = "failed";
        error = resendError;
    } else if (apiKey) {
        try {
            const displayName =
                sanitize_display_name(configCompanyName) ||
                sanitize_display_name(companyName) ||
                "Talent Team";
            const res = await sendEmail({
                apiKey,
                from: `${displayName} <${fromAddress}>`,
                to: input.to,
                subject: input.subject,
                html: wrap_email_html(org, input.html ?? text_to_html(input.text)),
                text: input.text,
                replyTo: org?.email && org.email !== "company@example.com" ? org.email : undefined,
                tags: [
                    { name: "type", value: input.type },
                    { name: "org", value: input.orgId.replace(/[^a-zA-Z0-9_-]/g, "_") },
                ],
                idempotencyKey: logId,
            });
            status = "sent";
            resendId = res.id;
        } catch (e) {
            status = "failed";
            error = e instanceof Error ? e.message : String(e);
        }
    } else if (process.env.NODE_ENV === "production") {
        status = "failed";
        error = "No Resend API key configured";
    } else {
        // Local dev without a key: recorded honestly as not sent. The
        // log stays "pending" with the reason; success is false.
        status = "pending";
        error = "Not sent — no Resend API key configured (dev mode)";
        console.info(`[org-mailer] (dev, not sent) ${input.type} → ${input.to}: ${input.subject}`);
    }

    try {
        await CommunicationLog.updateOne(
            { _id: log._id },
            { $set: { status, resend_id: resendId, error } },
        );
    } catch (updateError) {
        console.error("[org-mailer] Failed to update CommunicationLog outcome", updateError);
        if (status === "sent") {
            // The mail left but the outcome write failed — surface it
            // rather than claiming a clean send.
            return {
                success: false,
                resendId,
                error: "Email was sent but its delivery record could not be updated",
                logId,
                threadId,
            };
        }
    }

    return { success: status === "sent", resendId, error, logId, threadId };
}
