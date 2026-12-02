"use server";

import { auth } from "@clerk/nextjs/server";
import { revalidatePath } from "next/cache";
import { createId } from "@paralleldrive/cuid2";
import { and, asc, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/drizzle/db";
import { candidates, organization_member, users_table } from "@/drizzle/schema";
import { SYSTEM_TEMPLATES } from "@/lib/constant";
import {
    deleteEmailTemplate,
    ensure_default_templates,
    getEmailTemplates,
    saveEmailTemplate,
} from "@/server/queries/mongo/email-templates";
import {
    create_communication_log,
    get_application_communication_timeline,
    get_candidate_communication_timeline,
    get_communication_threads,
    set_thread_starred,
    type CommunicationLogDTO,
    type TimelineEntry,
} from "@/server/queries/mongo/communication-log";
import { db_get_organization_plugins_raw } from "@/server/queries/drizzle/plugin-queries";
import {
    assertApplicationBelongsToOrg,
    assertCandidateBelongsToOrg,
    requirePermission,
} from "@/server/permissions";
import type { EmailTemplateDTO, ThreadItem } from "@/types";

export type { CommunicationLogDTO, TimelineEntry };

export type newCommunicationLog = {
    to?: string;
    body: string;
    subject: string;
    toName?: string;
    mode?: 'reply' | 'internal';
    threadId?: string;
    candidateId?: number;
    candidateName?: string;
    candidateEmail?: string;
    candidateAvatar?: string;
    candidateRole?: string;
    candidateStatus?: string | null;
    templateId?: string;
    // Optional: compose flows send without mentions; defaults to [] server-side.
    // Mentions apply to internal notes only; reply mode ignores them.
    mentions?: { userId: string; name: string }[];
};

export type CommunicationCandidateDTO = {
    id: number;
    name: string;
    email: string;
    status: string | null;
};

export type CommunicationMemberDTO = {
    id: string;
    name: string;
    email: string;
};

export type CommunicationPageData = {
    templates: EmailTemplateDTO[];
    systemTemplates: typeof SYSTEM_TEMPLATES;
    threads: ThreadItem[];
    nextCursor: string | null;
    candidates: CommunicationCandidateDTO[];
    members: CommunicationMemberDTO[];
};

export async function fetchCommunicationPageData(): Promise<CommunicationPageData> {
    const { orgId } = await requirePermission("communication:view");
    const [templatesRaw, page, candidateRows, memberRows] = await Promise.all([
        getEmailTemplates(),
        get_communication_threads(orgId, { limit: 50 }),
        // Projected select — the compose picker needs id/name/email/status
        // only; the full candidate row (resume paths, addresses, …) must
        // not ship to the browser.
        db
            .select({
                id: candidates.id,
                name: candidates.name,
                email: candidates.email,
                status: candidates.status,
            })
            .from(candidates)
            .where(and(eq(candidates.organization, orgId), isNull(candidates.deleted_at)))
            .orderBy(asc(candidates.name)),
        // Slim member projection for the @mention picker (id/name/email).
        db
            .select({
                id: users_table.id,
                name: users_table.name,
                email: users_table.email,
            })
            .from(organization_member)
            .innerJoin(users_table, eq(users_table.id, organization_member.user_id))
            .where(eq(organization_member.organization_id, orgId))
            .orderBy(asc(users_table.name)),
    ]);

    const templates: EmailTemplateDTO[] = JSON.parse(templatesRaw || "[]");

    return {
        templates,
        systemTemplates: SYSTEM_TEMPLATES,
        threads: page.threads,
        nextCursor: page.nextCursor,
        candidates: candidateRows,
        members: memberRows,
    };
};

/** Next page of inbox threads (cursor from fetchCommunicationPageData). */
export async function get_more_communication_threads_action(cursor: string) {
    const { orgId } = await requirePermission("communication:view");
    const parsed = z.string().min(1).max(512).safeParse(cursor);
    if (!parsed.success) throw new Error("Invalid cursor");
    return get_communication_threads(orgId, { cursor: parsed.data, limit: 50 });
}

/**
 * How outbound email will actually be sent for the session org, for
 * the inbox header badge. Mirrors resolve_resend's rules without
 * exposing any key: org Resend active → "resend"; Resend active but
 * its key unloadable → "broken" (sends fail closed); otherwise the
 * platform key → "platform"; no platform key either → "unconfigured".
 */
export type EmailSendingStatus = "resend" | "platform" | "broken" | "unconfigured";

export async function get_email_sending_status(): Promise<EmailSendingStatus> {
    const { orgId } = await requirePermission("communication:view");
    const platformConfigured = Boolean(process.env.RESEND_API_KEY);
    try {
        const record = await db_get_organization_plugins_raw(orgId);
        const resendEnabled = (record.enabled ?? []).includes("resend");
        const resendSettings = record.settings?.["resend"];
        if (resendEnabled && resendSettings?.active === true) {
            return resendSettings.credentialsError ? "broken" : "resend";
        }
    } catch {
        // Plugin state unreadable: sends fail closed, so say so.
        return "broken";
    }
    return platformConfigured ? "platform" : "unconfigured";
}

/**
 * Star/unstar a thread. `starred` is org-shared inbox state (every
 * member sees the same Starred folder), so this is gated on
 * communication:send — the same permission as the other inbox
 * mutations — rather than communication:view, which would let
 * read-only viewers reorganize the shared inbox.
 */
export async function toggle_thread_star_action(threadId: string, starred: boolean) {
    const { orgId } = await requirePermission("communication:send");
    const parsed = z.object({
        threadId: z.string().min(1).max(64),
        starred: z.boolean(),
    }).safeParse({ threadId, starred });
    if (!parsed.success) throw new Error("Invalid star request");
    const found = await set_thread_starred(orgId, parsed.data.threadId, parsed.data.starred);
    if (!found) throw new Error("Conversation not found");
    revalidatePath("/communication");
    return { success: true, starred: parsed.data.starred };
}

export async function sendManualEmailAction(input: newCommunicationLog) {
    const { orgId, userId } = await auth();
    if (!orgId || !userId) throw new Error("Unauthorized");
    await requirePermission("communication:send");

    const payload = {
        to: input.to,
        subject: input.subject,
        body: input.body,
        mode: input.mode,
        threadId: input.threadId,
        candidateId: input.candidateId,
        candidateName: input.candidateName,
        candidateEmail: input.candidateEmail,
        candidateAvatar: input.candidateAvatar,
        candidateRole: input.candidateRole,
        candidateStatus: input.candidateStatus,
        templateId: input.templateId,
        mentions: input.mentions ?? [],
    };

    const result = await create_communication_log(payload, orgId, userId);

    revalidatePath("/communication");

    if (result.error) {
        throw new Error(result.error);
    }

    return { success: true, thread: result.thread, note: result.note };
}

// ── Timelines ─────────────────────────────────────────────────────────────

export async function get_candidate_timeline_action(
    candidateId: number,
    options: { limit?: number } = {},
): Promise<TimelineEntry[]> {
    const { orgId } = await requirePermission("communication:view");
    const parsed = z.number().int().positive().safeParse(candidateId);
    if (!parsed.success) throw new Error("Invalid candidate id");
    await assertCandidateBelongsToOrg(parsed.data, orgId);
    return get_candidate_communication_timeline(orgId, parsed.data, options);
}

export async function get_application_timeline_action(
    applicationId: number,
    options: { limit?: number } = {},
): Promise<TimelineEntry[]> {
    const { orgId } = await requirePermission("communication:view");
    const parsed = z.number().int().positive().safeParse(applicationId);
    if (!parsed.success) throw new Error("Invalid application id");
    await assertApplicationBelongsToOrg(parsed.data, orgId);
    return get_application_communication_timeline(orgId, parsed.data, options);
}

// ── Templates ─────────────────────────────────────────────────────────────

/**
 * Placeholders a system template must keep: without them the flow
 * that renders the template produces a broken email (a hold email
 * with no confirm link, a confirmation with no portal link).
 */
const REQUIRED_TEMPLATE_VARS: Record<string, string[]> = {
    interview_hold: ["confirmUrl"],
    application_submitted: ["portalUrl"],
};

export async function upsertEmailTemplateAction(data: {
    id?: string;
    name: string;
    subject: string;
    body: string;
    templateId?: string;
}) {
    const { orgId } = await auth();
    if (!orgId) throw new Error("Unauthorized");
    await requirePermission("communication:manage");

    if (!data.name.trim() || !data.subject.trim() || !data.body.trim()) {
        throw new Error("Name, subject, and body are required");
    }

    const templateId = data.templateId || `tpl_${createId()}`;
    const required = REQUIRED_TEMPLATE_VARS[templateId];
    if (required) {
        const combined = `${data.subject}\n${data.body}`;
        const missing = required.filter(
            (name) => !new RegExp(`\\{\\{\\s*${name}\\s*\\}\\}`).test(combined),
        );
        if (missing.length > 0) {
            throw new Error(
                `This template must keep the ${missing.map((m) => `{{${m}}}`).join(", ")} placeholder${missing.length === 1 ? "" : "s"} — the email flow fills it in when sending.`,
            );
        }
    }

    await saveEmailTemplate({
        id: data.id,
        name: data.name.trim(),
        subject: data.subject.trim(),
        body: data.body.trim(),
        templateId,
    });

    revalidatePath("/communication");
    return { success: true };
}

export async function deleteEmailTemplateAction(id: string) {
    const { orgId } = await auth();
    if (!orgId) throw new Error("Unauthorized");
    await requirePermission("communication:manage");

    await deleteEmailTemplate(id);
    revalidatePath("/communication");
    return { success: true };
}

export async function seedSystemTemplatesAction() {
    const { orgId } = await auth();
    if (!orgId) throw new Error("Unauthorized");
    await requirePermission("communication:manage");

    // Idempotent: inserts missing system templates and refreshes
    // system-owned rows behind SYSTEM_TEMPLATE_VERSION.
    await ensure_default_templates(orgId);

    revalidatePath("/communication");
    return { success: true };
}
