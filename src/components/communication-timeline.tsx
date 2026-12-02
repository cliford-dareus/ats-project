"use client";

import React, { useState } from "react";
import { Mail, MessageCircle, MessageSquareText, StickyNote } from "lucide-react";
import type { TimelineEntry } from "@/server/actions/communication-actions";
import { time_ago } from "@/lib/activity-labels";
import { cn } from "@/lib/utils";

const CHANNEL_ICONS: Record<TimelineEntry["channel"], React.ReactNode> = {
    Email: <Mail className="h-4 w-4 text-blue-500" />,
    SMS: <MessageSquareText className="h-4 w-4 text-violet-500" />,
    WhatsApp: <MessageCircle className="h-4 w-4 text-emerald-600" />,
    "Internal Note": <StickyNote className="h-4 w-4 text-amber-500" />,
};

const EXCERPT_LENGTH = 280;

function status_badge(entry: TimelineEntry): { label: string; className: string } | null {
    if (!entry.status) return null;
    if (entry.channel === "Email") {
        if (entry.status === "sent") {
            return { label: "Sent", className: "bg-emerald-50 text-emerald-700 border-emerald-100" };
        }
        if (entry.status === "failed") {
            return { label: "Failed", className: "bg-red-50 text-red-700 border-red-100" };
        }
        if (entry.status === "pending") {
            return { label: "Not sent", className: "bg-amber-50 text-amber-700 border-amber-100" };
        }
        return { label: entry.status, className: "bg-muted text-muted-foreground border-border" };
    }
    // SMS / WhatsApp: Twilio's verbatim status, capitalized for display
    // only — "queued" is never relabeled as sent.
    const label = entry.status.charAt(0).toUpperCase() + entry.status.slice(1);
    if (entry.status === "delivered" || entry.status === "read") {
        return { label, className: "bg-emerald-50 text-emerald-700 border-emerald-100" };
    }
    if (entry.status === "failed" || entry.status === "undelivered") {
        return { label, className: "bg-red-50 text-red-700 border-red-100" };
    }
    if (entry.status === "queued" || entry.status === "sending" || entry.status === "sent") {
        return { label, className: "bg-blue-50 text-blue-700 border-blue-100" };
    }
    return { label, className: "bg-muted text-muted-foreground border-border" };
}

function TimelineEntryRow({ entry }: { entry: TimelineEntry }) {
    const [expanded, setExpanded] = useState(false);
    const badge = status_badge(entry);
    const isLong = entry.text.length > EXCERPT_LENGTH;
    const visibleText = isLong && !expanded ? `${entry.text.slice(0, EXCERPT_LENGTH)}…` : entry.text;
    const variables = entry.templateVariables
        ? Object.entries(entry.templateVariables).filter(([, value]) => value !== "")
        : [];

    return (
        <li className="flex gap-3 px-4 py-3">
            <div className="shrink-0 mt-0.5">{CHANNEL_ICONS[entry.channel]}</div>
            <div className="flex-1 min-w-0 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                    <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                        {entry.channel}
                    </span>
                    {badge && (
                        <span
                            className={cn(
                                "px-2 py-0.5 text-[10px] font-bold rounded-full border uppercase tracking-wider",
                                badge.className,
                            )}
                        >
                            {badge.label}
                        </span>
                    )}
                    <span
                        className="text-[11px] text-muted-foreground"
                        title={new Date(entry.createdAt).toLocaleString()}
                    >
                        {time_ago(new Date(entry.createdAt))}
                    </span>
                </div>
                {entry.subject && (
                    <p className="text-sm font-semibold leading-snug">{entry.subject}</p>
                )}
                <p className="text-sm text-foreground whitespace-pre-wrap break-words">{visibleText}</p>
                {isLong && (
                    <button
                        type="button"
                        onClick={() => setExpanded((value) => !value)}
                        className="text-xs font-bold text-primary hover:underline"
                    >
                        {expanded ? "Show less" : "Show more"}
                    </button>
                )}
                {variables.length > 0 && (
                    <ul className="text-xs text-muted-foreground space-y-0.5">
                        {variables.map(([key, value]) => (
                            <li key={key}>
                                <span className="font-mono">{`{{${key}}}`}</span>: {value}
                            </li>
                        ))}
                    </ul>
                )}
                {entry.error && (
                    <p role="alert" className="text-xs text-red-600">
                        {entry.error}
                    </p>
                )}
                <p className="text-[11px] text-muted-foreground">
                    {entry.authorName}
                    {entry.to ? <> · To {entry.to}</> : null}
                    {entry.mentions && entry.mentions.length > 0 ? (
                        <> · Mentioned {entry.mentions.map((mention) => `@${mention.name}`).join(", ")}</>
                    ) : null}
                </p>
            </div>
        </li>
    );
}

type Props = {
    /** Unified timeline entries (newest first), or null when loading failed. */
    entries: TimelineEntry[] | null;
    emptyText?: string;
};

/**
 * Shared communication history: emails, SMS, WhatsApp sends, and
 * internal notes in one newest-first list. Data comes from
 * get_candidate_timeline_action / get_application_timeline_action —
 * this component only renders it.
 */
export default function CommunicationTimeline({ entries, emptyText }: Props) {
    if (entries === null) {
        return (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                Couldn&apos;t load the communication history. Refresh the page to try again.
            </p>
        );
    }
    if (entries.length === 0) {
        return (
            <p className="px-4 py-8 text-center text-sm text-muted-foreground">
                {emptyText ??
                    "No messages yet — emails, texts, and notes for this candidate will appear here."}
            </p>
        );
    }
    return (
        <ul className="divide-y divide-border">
            {entries.map((entry) => (
                <TimelineEntryRow key={entry.id} entry={entry} />
            ))}
        </ul>
    );
}
