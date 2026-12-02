"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
    get_my_notifications_action,
    mark_notifications_read_action,
} from "@/server/actions/notification-actions";
import { NotificationKindIcon } from "@/components/notification-kind-icon";
import { time_ago } from "@/lib/activity-labels";
import { cn } from "@/lib/utils";

type NotificationItem = {
    _id: string;
    kind: string;
    title: string;
    body: string;
    link?: string;
    actor_name?: string;
    read: boolean;
    created_at: string;
};

const PAGE_SIZE = 20;

const Page = () => {
    const [items, setItems] = useState<NotificationItem[]>([]);
    const [unread, setUnread] = useState(0);
    const [total, setTotal] = useState(0);
    const [filter, setFilter] = useState<"all" | "unread">("all");
    const [loading, setLoading] = useState(true);
    const [loadingMore, setLoadingMore] = useState(false);
    const [loadError, setLoadError] = useState(false);
    const [markingAll, setMarkingAll] = useState(false);

    const fetchPage = useCallback(async (offset: number) => {
        const result = await get_my_notifications_action({ limit: PAGE_SIZE, offset });
        return result as { items: NotificationItem[]; unread: number; total: number };
    }, []);

    const loadFirstPage = useCallback(async () => {
        setLoading(true);
        try {
            const result = await fetchPage(0);
            setItems(result.items);
            setUnread(result.unread);
            setTotal(result.total);
            setLoadError(false);
        } catch (error) {
            console.warn("[NotificationsPage] Failed to load notifications", error);
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, [fetchPage]);

    useEffect(() => {
        void loadFirstPage();
    }, [loadFirstPage]);

    const loadMore = async () => {
        if (loadingMore) return;
        setLoadingMore(true);
        try {
            const result = await fetchPage(items.length);
            setItems((prev) => {
                const seen = new Set(prev.map((item) => item._id));
                return [...prev, ...result.items.filter((item) => !seen.has(item._id))];
            });
            setUnread(result.unread);
            setTotal(result.total);
        } catch (error) {
            console.warn("[NotificationsPage] Failed to load more notifications", error);
        } finally {
            setLoadingMore(false);
        }
    };

    // Fire-and-forget so following the link never waits on the write.
    const handleMarkRead = (id: string) => {
        setItems((prev) => prev.map((item) => (item._id === id ? { ...item, read: true } : item)));
        setUnread((prev) => Math.max(0, prev - 1));
        void mark_notifications_read_action([id]).catch((error) => {
            console.warn("[NotificationsPage] Failed to mark as read", error);
        });
    };

    const handleMarkAllRead = async () => {
        if (markingAll) return;
        setMarkingAll(true);
        try {
            // Explicit ids for loaded unread items; if more unread exist
            // beyond the loaded pages, fall back to the all-unread
            // contract so "Mark all read" means all.
            const loadedUnreadIds = items.filter((item) => !item.read).map((item) => item._id);
            const hasUnloadedUnread = unread > loadedUnreadIds.length;
            await mark_notifications_read_action(hasUnloadedUnread ? undefined : loadedUnreadIds);
            await loadFirstPage();
        } catch (error) {
            console.warn("[NotificationsPage] Failed to mark all as read", error);
        } finally {
            setMarkingAll(false);
        }
    };

    const visibleItems = filter === "unread" ? items.filter((item) => !item.read) : items;
    const hasMore = items.length < total;

    return (
        <div className="p-4 max-w-3xl mx-auto">
            <div className="flex items-center gap-2">
                <Bell className="h-5 w-5 text-primary" />
                <h1 className="text-xl font-bold">Notifications</h1>
                <span className="text-sm text-muted-foreground">
                    {total} {total === 1 ? "notification" : "notifications"}
                    {unread > 0 ? ` · ${unread} unread` : ""}
                </span>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">
                Mentions, automation runs, and interview updates for you in this
                organization, newest first.
            </p>

            <div className="mt-4 flex items-center gap-2">
                <div className="flex rounded-lg border border-border overflow-hidden" role="tablist" aria-label="Notification filter">
                    {(["all", "unread"] as const).map((value) => (
                        <button
                            key={value}
                            type="button"
                            role="tab"
                            aria-selected={filter === value}
                            onClick={() => setFilter(value)}
                            className={cn(
                                "px-3 py-1.5 text-xs font-bold uppercase tracking-wider transition-colors",
                                filter === value
                                    ? "bg-primary text-primary-foreground"
                                    : "bg-card text-muted-foreground hover:bg-muted",
                            )}
                        >
                            {value === "all" ? "All" : `Unread${unread > 0 ? ` (${unread})` : ""}`}
                        </button>
                    ))}
                </div>
                {unread > 0 && (
                    <Button
                        variant="outline"
                        size="sm"
                        onClick={handleMarkAllRead}
                        disabled={markingAll}
                        className="ml-auto"
                    >
                        {markingAll ? (
                            <Loader2 className="h-3 w-3 animate-spin mr-1" />
                        ) : (
                            <CheckCheck className="h-3 w-3 mr-1" />
                        )}
                        Mark all read
                    </Button>
                )}
            </div>

            <div className="mt-4 rounded-2xl border border-border bg-card shadow-sm overflow-hidden">
                {loading ? (
                    <div className="flex items-center justify-center py-16">
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                    </div>
                ) : loadError ? (
                    <div className="py-16 text-center space-y-3">
                        <p className="text-sm text-muted-foreground">
                            Couldn&apos;t load notifications.
                        </p>
                        <Button variant="outline" size="sm" onClick={() => void loadFirstPage()}>
                            Retry
                        </Button>
                    </div>
                ) : visibleItems.length === 0 ? (
                    <p className="py-16 text-center text-sm text-muted-foreground">
                        {filter === "unread"
                            ? "No unread notifications in the loaded list."
                            : "No notifications yet — mentions and interview updates will appear here."}
                    </p>
                ) : (
                    <ul className="divide-y divide-border">
                        {visibleItems.map((item) => {
                            const rowClassName = cn(
                                "flex gap-3 px-4 py-3 hover:bg-accent/50 transition-colors text-left w-full",
                                !item.read && "bg-accent/20",
                            );
                            const content = (
                                <>
                                    <div className="shrink-0 mt-0.5">
                                        <NotificationKindIcon kind={item.kind} />
                                    </div>
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-medium leading-snug">{item.title}</p>
                                        {item.body && (
                                            <p className="text-xs text-muted-foreground mt-0.5">{item.body}</p>
                                        )}
                                        <div className="flex items-center gap-2 mt-1">
                                            <span className="text-[11px] text-muted-foreground">
                                                {time_ago(new Date(item.created_at))}
                                            </span>
                                            {item.actor_name && item.actor_name !== "Automation" && (
                                                <>
                                                    <span className="text-[11px] text-muted-foreground">·</span>
                                                    <span className="text-[11px] text-muted-foreground">
                                                        {item.actor_name}
                                                    </span>
                                                </>
                                            )}
                                        </div>
                                    </div>
                                    {!item.read && (
                                        <div className="shrink-0 mt-2">
                                            <div className="h-2 w-2 rounded-full bg-blue-500" />
                                        </div>
                                    )}
                                </>
                            );
                            return (
                                <li key={item._id}>
                                    {item.link ? (
                                        <Link
                                            href={item.link}
                                            className={rowClassName}
                                            aria-label={`Open notification: ${item.title}`}
                                            onClick={() => handleMarkRead(item._id)}
                                        >
                                            {content}
                                        </Link>
                                    ) : (
                                        <button
                                            type="button"
                                            className={rowClassName}
                                            aria-label={`Mark as read: ${item.title}`}
                                            onClick={() => handleMarkRead(item._id)}
                                        >
                                            {content}
                                        </button>
                                    )}
                                </li>
                            );
                        })}
                    </ul>
                )}
            </div>

            {hasMore && !loading && !loadError && (
                <div className="mt-4 text-center">
                    <Button variant="outline" onClick={loadMore} disabled={loadingMore}>
                        {loadingMore ? (
                            <>
                                <Loader2 className="h-4 w-4 animate-spin mr-2" />
                                Loading…
                            </>
                        ) : (
                            "Load more"
                        )}
                    </Button>
                    <p className="mt-2 text-xs text-muted-foreground">
                        Showing {items.length} of {total}
                    </p>
                </div>
            )}
        </div>
    );
};

export default Page;
