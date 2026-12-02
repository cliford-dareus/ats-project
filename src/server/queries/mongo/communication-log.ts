// Server-only communication queries. Deliberately NOT "use server":
// every function takes the org (and user) explicitly from a caller
// that already proved them (communication-actions, session-checked).
// As server actions these would be invocable with a caller-supplied
// orgId — exactly what must never be trusted.

import { and, desc, eq, inArray, isNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { applications, candidates, job_listings, sms_messages, users_table, whatsapp_messages } from "@/drizzle/schema";
import mongodb from "@/lib/mongodb";
import CommunicationLog from "@/models/communication-log";
import Note from "@/models/notes";
import Thread from "@/models/threads";
import { is_valid_email_address, send_org_email } from "@/server/email/org-mailer";
import { assert_candidate_contactable } from "@/server/org-asserts";
import { create_note_record } from "@/server/queries/mongo/note-core";
import type { ThreadItem } from "@/types";
import { Types } from "mongoose";

const { ObjectId } = Types;

// ── DTOs ──────────────────────────────────────────────────────────────────

export type CommunicationLogDTO = {
    id: string;
    organizationId: string;
    sender: string;
    authorName: string;
    authorAvatar?: string;
    text: string;
    channel: string;
    status?: "sent" | "failed" | "pending";
    resendId?: string;
    error?: string;
    subject?: string;
    to?: string;
    type?: string;
    candidateId?: number;
    applicationId?: number;
    templateId?: string;
    sentBy?: string;
    mentions: { userId: string; name: string }[];
    mentionedUserIds: string[];
    createdAt: string;
};

type LeanLog = Record<string, unknown> & { _id: unknown };

export function to_communication_log_dto(log: LeanLog): CommunicationLogDTO {
    return {
        id: String(log._id),
        organizationId: String(log.organizationId ?? ""),
        sender: String(log.sender ?? "system"),
        authorName: String(log.authorName ?? ""),
        authorAvatar: log.authorAvatar ? String(log.authorAvatar) : undefined,
        text: String(log.text ?? ""),
        channel: String(log.channel ?? "Email"),
        status: log.status as CommunicationLogDTO["status"],
        resendId: log.resend_id ? String(log.resend_id) : undefined,
        error: log.error ? String(log.error) : undefined,
        subject: log.subject ? String(log.subject) : undefined,
        to: log.to ? String(log.to) : undefined,
        type: log.type ? String(log.type) : undefined,
        candidateId: typeof log.candidateId === "number" ? log.candidateId : undefined,
        applicationId: typeof log.applicationId === "number" ? log.applicationId : undefined,
        templateId: log.templateId ? String(log.templateId) : undefined,
        sentBy: log.sentBy ? String(log.sentBy) : undefined,
        mentions: Array.isArray(log.mentions)
            ? (log.mentions as { userId: string; name: string }[])
            : [],
        mentionedUserIds: Array.isArray(log.mentionedUserIds)
            ? (log.mentionedUserIds as string[])
            : [],
        createdAt: log.createdAt ? new Date(log.createdAt as Date).toISOString() : new Date(0).toISOString(),
    };
}

function to_thread_item(
    thread: Record<string, unknown>,
    messages: LeanLog[],
    notes: Record<string, unknown>[],
): ThreadItem {
    return {
        _id: String(thread._id),
        candidate_id: String(thread.candidate_id ?? ""),
        candidate_name: String(thread.candidate_name ?? ""),
        candidate_email: String(thread.candidate_email ?? ""),
        candidate_avatar: String(thread.candidate_avatar ?? ""),
        candidate_role: String(thread.candidate_role ?? "Candidate"),
        candidate_status: (thread.candidate_status as ThreadItem["candidate_status"]) ?? "ACTIVE",
        last_message: String(thread.last_message ?? ""),
        last_timestamp: thread.last_timestamp
            ? new Date(thread.last_timestamp as Date).toISOString()
            : new Date(0).toISOString(),
        unread_count: typeof thread.unread_count === "number" ? thread.unread_count : 0,
        starred: thread.starred === true,
        messages: messages.map((m) => {
            const dto = to_communication_log_dto(m);
            return {
                _id: dto.id,
                authorName: dto.authorName,
                authorAvatar: dto.authorAvatar,
                text: dto.text,
                timestamp: dto.createdAt,
                sender: dto.sender as ThreadItem["messages"][number]["sender"],
                channel: dto.channel as ThreadItem["messages"][number]["channel"],
                read: m.read === true,
                createdAt: dto.createdAt,
                subject: dto.subject,
                to: dto.to,
                type: dto.type,
                status: dto.status,
                resend_id: dto.resendId,
                error: dto.error,
                templateId: dto.templateId,
                candidateId: dto.candidateId,
                applicationId: dto.applicationId,
                sentBy: dto.sentBy,
                mentions: dto.mentions,
                mentionedUserIds: dto.mentionedUserIds,
            };
        }),
        notes: notes.map((n) => ({
            _id: String(n._id),
            text: String(n.text ?? ""),
            author: String(n.author ?? "Team member"),
            created_by: n.created_by ? String(n.created_by) : undefined,
            created_at: n.created_at
                ? new Date(n.created_at as Date).toISOString()
                : new Date(0).toISOString(),
            mentions: Array.isArray(n.mentions)
                ? (n.mentions as { userId: string; name: string; username?: string }[])
                : [],
        })),
    };
}

/**
 * Set a thread's starred flag. Org-scoped: the update only matches a
 * thread owned by `orgId` (from the caller's session), so a thread id
 * from another org is a no-op reported as not found.
 */
export async function set_thread_starred(
    orgId: string,
    threadId: string,
    starred: boolean,
): Promise<boolean> {
    if (!ObjectId.isValid(threadId)) return false;
    await mongodb();
    const updated = await Thread.findOneAndUpdate(
        { _id: new ObjectId(threadId), organization_id: orgId },
        { $set: { starred } },
        { new: true },
    ).lean();
    return updated != null;
}

/** Latest `cap` ids from a thread's id array (push order = chronological). */
function latest_ids(ids: unknown, cap: number): string[] {
    if (!Array.isArray(ids)) return [];
    return ids.slice(-cap).map((id) => String(id));
}

async function load_thread_items(threads: Record<string, unknown>[]): Promise<ThreadItem[]> {
    const MESSAGE_CAP = 100;
    const messageIds = threads.flatMap((t) => latest_ids(t.messages, MESSAGE_CAP));
    const noteIds = threads.flatMap((t) => latest_ids(t.notes, MESSAGE_CAP));

    const [logs, notes] = await Promise.all([
        messageIds.length
            ? CommunicationLog.find({ _id: { $in: messageIds } }).lean<LeanLog[]>()
            : Promise.resolve([] as LeanLog[]),
        noteIds.length
            ? Note.find({ _id: { $in: noteIds } }).lean<Record<string, unknown>[]>()
            : Promise.resolve([] as Record<string, unknown>[]),
    ]);
    const logsById = new Map(logs.map((l) => [String(l._id), l]));
    const notesById = new Map(notes.map((n) => [String(n._id), n]));

    return threads.map((thread) => {
        // Thread id arrays are chronological (push order); the capped
        // slice keeps the latest 100, presented oldest → newest.
        const threadMessages = latest_ids(thread.messages, MESSAGE_CAP)
            .map((id) => logsById.get(id))
            .filter((l): l is LeanLog => !!l);
        const threadNotes = latest_ids(thread.notes, MESSAGE_CAP)
            .map((id) => notesById.get(id))
            .filter((n): n is Record<string, unknown> => !!n)
            .sort(
                (a, b) =>
                    new Date(b.created_at as Date).getTime() -
                    new Date(a.created_at as Date).getTime(),
            );
        return to_thread_item(thread, threadMessages, threadNotes);
    });
}

// ── Thread listing (cursor pagination) ────────────────────────────────────

export type ThreadPage = {
    threads: ThreadItem[];
    nextCursor: string | null;
};

function encode_cursor(lastTimestamp: Date, id: string): string {
    return Buffer.from(JSON.stringify({ t: lastTimestamp.toISOString(), id }), "utf-8").toString("base64url");
}

function decode_cursor(cursor: string): { t: Date; id: string } | null {
    try {
        const parsed = JSON.parse(Buffer.from(cursor, "base64url").toString("utf-8")) as { t?: string; id?: string };
        if (!parsed.t || !parsed.id || !ObjectId.isValid(parsed.id)) return null;
        const t = new Date(parsed.t);
        return Number.isNaN(t.getTime()) ? null : { t, id: parsed.id };
    } catch {
        return null;
    }
}

/**
 * One page of the org's threads, newest activity first. The cursor
 * is (last_timestamp, _id) of the page's last thread, so paging is
 * stable while new mail arrives. Messages/notes per thread are
 * capped at the latest 100 (bounded id slices + one batched read —
 * never an unbounded populate).
 */
export async function get_communication_threads(
    orgId: string,
    options: { cursor?: string; limit?: number } = {},
): Promise<ThreadPage> {
    await mongodb();
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    const cursor = options.cursor ? decode_cursor(options.cursor) : null;

    const filter: Record<string, unknown> = { organization_id: orgId };
    if (cursor) {
        filter.$or = [
            { last_timestamp: { $lt: cursor.t } },
            { last_timestamp: cursor.t, _id: { $lt: new ObjectId(cursor.id) } },
        ];
    }

    const rows = await Thread.find(filter)
        .sort({ last_timestamp: -1, _id: -1 })
        .limit(limit + 1)
        .lean<Record<string, unknown>[]>();

    const hasMore = rows.length > limit;
    const page = hasMore ? rows.slice(0, limit) : rows;
    const threads = await load_thread_items(page);
    const last = page[page.length - 1];
    const nextCursor =
        hasMore && last
            ? encode_cursor(new Date(last.last_timestamp as Date), String(last._id))
            : null;
    return { threads, nextCursor };
}

/** One thread as a DTO (org-scoped), or null. */
export async function get_communication_thread(
    orgId: string,
    threadId: string,
): Promise<ThreadItem | null> {
    await mongodb();
    if (!ObjectId.isValid(threadId)) return null;
    const thread = await Thread.findOne({ _id: threadId, organization_id: orgId }).lean<Record<string, unknown>>();
    if (!thread) return null;
    const [item] = await load_thread_items([thread]);
    return item ?? null;
}

// ── Manual send / internal note ───────────────────────────────────────────

export type ManualMessageInput = {
    to?: string;
    body: string;
    subject: string;
    toName?: string;
    mode?: "reply" | "internal";
    threadId?: string;
    candidateId?: number;
    candidateName?: string;
    candidateEmail?: string;
    candidateAvatar?: string;
    candidateRole?: string;
    candidateStatus?: string | null;
    templateId?: string;
    mentions?: { userId: string; name: string }[];
};

export type ManualMessageResult = {
    error?: string;
    thread?: ThreadItem;
    note?: { id: string; text: string; authorName: string; createdAt: string; mentions: { userId: string; name: string }[] };
};

/** Server-side backstop for the three compose placeholders. */
function substitute_manual_placeholders(
    text: string,
    vars: { candidateName: string; jobTitle: string; companyName: string },
): string {
    return text.replace(/\{\{\s*(candidateName|jobTitle|companyName)\s*\}\}/g, (_m, key: string) => vars[key as keyof typeof vars] ?? "");
}

async function resolve_manual_candidate(orgId: string, candidateId: number) {
    const [candidate] = await db
        .select({ id: candidates.id, name: candidates.name, email: candidates.email })
        .from(candidates)
        .where(
            and(
                eq(candidates.id, candidateId),
                eq(candidates.organization, orgId),
                isNull(candidates.deleted_at),
            ),
        )
        .limit(1);
    if (!candidate) return null;

    const [latestApplication] = await db
        .select({ id: applications.id, jobTitle: job_listings.name })
        .from(applications)
        .leftJoin(job_listings, eq(job_listings.id, applications.job_id))
        .where(
            and(
                eq(applications.candidate, candidateId),
                eq(applications.organization, orgId),
                isNull(applications.deleted_at),
            ),
        )
        .orderBy(desc(applications.created_at), desc(applications.id))
        .limit(1);

    return {
        ...candidate,
        latestApplicationId: latestApplication?.id,
        latestJobTitle: latestApplication?.jobTitle ?? "Candidate",
    };
}

/**
 * Manual inbox write. Reply mode sends through send_org_email to the
 * candidate's DB email (the caller's `to` is ignored whenever a
 * candidate is identified — recipient spoofing is impossible);
 * internal mode writes a real Note via note-core (mention
 * verification + notifications included), so inbox notes and
 * candidate-page notes are the same records. Delivery failures
 * return { error } with the failed log persisted.
 */
export async function create_communication_log(
    data: ManualMessageInput,
    orgId: string,
    userId: string,
): Promise<ManualMessageResult> {
    await mongodb();

    const mode = data.mode ?? "reply";
    const text = data.body?.trim();
    if (!text) return { error: "Message body is required" };

    // Resolve the candidate: thread first (org-checked), else the
    // explicit candidateId. Caller candidate name/email/role fields
    // are never trusted.
    let candidateId = data.candidateId;
    let threadId: string | undefined;
    if (data.threadId) {
        if (!ObjectId.isValid(data.threadId)) return { error: "Invalid thread id" };
        const thread = await Thread.findById(data.threadId).lean<{ organization_id: string; candidate_id: number }>();
        if (!thread) return { error: "Thread not found" };
        if (String(thread.organization_id) !== String(orgId)) {
            return { error: "Not authorized to access this thread" };
        }
        candidateId = thread.candidate_id;
        threadId = data.threadId;
    }
    if (!candidateId) {
        return { error: "Select a candidate to message" };
    }

    const candidate = await resolve_manual_candidate(orgId, candidateId);
    if (!candidate) return { error: "Candidate not found" };

    const [author] = await db
        .select({ name: users_table.name, image_url: users_table.image_url })
        .from(users_table)
        .where(eq(users_table.id, userId))
        .limit(1);
    const authorName = author?.name ?? "Team member";

    if (mode === "internal") {
        const note = await create_note_record({
            orgId,
            userId,
            data: {
                text,
                note_id: `candidate_${candidate.id}`,
                note_type: "candidate",
                candidate_id: candidate.id,
                type: "NEUTRAL",
                mentions: data.mentions ?? [],
            },
        });
        const thread = threadId
            ? await get_communication_thread(orgId, threadId)
            : await get_thread_for_candidate(orgId, candidate.id);
        return {
            thread: thread ?? undefined,
            note: {
                id: note.id,
                text: note.text,
                authorName: note.author,
                createdAt: note.created_at,
                mentions: note.mentions,
            },
        };
    }

    // Reply mode: mentions apply to internal notes only — ignored here.
    try {
        await assert_candidate_contactable(candidate.id, orgId);
    } catch (error) {
        return { error: error instanceof Error ? error.message : String(error) };
    }
    if (!is_valid_email_address(candidate.email)) {
        return { error: `${candidate.name} has no valid email address on file` };
    }

    const { get_org_profile } = await import("@/server/email/org-mailer");
    const org = await get_org_profile(orgId).catch(() => null);
    const vars = {
        candidateName: candidate.name,
        jobTitle: candidate.latestJobTitle,
        companyName: org?.name ?? "Talent Team",
    };
    const subject = substitute_manual_placeholders(
        data.subject?.trim() || "Message from your hiring team",
        vars,
    );
    const body = substitute_manual_placeholders(text, vars);

    const result = await send_org_email({
        orgId,
        to: candidate.email,
        toName: candidate.name,
        subject,
        text: body,
        type: "manual",
        candidateId: candidate.id,
        threadCandidateId: candidate.id,
        applicationId: candidate.latestApplicationId,
        templateId: data.templateId,
        sentBy: userId,
        authorName,
        authorAvatar: author?.image_url ?? undefined,
    });

    if (!result.success) {
        return { error: result.error ?? "Email failed to send" };
    }

    // A team reply clears the thread's unread state.
    if (result.threadId) {
        await Thread.updateOne({ _id: result.threadId }, { $set: { unread_count: 0 } }).catch(() => undefined);
    }
    const thread = result.threadId
        ? await get_communication_thread(orgId, result.threadId)
        : undefined;
    return { thread: thread ?? undefined };
}

async function get_thread_for_candidate(orgId: string, candidateId: number): Promise<ThreadItem | null> {
    const thread = await Thread.findOne({ organization_id: orgId, candidate_id: candidateId })
        .sort({ last_timestamp: -1 })
        .lean<Record<string, unknown>>();
    if (!thread) return null;
    const [item] = await load_thread_items([thread]);
    return item ?? null;
}

// ── Unified communication timeline ────────────────────────────────────────

export type TimelineEntry = {
    id: string;
    channel: "Email" | "SMS" | "WhatsApp" | "Internal Note";
    direction: "outbound" | "internal";
    subject?: string;
    text: string;
    status?: string;
    error?: string;
    authorName: string;
    to?: string;
    createdAt: string;
    applicationId?: number;
    mentions?: { userId: string; name: string }[];
    templateContentSid?: string;
    templateVariables?: Record<string, string>;
};

async function resolve_author_names(userIds: (string | null | undefined)[]): Promise<Map<string, string>> {
    const ids = [...new Set(userIds.filter((id): id is string => !!id))];
    if (ids.length === 0) return new Map();
    const rows = await db
        .select({ id: users_table.id, name: users_table.name })
        .from(users_table)
        .where(inArray(users_table.id, ids));
    return new Map(rows.map((r) => [r.id, r.name]));
}

function sort_and_cap(entries: TimelineEntry[], limit: number): TimelineEntry[] {
    return entries
        .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
        .slice(0, limit);
}

async function email_entries(filter: Record<string, unknown>, limit: number): Promise<TimelineEntry[]> {
    const logs = await CommunicationLog.find(filter)
        .sort({ createdAt: -1 })
        .limit(limit)
        .lean<LeanLog[]>();
    return logs.map((log) => {
        const dto = to_communication_log_dto(log);
        return {
            id: `email:${dto.id}`,
            channel: dto.channel === "Internal Note" ? "Internal Note" : "Email",
            direction: dto.channel === "Internal Note" ? "internal" : "outbound",
            subject: dto.subject,
            text: dto.text,
            status: dto.status,
            error: dto.error,
            authorName: dto.authorName,
            to: dto.to,
            createdAt: dto.createdAt,
            applicationId: dto.applicationId,
            mentions: dto.mentions,
        } satisfies TimelineEntry;
    });
}

async function note_entries(noteIds: string[], limit: number): Promise<TimelineEntry[]> {
    const notes = await Note.find({ note_id: { $in: noteIds } })
        .sort({ created_at: -1 })
        .limit(limit)
        .lean<Record<string, unknown>[]>();
    return notes.map((n) => ({
        id: `note:${String(n._id)}`,
        channel: "Internal Note" as const,
        direction: "internal" as const,
        text: String(n.text ?? ""),
        authorName: String(n.author ?? "Team member"),
        createdAt: n.created_at ? new Date(n.created_at as Date).toISOString() : new Date(0).toISOString(),
        mentions: Array.isArray(n.mentions)
            ? (n.mentions as { userId: string; name: string }[])
            : [],
    }));
}

async function sms_entries(
    rows: (typeof sms_messages.$inferSelect)[],
    names: Map<string, string>,
): Promise<TimelineEntry[]> {
    return rows.map((row) => ({
        id: `sms:${row.id}`,
        channel: "SMS" as const,
        direction: "outbound" as const,
        text: row.body,
        status: row.status ?? undefined,
        error: row.error_message ?? undefined,
        authorName: row.sent_by ? (names.get(row.sent_by) ?? "Team member") : "Automation",
        to: row.to_phone,
        createdAt: row.created_at ? row.created_at.toISOString() : new Date(0).toISOString(),
        applicationId: row.application_id,
    }));
}

async function whatsapp_entries(
    rows: (typeof whatsapp_messages.$inferSelect)[],
    names: Map<string, string>,
): Promise<TimelineEntry[]> {
    return rows.map((row) => ({
        id: `whatsapp:${row.id}`,
        channel: "WhatsApp" as const,
        direction: "outbound" as const,
        text: `WhatsApp template ${row.template_content_sid}`,
        status: row.status ?? undefined,
        error: row.error_message ?? undefined,
        authorName: row.sent_by ? (names.get(row.sent_by) ?? "Team member") : "Automation",
        to: row.to_phone,
        createdAt: row.created_at ? row.created_at.toISOString() : new Date(0).toISOString(),
        applicationId: row.application_id,
        templateContentSid: row.template_content_sid,
        templateVariables: (row.template_variables ?? {}) as Record<string, string>,
    }));
}

/**
 * Everything said to/about a candidate, newest first: emails (by
 * candidateId log linkage), internal notes (candidate note key),
 * WhatsApp and SMS rows (by candidate_id). The caller must have
 * verified the candidate belongs to the org.
 */
export async function get_candidate_communication_timeline(
    orgId: string,
    candidateId: number,
    options: { limit?: number } = {},
): Promise<TimelineEntry[]> {
    await mongodb();
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);

    const [emails, notes, smsRows, whatsappRows] = await Promise.all([
        email_entries({ organizationId: orgId, candidateId }, limit),
        note_entries([`candidate_${candidateId}`, `canditates_${candidateId}`], limit),
        db
            .select()
            .from(sms_messages)
            .where(and(eq(sms_messages.candidate_id, candidateId), eq(sms_messages.organization, orgId)))
            .orderBy(desc(sms_messages.created_at))
            .limit(limit),
        db
            .select()
            .from(whatsapp_messages)
            .where(and(eq(whatsapp_messages.candidate_id, candidateId), eq(whatsapp_messages.organization, orgId)))
            .orderBy(desc(whatsapp_messages.created_at))
            .limit(limit),
    ]);
    const names = await resolve_author_names([
        ...smsRows.map((r) => r.sent_by),
        ...whatsappRows.map((r) => r.sent_by),
    ]);
    return sort_and_cap(
        [...emails, ...notes, ...(await sms_entries(smsRows, names)), ...(await whatsapp_entries(whatsappRows, names))],
        limit,
    );
}

/**
 * The same timeline scoped to one application: records actually
 * linked to it (emails stamped with applicationId, application-key
 * notes, WhatsApp/SMS by application_id). Candidate-level mail with
 * no application stamp is NOT guessed into an application.
 */
export async function get_application_communication_timeline(
    orgId: string,
    applicationId: number,
    options: { limit?: number } = {},
): Promise<TimelineEntry[]> {
    await mongodb();
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 200);

    const [emails, notes, smsRows, whatsappRows] = await Promise.all([
        email_entries({ organizationId: orgId, applicationId }, limit),
        note_entries([`application_${applicationId}`], limit),
        db
            .select()
            .from(sms_messages)
            .where(and(eq(sms_messages.application_id, applicationId), eq(sms_messages.organization, orgId)))
            .orderBy(desc(sms_messages.created_at))
            .limit(limit),
        db
            .select()
            .from(whatsapp_messages)
            .where(and(eq(whatsapp_messages.application_id, applicationId), eq(whatsapp_messages.organization, orgId)))
            .orderBy(desc(whatsapp_messages.created_at))
            .limit(limit),
    ]);
    const names = await resolve_author_names([
        ...smsRows.map((r) => r.sent_by),
        ...whatsappRows.map((r) => r.sent_by),
    ]);
    const noteEntries = notes.map((n) => ({ ...n, applicationId }));
    return sort_and_cap(
        [...emails, ...noteEntries, ...(await sms_entries(smsRows, names)), ...(await whatsapp_entries(whatsappRows, names))],
        limit,
    );
}
