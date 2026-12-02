import React from "react";
import CommunicationPageClient from "./_components/communication-page-client";
import {
    fetchCommunicationPageData,
    get_email_sending_status,
    type EmailSendingStatus,
} from "@/server/actions/communication-actions";
import { AlertCircle, Mail, ShieldCheck } from "lucide-react";
import { auth } from "@clerk/nextjs/server";
import { eq } from "drizzle-orm";
import { db } from "@/drizzle/db";
import { organization, users_table } from "@/drizzle/schema";
import { hasPermission } from "@/server/permissions";

const STATUS_BADGE: Record<
    EmailSendingStatus,
    { label: string; className: string; icon: "ok" | "warn" }
> = {
    resend: {
        label: "Sending via Resend",
        className: "bg-card border-border text-foreground",
        icon: "ok",
    },
    platform: {
        label: "Sending via platform email",
        className: "bg-card border-border text-foreground",
        icon: "ok",
    },
    broken: {
        label: "Resend key needs reconnecting — email will not send",
        className: "bg-amber-50 border-amber-200 text-amber-800",
        icon: "warn",
    },
    unconfigured: {
        label: "Email not configured",
        className: "bg-amber-50 border-amber-200 text-amber-800",
        icon: "warn",
    },
};

const CommunicationPage = async ({
    searchParams,
}: {
    searchParams: Promise<{ tab?: string; compose?: string }>;
}) => {
    const { orgId, userId } = await auth();
    const params = await searchParams;
    const composeCandidateId = params.compose ? Number(params.compose) : null;

    // No session org (e.g. signed-out render): render the shell with
    // empty data instead of calling org-scoped actions that would throw.
    const empty = {
        templates: [],
        systemTemplates: [],
        threads: [],
        nextCursor: null,
        candidates: [],
        members: [],
    };
    const [data, sendingStatus, canSend, currentUser, orgRow] = orgId
        ? await Promise.all([
              fetchCommunicationPageData(),
              get_email_sending_status(),
              hasPermission("communication:send"),
              userId
                  ? db
                        .select({ name: users_table.name })
                        .from(users_table)
                        .where(eq(users_table.id, userId))
                        .limit(1)
                  : Promise.resolve([]),
              db
                  .select({ name: organization.name })
                  .from(organization)
                  .where(eq(organization.clerk_id, orgId))
                  .limit(1),
          ])
        : [empty, "unconfigured" as EmailSendingStatus, false, [], []];

    const badge = STATUS_BADGE[sendingStatus];

    return (
        <div className="container mx-auto py-6 px-4 overflow-auto">
            <div className="max-w-7xl mx-auto">
                {/* Page Header Bar */}
                <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
                    <div>
                        <h1 className="text-3xl font-bold text-foreground tracking-widder uppercase">Candidate Communications</h1>
                        <p className="text-xs text-muted-foreground font-medium mt-1">
                            Outbound email history, templates, and internal team notes. Candidate replies arrive
                            in your own mailbox via reply-to — they are not received here.
                        </p>
                    </div>

                    {/* Sending status, derived server-side from the org's
                        Resend plugin state and the platform key. */}
                    <div className="flex items-center gap-3">
                        <div className={`flex items-center gap-2 px-3.5 py-1.5 border rounded-2xl text-xs font-bold shadow-sm ${badge.className}`}>
                            {badge.icon === "ok" ? (
                                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                            ) : (
                                <AlertCircle className="w-4 h-4" />
                            )}
                            <span>{badge.label}</span>
                            <Mail className="w-3.5 h-3.5 opacity-50" aria-hidden />
                        </div>
                    </div>
                </div>

                <CommunicationPageClient
                    templates={data.templates}
                    systemTemplates={data.systemTemplates}
                    logs={data.threads}
                    nextCursor={data.nextCursor}
                    candidates={data.candidates}
                    users={data.members}
                    canSend={canSend}
                    currentUserName={currentUser[0]?.name ?? null}
                    companyName={orgRow[0]?.name ?? null}
                    composeCandidateId={
                        composeCandidateId != null && Number.isFinite(composeCandidateId)
                            ? composeCandidateId
                            : null
                    }
                />
            </div>
        </div>
    );
};

export default CommunicationPage;
