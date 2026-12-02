// Worker-safe candidate Thread upserts. Deliberately NOT "use server":
// the org mailer and note-core run in the BullMQ worker (no Clerk
// session), so the org always arrives as an explicit argument from a
// caller that already proved it.
//
// One thread per (organization_id, candidate_id) going forward: every
// writer upserts by that pair instead of creating, so the legacy
// duplicate threads stop growing (there is deliberately no unique
// index — duplicates may already exist in old data).

import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { applications, candidates, job_listings } from "@/drizzle/schema";
import mongodb from "@/lib/mongodb";
import Thread from "@/models/threads";

/** Inbox preview line: the subject when there is one, else the text head. */
export function thread_last_message(subject: string | undefined, text: string): string {
    const fromSubject = subject?.trim();
    if (fromSubject) return fromSubject;
    return text.trim().slice(0, 120);
}

export type CandidateThreadFacts = {
    candidateName: string;
    candidateEmail: string;
    candidateRole: string;
    candidateStatus: string;
};

/**
 * DB-resolved display facts for a candidate's thread: name/email/status
 * from the candidate row, role from the job title of their most recent
 * application ("Candidate" when they have none). Falls back to the
 * caller's name/email only when the candidate row cannot be loaded.
 */
export async function resolve_candidate_thread_facts(
    orgId: string,
    candidateId: number,
    fallback?: { name?: string; email?: string },
): Promise<CandidateThreadFacts> {
    try {
        const [candidate] = await db
            .select({
                name: candidates.name,
                email: candidates.email,
                status: candidates.status,
            })
            .from(candidates)
            .where(
                and(
                    eq(candidates.id, candidateId),
                    eq(candidates.organization, orgId),
                    isNull(candidates.deleted_at),
                ),
            )
            .limit(1);

        let candidateRole = "Candidate";
        if (candidate) {
            const [latest] = await db
                .select({ jobName: job_listings.name })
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
            if (latest?.jobName) candidateRole = latest.jobName;
        }

        return {
            candidateName: candidate?.name ?? fallback?.name ?? "Unknown Candidate",
            candidateEmail: candidate?.email ?? fallback?.email ?? "",
            candidateRole,
            candidateStatus: candidate?.status ?? "ACTIVE",
        };
    } catch (error) {
        console.warn("[thread] Could not resolve candidate thread facts", error);
        return {
            candidateName: fallback?.name ?? "Unknown Candidate",
            candidateEmail: fallback?.email ?? "",
            candidateRole: "Candidate",
            candidateStatus: "ACTIVE",
        };
    }
}

/**
 * Upsert the candidate's thread and attach a message and/or note.
 * All required Thread fields are set on insert (from DB-resolved
 * facts); the display fields are refreshed on update too so a renamed
 * candidate or a new application is reflected in the inbox.
 * Returns the thread id, or undefined when the upsert failed (callers
 * treat the thread as a view — the CommunicationLog/Note record is
 * the audit trail and already exists).
 */
export async function upsert_candidate_thread(input: {
    orgId: string;
    candidateId: number;
    lastMessage: string;
    messageId?: string;
    noteId?: string;
    fallbackName?: string;
    fallbackEmail?: string;
    clearUnread?: boolean;
}): Promise<string | undefined> {
    await mongodb();
    const facts = await resolve_candidate_thread_facts(input.orgId, input.candidateId, {
        name: input.fallbackName,
        email: input.fallbackEmail,
    });

    const push: Record<string, string> = {};
    if (input.messageId) push.messages = input.messageId;
    if (input.noteId) push.notes = input.noteId;

    const thread = await Thread.findOneAndUpdate(
        { organization_id: input.orgId, candidate_id: input.candidateId },
        {
            ...(Object.keys(push).length > 0 ? { $push: push } : {}),
            $set: {
                candidate_name: facts.candidateName,
                candidate_email: facts.candidateEmail,
                candidate_role: facts.candidateRole,
                candidate_status: facts.candidateStatus,
                last_message: input.lastMessage,
                last_timestamp: new Date(),
                ...(input.clearUnread ? { unread_count: 0 } : {}),
            },
            $setOnInsert: {
                organization_id: input.orgId,
                candidate_id: input.candidateId,
                candidate_avatar: "",
                unread_count: 0,
                starred: false,
            },
        },
        { upsert: true, new: true },
    );
    return thread?._id ? String(thread._id) : undefined;
}
