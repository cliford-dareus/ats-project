"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
    Mail,
    Search,
    CheckCircle2,
    AlertCircle,
    Inbox,
    Star,
    Tag,
    Briefcase,
    User,
    Send,
    Loader2,
    Sparkles,
} from "lucide-react";
import { applyPlaceholders, cn } from "@/lib/utils";
import { time_ago } from "@/lib/activity-labels";
import { EmailTemplateDTO, MessageItem, ThreadItem, ThreadNoteItem } from "@/types";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
    get_more_communication_threads_action,
    sendManualEmailAction,
    toggle_thread_star_action,
} from "@/server/actions/communication-actions";
import {
    MentionTextarea,
    type MentionRef,
    type MentionUser,
} from "@/components/mentions-text-area";
import { useHasPermission } from "@/lib/use-permission";

type Props = {
    logs: ThreadItem[];
    nextCursor: string | null;
    templates: EmailTemplateDTO[];
    systemTemplates: {
        name: string;
        body: string;
        subject: string;
        templateId: string;
        isSystem?: boolean;
    }[];
    users: MentionUser[];
    currentUserName: string | null;
    companyName: string | null;
    pendingSelectThreadId: string | null;
    onPendingSelectConsumed: () => void;
};

type FeedItem =
    | { kind: "message"; at: string; message: MessageItem }
    | { kind: "note"; at: string; note: ThreadNoteItem };

const initials_of = (name: string): string =>
    name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((part) => part[0]!.toUpperCase())
        .join("") || "?";

const format_absolute = (iso: string): string => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleString();
};

const format_relative = (iso: string): string => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "" : time_ago(date);
};

/** "Re: X" for the last outbound email subject, without doubling "Re:". */
const reply_subject_for = (thread: ThreadItem | undefined): string => {
    if (!thread) return "";
    const lastEmail = [...thread.messages]
        .reverse()
        .find((m) => m.channel === "Email" && m.subject?.trim());
    if (!lastEmail?.subject) return "";
    const subject = lastEmail.subject.trim();
    return /^re:/i.test(subject) ? subject : `Re: ${subject}`;
};

const CommunicationInbox = ({
    logs,
    nextCursor: initialCursor,
    templates,
    systemTemplates,
    users,
    currentUserName,
    companyName,
    pendingSelectThreadId,
    onPendingSelectConsumed,
}: Props) => {
    const hasPermission = useHasPermission();
    const canSend = hasPermission("communication:send");
    // Local, mutable copy of the threads so we can do optimistic updates.
    // Re-syncs whenever the parent gives us a fresh `logs` prop (e.g. after a refetch).
    const [threads, setThreads] = useState<ThreadItem[]>(logs);
    const [cursor, setCursor] = useState<string | null>(initialCursor);
    const [loadingMore, setLoadingMore] = useState(false);
    useEffect(() => {
        setThreads(logs);
        setCursor(initialCursor);
    }, [logs, initialCursor]);

    const [messageText, setMessageText] = useState('');
    const [subject, setSubject] = useState('');
    const [mentions, setMentions] = useState<MentionRef[]>([]);

    const [activeThreadId, setActiveThreadId] = useState<string>(logs[0]?._id || '');
    const [filterFolder, setFilterFolder] = useState<'all' | 'starred'>('all');
    const [searchQuery, setSearchQuery] = useState('');

    const [composerMode, setComposerMode] = useState<'reply' | 'internal'>('reply');
    const [selectedTemplate, setSelectedTemplate] = useState<string>('');

    const [isSending, setIsSending] = useState(false);
    const [deliveryStatus, setDeliveryStatus] = useState<string | null>(null);
    const [sendError, setSendError] = useState<string | null>(null);
    const [actionError, setActionError] = useState<string | null>(null);
    const deliveryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
    const [isGeneratingAi, setIsGeneratingAi] = useState(false);


    // Templates for the reply composer: DB rows only. Seeded system
    // rows are in `templates` (isSystem); the constants list is the
    // pre-seed fallback so the picker is never empty.
    const allTemplates = useMemo(() => {
        const dbSystemIds = new Set(
            templates.filter((t) => t.isSystem).map((t) => t.templateId),
        );
        const fromDb = templates.map((t) => ({
            key: `db:${t._id}`,
            label: t.isSystem ? `${t.name} (system)` : t.name,
            subject: t.subject,
            body: t.body,
            templateId: t.templateId,
        }));
        const fromConstants = systemTemplates
            .filter((t) => !dbSystemIds.has(t.templateId))
            .map((t) => ({
                key: `system:${t.templateId}`,
                label: `${t.name} (system)`,
                subject: t.subject,
                body: t.body,
                templateId: t.templateId,
            }));
        return [...fromDb, ...fromConstants];
    }, [templates, systemTemplates]);

    // Active Selected Thread
    const activeThread = useMemo(() => {
        return threads.find(t => t._id === activeThreadId);
    }, [threads, activeThreadId]);

    // Filtered threads list (client-side over the loaded pages)
    const filteredThreads = useMemo(() => {
        const query = searchQuery.trim().toLowerCase();
        return threads.filter(t => {
            if (query) {
                const matchesSearch =
                    t.candidate_name.toLowerCase().includes(query) ||
                    t.candidate_email.toLowerCase().includes(query) ||
                    t.candidate_role.toLowerCase().includes(query) ||
                    t.last_message.toLowerCase().includes(query);
                if (!matchesSearch) return false;
            }
            if (filterFolder === 'starred') return t.starred;
            return true;
        });
    }, [threads, searchQuery, filterFolder]);

    // Selection sync: keep the selection while it is in the filtered
    // list; otherwise fall back to the first filtered thread (or the
    // empty pane when nothing matches).
    useEffect(() => {
        if (pendingSelectThreadId) return;
        if (filteredThreads.length === 0) return;
        if (!filteredThreads.some(t => t._id === activeThreadId)) {
            setActiveThreadId(filteredThreads[0]!._id);
        }
    }, [filteredThreads, activeThreadId, pendingSelectThreadId]);

    // After composing, select the new thread once the refresh lands it.
    useEffect(() => {
        if (!pendingSelectThreadId) return;
        const found = threads.find(t => t._id === pendingSelectThreadId);
        if (found) {
            setFilterFolder('all');
            setSearchQuery('');
            setActiveThreadId(found._id);
            onPendingSelectConsumed();
        }
    }, [pendingSelectThreadId, threads, onPendingSelectConsumed]);

    // Prefill the reply subject when switching threads.
    useEffect(() => {
        setSubject(reply_subject_for(activeThread));
        setSelectedTemplate('');
        setSendError(null);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [activeThreadId]);

    // Merged feed: messages + candidate notes, chronological. Legacy
    // internal-note log entries already sit in `messages`.
    const feed = useMemo<FeedItem[]>(() => {
        if (!activeThread) return [];
        const items: FeedItem[] = [
            ...activeThread.messages.map((message): FeedItem => ({
                kind: "message",
                at: message.createdAt,
                message,
            })),
            ...(activeThread.notes ?? []).map((note): FeedItem => ({
                kind: "note",
                at: note.created_at,
                note,
            })),
        ];
        return items.sort((a, b) => a.at.localeCompare(b.at));
    }, [activeThread]);

    // Apply Template: subject + body, with the same variables the
    // server substitutes at send time filled in for preview/editing.
    const handleApplyTemplate = (templateId: string) => {
        setSelectedTemplate(templateId);
        const tmpl = allTemplates.find(t => t.templateId === templateId);
        if (tmpl && activeThread) {
            const vars = {
                candidateName: activeThread.candidate_name,
                jobTitle: activeThread.candidate_role,
                companyName: companyName ?? undefined,
            };
            setSubject(applyPlaceholders(tmpl.subject, vars));
            setMessageText(applyPlaceholders(tmpl.body, vars));
        }
    };

    const handleToggleStar = async (threadId: string, nextStarred: boolean) => {
        setActionError(null);
        setThreads(prev => prev.map(t => t._id === threadId ? { ...t, starred: nextStarred } : t));
        try {
            await toggle_thread_star_action(threadId, nextStarred);
        } catch (err) {
            setThreads(prev => prev.map(t => t._id === threadId ? { ...t, starred: !nextStarred } : t));
            setActionError((err as Error)?.message || 'Could not update the star. Please try again.');
        }
    };

    const handleLoadMore = async () => {
        if (!cursor || loadingMore) return;
        setLoadingMore(true);
        setActionError(null);
        try {
            const page = await get_more_communication_threads_action(cursor);
            setThreads(prev => {
                const seen = new Set(prev.map(t => t._id));
                return [...prev, ...page.threads.filter(t => !seen.has(t._id))];
            });
            setCursor(page.nextCursor);
        } catch (err) {
            setActionError((err as Error)?.message || 'Could not load more conversations.');
        } finally {
            setLoadingMore(false);
        }
    };

    const handleSendMessage = async (e: React.FormEvent) => {
        e.preventDefault();

        const text = messageText.trim();
        if (!text || !activeThread || isSending) return;
        if (composerMode === 'reply' && !subject.trim()) {
            setSendError('Add a subject line before sending.');
            return;
        }

        setIsSending(true);
        setSendError(null);
        setDeliveryStatus(null);

        const threadId = activeThread._id;
        const authorName = currentUserName ?? 'You';
        const tempId = `temp-${Date.now()}`;

        // Optimistic entry: a note in internal mode, a message in reply mode.
        if (composerMode === 'internal') {
            const optimisticNote: ThreadNoteItem = {
                _id: tempId,
                text,
                author: authorName,
                created_at: new Date().toISOString(),
                mentions: mentions.map(m => ({ userId: m.userId, name: m.name, username: m.username ?? undefined })),
            };
            setThreads(prev => prev.map(t => t._id === threadId
                ? { ...t, notes: [...(t.notes ?? []), optimisticNote], last_message: text, last_timestamp: optimisticNote.created_at }
                : t
            ));
        } else {
            const optimisticMessage: MessageItem = {
                _id: tempId,
                text,
                authorName,
                sender: 'recruiter',
                channel: 'Email',
                timestamp: new Date().toISOString(),
                createdAt: new Date().toISOString(),
                subject: subject.trim(),
                status: 'pending',
            };
            setThreads(prev => prev.map(t => t._id === threadId
                ? { ...t, messages: [...t.messages, optimisticMessage], last_message: text, last_timestamp: optimisticMessage.createdAt }
                : t
            ));
        }

        setMessageText('');
        setMentions([]);

        try {
            const result = await sendManualEmailAction({
                body: text,
                threadId: threadId,
                mode: composerMode,
                subject: composerMode === 'reply' ? subject.trim() : 'Internal Note',
                templateId: composerMode === 'reply' && selectedTemplate ? selectedTemplate : undefined,
                mentions: composerMode === 'internal' ? mentions : [],
            });

            // Replace the optimistic entry with the server's thread
            // (real delivery status, persisted note) when returned.
            if (result.thread) {
                const serverThread = result.thread;
                setThreads(prev => prev.map(t => t._id === threadId ? serverThread : t));
            } else if (result.note) {
                const note = result.note;
                setThreads(prev => prev.map(t => t._id === threadId
                    ? {
                        ...t,
                        notes: [
                            ...(t.notes ?? []).filter(n => n._id !== tempId),
                            {
                                _id: note.id,
                                text: note.text,
                                author: note.authorName,
                                created_at: note.createdAt,
                                mentions: note.mentions,
                            },
                        ],
                    }
                    : t
                ));
            } else {
                setThreads(prev => prev.map(t => t._id === threadId
                    ? { ...t, messages: t.messages.map(m => m._id === tempId ? { ...m, status: 'sent' as const } : m) }
                    : t
                ));
            }

            setDeliveryStatus(
                composerMode === 'reply'
                    ? `Email sent to ${activeThread.candidate_name}`
                    : 'Internal note posted'
            );
            if (deliveryTimer.current) clearTimeout(deliveryTimer.current);
            deliveryTimer.current = setTimeout(() => setDeliveryStatus(null), 4000);
        } catch (err) {
            // Roll back the optimistic entry and give the user their draft back.
            setThreads(prev => prev.map(t => t._id === threadId
                ? {
                    ...t,
                    messages: t.messages.filter(m => m._id !== tempId),
                    notes: (t.notes ?? []).filter(n => n._id !== tempId),
                }
                : t
            ));
            setMessageText(text);
            if (composerMode === 'internal') setMentions(mentions);
            setSendError((err as Error)?.message || 'Something went wrong sending your message.');
        } finally {
            setIsSending(false);
        }
    };

    const renderDeliveryBadge = (msg: MessageItem) => {
        if (msg.channel !== 'Email') return null;
        if (msg.status === 'failed') {
            return (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-wider font-extrabold bg-red-100 text-red-800">
                    Failed
                </span>
            );
        }
        if (msg.status === 'pending') {
            return (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-wider font-extrabold bg-amber-100 text-amber-800">
                    Not sent yet
                </span>
            );
        }
        if (msg.status === 'sent') {
            return (
                <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-wider font-extrabold bg-emerald-100 text-emerald-800">
                    Sent
                </span>
            );
        }
        return null;
    };

    const renderNoteCard = (key: string, author: string, text: string, at: string, noteMentions?: { userId: string; name: string }[]) => (
        <div
            key={key}
            className="p-5 rounded-2xl border transition-all space-y-2 max-w-2xl bg-amber-50/80 border-amber-200 mx-auto w-full text-amber-950"
        >
            <div className="flex items-center justify-between text-xs font-bold">
                <div className="flex items-center gap-2">
                    <Tag className="w-3.5 h-3.5 text-amber-600" />
                    <span className="text-amber-900">{author}</span>
                    <span className="px-2 py-0.5 rounded-full text-[9px] uppercase tracking-wider font-extrabold bg-amber-200 text-amber-800">
                        Internal Note
                    </span>
                </div>
                <span className="text-muted-foreground font-normal" title={format_absolute(at)}>
                    {format_relative(at)}
                </span>
            </div>
            <p className="text-xs leading-relaxed whitespace-pre-wrap font-medium text-amber-900">
                {text}
            </p>
            {noteMentions && noteMentions.length > 0 && (
                <div className="flex flex-wrap gap-1">
                    {noteMentions.map((m) => (
                        <span key={m.userId} className="bg-amber-200/70 text-amber-900 px-1.5 py-0.5 rounded text-[10px] font-bold">
                            @{m.name}
                        </span>
                    ))}
                </div>
            )}
        </div>
    );

    const handleGenerateAiReply = async () => {
        if (!activeThread) return;
        setIsGeneratingAi(true);

        try {
            const prompt = `Act as an expert, warm, professional recruiter. Draft a candidate response email based on this conversation history:

              Candidate Name: ${activeThread.candidate_name}
              Applied Role: ${activeThread.candidate_role}
              Pipeline Stage: ${activeThread.candidate_status}
              Last Message from Candidate: "${activeThread.last_message}"
    
              Write a tailored, professional response confirming next steps and answering their message naturally.`;

            const res = await fetch("/api/apliko-ai/generate-text", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    prompt,
                    systemInstruction: "You are an expert, warm, professional recruiter writing clear candidate correspondence."
                })
            });

            const data = await res.json();
            if (data.text) {
                setMessageText(data.text.trim());
            }
        } catch (err) {
            console.error("AI Email Generation Error:", err);
            setMessageText(`Hi ${activeThread.candidate_name},\n\nThank you for your response regarding the ${activeThread.candidate_role} role. We are excited about your candidacy and will be in touch shortly with confirmed next steps.\n\nBest regards,\nHiring Team`);
        } finally {
            setIsGeneratingAi(false);
        }
    };
    
    return (
        <div className="bg-card rounded-2xl border border-border shadow-sm overflow-hidden grid grid-cols-1 grid-rows-1 lg:grid-cols-12 min-h-[700px] h-[calc(100vh_-_235px)]">
            {/* LEFT COLUMN: Threads List & Folder Filters (4 Cols) */}
            <div className="lg:col-span-4 border-r border-border flex flex-col bg-muted/40">

                {/* Search & Folder Controls */}
                <div className="p-4 border-b border-border space-y-3 bg-card">

                    {/* Search Input */}
                    <div className="relative">
                        <Search className="w-4 h-4 absolute left-3.5 top-1/2 -translate-y-1/2 text-muted-foreground" />
                        <input
                            type="text"
                            placeholder="Search loaded conversations…"
                            value={searchQuery}
                            onChange={(e) => setSearchQuery(e.target.value)}
                            className="w-full pl-10 pr-4 py-2 bg-muted border border-border rounded-2xl text-xs font-medium focus:outline-none focus:ring-2 focus:ring-brand-500/20 focus:border-brand-500"
                        />
                    </div>

                    {/* Folder Filters */}
                    <div className="flex items-center justify-between gap-1">
                        {[
                            { id: 'all', label: 'All', icon: Inbox },
                            { id: 'starred', label: 'Starred', icon: Star },
                        ].map((folder) => {
                            const Icon = folder.icon;
                            const isActive = filterFolder === folder.id;
                            return (
                                <button
                                    key={folder.id}
                                    onClick={() => setFilterFolder(folder.id as 'all' | 'starred')}
                                    className={cn(
                                        "flex-1 py-1.5 px-2 rounded-xl text-[11px] font-bold transition-all flex items-center justify-center gap-1",
                                        isActive
                                            ? "bg-foreground text-background shadow-sm"
                                            : "text-muted-foreground hover:text-foreground hover:bg-muted"
                                    )}
                                >
                                    <Icon className="w-3 h-3" />
                                    {folder.label}
                                </button>
                            );
                        })}
                    </div>
                </div>

                {/* Threads Stream List */}
                <div className="flex-1 overflow-y-auto divide-y divide-border">
                    {filteredThreads.length > 0 ? (
                        filteredThreads.map((thread) => {
                            const isSelected = thread._id === activeThread?._id;
                            return (
                                <div
                                    key={thread._id}
                                    onClick={() => setActiveThreadId(thread._id)}
                                    className={cn(
                                        "p-4 cursor-pointer transition-colors relative group flex items-start gap-3",
                                        isSelected
                                            ? "bg-teal-100 border-l-4 border-primary text-primary"
                                            : "hover:bg-muted/60 bg-card"
                                    )}
                                >
                                    <Avatar>
                                        <AvatarImage
                                            src={thread.candidate_avatar}
                                            alt={thread.candidate_name}
                                            className="w-10 h-10 rounded-2xl object-cover ring-2 ring-border flex-shrink-0"
                                            referrerPolicy="no-referrer" />
                                        <AvatarFallback>{initials_of(thread.candidate_name)}</AvatarFallback>
                                    </Avatar>

                                    <div className="flex-1 min-w-0 space-y-1">
                                        <div className="flex items-center justify-between">
                                            <h4 className={cn("text-xs font-bold truncate", isSelected ? "text-primary" : "text-foreground")}>
                                                {thread.candidate_name}
                                            </h4>
                                            <span
                                                className="text-[10px] text-muted-foreground font-medium flex-shrink-0"
                                                title={format_absolute(thread.last_timestamp)}
                                            >
                                                {format_relative(thread.last_timestamp)}
                                            </span>
                                        </div>

                                        <p className="text-[11px] font-semibold text-primary truncate">
                                            {thread.candidate_role}
                                        </p>

                                        <p className="text-xs text-muted-foreground truncate font-normal">
                                            {thread.last_message}
                                        </p>

                                        <div className="flex items-center justify-between pt-1">
                                            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-muted text-muted-foreground border border-border/60">
                                                {thread.candidate_status}
                                            </span>

                                            <button
                                                type="button"
                                                aria-label={thread.starred ? `Unstar conversation with ${thread.candidate_name}` : `Star conversation with ${thread.candidate_name}`}
                                                aria-pressed={thread.starred}
                                                onClick={(e) => {
                                                    e.stopPropagation();
                                                    void handleToggleStar(thread._id, !thread.starred);
                                                }}
                                                className="text-muted-foreground hover:text-amber-500 transition-colors"
                                            >
                                                <Star className={cn("w-3.5 h-3.5", thread.starred && "text-amber-500 fill-amber-500")} />
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            );
                        })
                    ) : threads.length === 0 ? (
                        <div className="p-8 text-center space-y-2">
                            <p className="text-xs font-bold text-foreground">No conversations yet</p>
                            <p className="text-xs text-muted-foreground font-medium">
                                Emails you send to candidates appear here. Use Compose to start one.
                            </p>
                        </div>
                    ) : (
                        <div className="p-8 text-center text-xs text-muted-foreground font-medium">
                            No threads match your filter.
                        </div>
                    )}
                </div>

                {cursor && (
                    <div className="p-3 border-t border-border bg-card">
                        <button
                            type="button"
                            onClick={() => void handleLoadMore()}
                            disabled={loadingMore}
                            className="w-full py-2 rounded-xl text-xs font-bold bg-muted hover:bg-muted/70 border border-border transition-colors disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                            {loadingMore && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                            Load more conversations
                        </button>
                    </div>
                )}
            </div>

            {/* MIDDLE COLUMN: Active Conversation & Reply Center (8 Cols) */}
            {activeThread ? (
                <div className="lg:col-span-8 flex-1 flex flex-col bg-card">

                    {/* Thread Header Bar */}
                    <div className="p-6 border-b border-border flex flex-wrap items-center justify-between gap-4 bg-card sticky top-0 z-10">
                        <div className="flex items-center gap-4">
                            <Avatar>
                                <AvatarImage
                                    src={activeThread.candidate_avatar}
                                    alt={activeThread.candidate_name}
                                    className="w-12 h-12 rounded-2xl object-cover ring-2 ring-border"
                                    referrerPolicy="no-referrer"
                                />
                                <AvatarFallback>{initials_of(activeThread.candidate_name)}</AvatarFallback>
                            </Avatar>
                            <div>
                                <div className="flex items-center gap-2">
                                    <h3 className="text-base font-bold text-foreground tracking-tight">{activeThread.candidate_name}</h3>
                                    <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-primary border border-primary/20 text-primary/70">
                                        {activeThread.candidate_status}
                                    </span>
                                </div>
                                <p className="text-xs text-muted-foreground font-medium flex items-center gap-2 mt-0.5">
                                    <Briefcase className="w-3.5 h-3.5 text-primary/60" />
                                    {activeThread.candidate_role} • {activeThread.candidate_email}
                                </p>
                            </div>
                        </div>

                        {/* Header Actions */}
                        <div className="flex items-center gap-2">
                            <Link
                                href={`/candidates/${activeThread.candidate_id}`}
                                className="px-3.5 py-1.5 bg-muted hover:bg-muted border border-border rounded-xl text-xs font-bold text-foreground transition-all flex items-center gap-1.5"
                            >
                                <User className="w-3.5 h-3.5 text-muted-foreground" />
                                Full Profile
                            </Link>

                            <button
                                type="button"
                                aria-label={activeThread.starred ? "Unstar this conversation" : "Star this conversation"}
                                aria-pressed={activeThread.starred}
                                onClick={() => void handleToggleStar(activeThread._id, !activeThread.starred)}
                                className="p-2 border border-border rounded-xl hover:bg-muted transition-colors"
                            >
                                <Star className={cn("w-4 h-4", activeThread.starred ? "text-amber-500 fill-amber-500" : "text-muted-foreground")} />
                            </button>
                        </div>
                    </div>

                    {actionError && (
                        <div className="mx-6 mt-4 p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-800 flex items-center gap-2" role="alert">
                            <AlertCircle className="w-4 h-4 text-red-600" />
                            {actionError}
                        </div>
                    )}

                    {/* Conversation Messages Feed */}
                    <div className="p-6 overflow-y-scroll h-[50%] space-y-4 bg-muted/30">
                        {feed.length === 0 && (
                            <p className="text-xs text-muted-foreground text-center py-8">
                                No messages or notes in this conversation yet.
                            </p>
                        )}
                        {feed.map((item) => {
                            if (item.kind === "note") {
                                return renderNoteCard(
                                    `note:${item.note._id}`,
                                    item.note.author,
                                    item.note.text,
                                    item.note.created_at,
                                    item.note.mentions,
                                );
                            }
                            const msg = item.message;
                            // Legacy internal-note log entries render as notes.
                            if (msg.sender === 'team' || msg.channel === 'Internal Note') {
                                return renderNoteCard(`msg:${msg._id}`, msg.authorName, msg.text, msg.createdAt, msg.mentions);
                            }
                            const isCandidate = msg.sender === 'candidate';
                            return (
                                <div
                                    key={msg._id}
                                    className={cn(
                                        "p-5 rounded-2xl border transition-all space-y-2 max-w-2xl",
                                        isCandidate
                                            ? "bg-card border-border mr-auto"
                                            : "bg-primary text-primary-foreground border-primary/40 ml-auto"
                                    )}
                                >
                                    <div className="flex items-center justify-between text-xs font-bold">
                                        <div className="flex items-center gap-2">
                                            <span className={isCandidate ? "text-foreground" : "text-primary-foreground"}>
                                                {msg.authorName}
                                            </span>
                                            <span className={cn(
                                                "px-2 py-0.5 rounded-full text-[9px] uppercase tracking-wider font-extrabold",
                                                isCandidate
                                                    ? "bg-muted text-muted-foreground"
                                                    : "bg-teal-500 text-white"
                                            )}>
                                                {msg.channel}
                                            </span>
                                            {renderDeliveryBadge(msg)}
                                        </div>
                                        <span
                                            className={isCandidate ? "text-muted-foreground font-normal" : "text-teal-100 font-normal"}
                                            title={format_absolute(msg.createdAt)}
                                        >
                                            {format_relative(msg.createdAt)}
                                        </span>
                                    </div>

                                    {msg.channel === 'Email' && msg.subject && (
                                        <p className={cn("text-xs font-bold", isCandidate ? "text-foreground" : "text-primary-foreground")}>
                                            {msg.subject}
                                        </p>
                                    )}

                                    <p className={cn("text-xs leading-relaxed whitespace-pre-wrap font-medium", isCandidate ? "text-foreground" : "text-primary-foreground")}>
                                        {msg.text}
                                    </p>

                                    {msg.status === 'failed' && msg.error && (
                                        <p className="text-[11px] font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg px-2 py-1">
                                            {msg.error}
                                        </p>
                                    )}
                                </div>
                            );
                        })}
                    </div>

                    {/* Composer */}
                    <div className="p-6 border-t border-border bg-card space-y-4">

                        {/* Delivery notification */}
                        {deliveryStatus && (
                            <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 flex items-center gap-2 animate-in fade-in">
                                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                                {deliveryStatus}
                            </div>
                        )}

                        {sendError && (
                            <div className="p-3 bg-red-50 border border-red-200 rounded-xl text-xs font-bold text-red-800 flex items-center gap-2" role="alert">
                                <AlertCircle className="w-4 h-4 text-red-600" />
                                {sendError}
                            </div>
                        )}

                        {/* Mode Toggle Bar */}
                        <div className="flex flex-wrap items-center justify-between gap-3">

                            {/* Reply vs Internal Note Selector */}
                            <div className="bg-muted p-1 rounded-2xl flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => setComposerMode('reply')}
                                    className={cn(
                                        "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5",
                                        composerMode === 'reply' ? "bg-card text-foreground shadow-sm" : "text-muted-foreground"
                                    )}
                                >
                                    <Mail className="w-3.5 h-3.5 text-primary" />
                                    Reply Candidate (Email)
                                </button>

                                <button
                                    type="button"
                                    onClick={() => setComposerMode('internal')}
                                    className={cn(
                                        "px-3.5 py-1.5 rounded-xl text-xs font-bold transition-all flex items-center gap-1.5",
                                        composerMode === 'internal' ? "bg-amber-100 text-amber-900 shadow-sm" : "text-muted-foreground"
                                    )}
                                >
                                    <Tag className="w-3.5 h-3.5 text-amber-700" />
                                    Internal Team Note
                                </button>
                            </div>

                            {/* Template picker (email mode only) */}
                            {composerMode === 'reply' && (
                                <div className="flex items-center gap-2">
                                    <select
                                        value={selectedTemplate}
                                        onChange={(e) => handleApplyTemplate(e.target.value)}
                                        aria-label="Insert email template"
                                        className="bg-muted border border-border rounded-xl px-3 py-1.5 text-xs font-bold text-foreground focus:outline-none cursor-pointer"
                                    >
                                        <option value="">Insert Email Template...</option>
                                        {allTemplates.map(t => (
                                            <option key={t.key} value={t.templateId}>{t.label}</option>
                                        ))}
                                    </select>

                                    {/* AI Magic Draft Button */}
                                    <button
                                        type="button"
                                        onClick={handleGenerateAiReply}
                                        disabled={isGeneratingAi}
                                        className="px-3.5 py-1.5 bg-brand-500/10 border border-brand-500/30 hover:bg-brand-500/20 text-brand-300 rounded-xl text-xs font-medium transition-colors flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                                    >
                                        {isGeneratingAi ? (
                                            <>
                                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                                <span>Drafting...</span>
                                            </>
                                        ) : (
                                            <>
                                                <Sparkles className="w-3.5 h-3.5 text-brand-400" />
                                                <span>AI Smart Draft</span>
                                            </>
                                        )}
                                    </button>
                                </div>
                            )}
                        </div>

                        {/* Form & Textarea */}
                        <form onSubmit={handleSendMessage} className="space-y-3">
                            {composerMode === 'reply' && (
                                <input
                                    type="text"
                                    value={subject}
                                    onChange={(e) => setSubject(e.target.value)}
                                    placeholder="Subject"
                                    aria-label="Email subject"
                                    className="w-full rounded-2xl px-4 py-2.5 text-xs font-medium bg-muted border border-border focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/50"
                                />
                            )}

                            {composerMode === 'internal' ? (
                                <MentionTextarea
                                    value={messageText}
                                    setValue={setMessageText}
                                    onChange={setMessageText}
                                    mentions={mentions}
                                    onMentionsChange={setMentions}
                                    users={users}
                                    placeholder="Add internal feedback or @mention hiring managers..."
                                    className="w-full rounded-2xl p-4 text-xs font-medium bg-amber-50/50 border border-amber-200 focus:ring-amber-500/20 focus:border-amber-500 text-amber-950"
                                />
                            ) : (
                                <textarea
                                    value={messageText}
                                    onChange={(e) => setMessageText(e.target.value)}
                                    placeholder={`Type your email to ${activeThread.candidate_name}...`}
                                    aria-label="Email body"
                                    rows={4}
                                    className="w-full rounded-2xl p-4 text-xs font-medium bg-muted border border-border focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary/50 resize-y"
                                />
                            )}

                            <div className="flex items-center justify-between">
                                <span className="text-[11px] text-muted-foreground font-medium">
                                    {composerMode === 'reply'
                                        ? "Variables like {{candidateName}} are filled in when sent."
                                        : "Type @ to mention a teammate. Notes are internal — candidates never see them."}
                                </span>

                                <button
                                    type="submit"
                                    disabled={!messageText.trim() || !canSend || isSending || (composerMode === 'reply' && !subject.trim())}
                                    className={cn(
                                        "px-6 py-2.5 rounded-2xl text-xs font-bold transition-all flex items-center gap-2 shadow-md disabled:opacity-40",
                                        composerMode === 'reply'
                                            ? "bg-primary text-primary-foreground shadow-primary/20"
                                            : "bg-amber-600 hover:bg-amber-700 text-white shadow-amber-500/20"
                                    )}
                                >
                                    {isSending ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
                                    {composerMode === 'reply' ? 'Send Email' : 'Post Team Note'}
                                </button>
                            </div>
                            {!canSend && (
                                <p className="text-[11px] text-muted-foreground">
                                    You have view-only access to communications.
                                </p>
                            )}
                        </form>
                    </div>
                </div>
            ) : (
                <div className="lg:col-span-8 flex items-center justify-center p-12 text-center">
                    <div className="space-y-2 max-w-sm">
                        <p className="text-sm font-bold text-foreground">
                            {threads.length === 0 ? "No conversations yet" : "No thread selected"}
                        </p>
                        <p className="text-xs text-muted-foreground">
                            {threads.length === 0
                                ? "Emails you send to candidates appear here. Use Compose to start one, or send from a candidate's profile."
                                : "No threads match your filter. Clear the search or pick another folder."}
                        </p>
                    </div>
                </div>
            )}
        </div>
    );
};

export default CommunicationInbox;
