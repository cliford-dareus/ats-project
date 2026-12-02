"use client";

import React, { useEffect, useState, useCallback } from "react";
import { Bell, CheckCheck, Loader2 } from "lucide-react";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import Link from "next/link";
import { get_my_notifications_action, mark_notifications_read_action } from "@/server/actions/notification-actions";
import { NotificationKindIcon } from "@/components/notification-kind-icon";
import { time_ago } from "@/lib/activity-labels";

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

type NotificationState = {
    items: NotificationItem[];
    unread: number;
    total: number;
};

export default function NotificationDropdown() {
    const [notifications, setNotifications] = useState<NotificationState>({ items: [], unread: 0, total: 0 });
    const [loading, setLoading] = useState(true);
    const [loadError, setLoadError] = useState(false);
    const [markingRead, setMarkingRead] = useState(false);
    const [open, setOpen] = useState(false);

    const fetchNotifications = useCallback(async () => {
        try {
            const result = await get_my_notifications_action({ limit: 20, offset: 0 });
            if (result && "items" in result) {
                setNotifications(result as NotificationState);
                setLoadError(false);
            }
        } catch (error) {
            console.warn("[NotificationDropdown] Failed to fetch notifications", error);
            setLoadError(true);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => {
        fetchNotifications();
    }, [fetchNotifications]);

    // Poll for new notifications every 30 seconds
    useEffect(() => {
        const interval = setInterval(fetchNotifications, 30_000);
        return () => clearInterval(interval);
    }, [fetchNotifications]);

    // Refetch when dropdown opens
    useEffect(() => {
        if (open) {
            fetchNotifications();
        }
    }, [open, fetchNotifications]);

    const handleMarkAllRead = async () => {
        if (markingRead) return;
        setMarkingRead(true);
        try {
            // Explicit ids for the unread items we can see; the empty-ids
            // contract (all unread) stays available server-side, but the
            // dropdown only claims what it loaded. Unread beyond the
            // first page are handled on /notifications.
            const unreadIds = notifications.items.filter((item) => !item.read).map((item) => item._id);
            await mark_notifications_read_action(unreadIds.length > 0 ? unreadIds : undefined);
            await fetchNotifications();
        } catch (error) {
            console.warn("[NotificationDropdown] Failed to mark as read", error);
        } finally {
            setMarkingRead(false);
        }
    };

    // Fire-and-forget: navigation must not wait on the mark-read call.
    const handleMarkRead = (id: string) => {
        setNotifications((prev) => ({
            ...prev,
            items: prev.items.map((item) => (item._id === id ? { ...item, read: true } : item)),
            unread: Math.max(0, prev.unread - (prev.items.find((item) => item._id === id)?.read ? 0 : 1)),
        }));
        void mark_notifications_read_action([id]).catch((error) => {
            console.warn("[NotificationDropdown] Failed to mark as read", error);
        });
    };

    const unread = notifications.unread ?? 0;
    const showError = loadError && notifications.items.length === 0 && !loading;

    return (
        <DropdownMenu open={open} onOpenChange={setOpen}>
            <DropdownMenuTrigger asChild>
                <Button
                    variant="ghost"
                    size="icon"
                    className="relative h-9 w-9 rounded-lg hover:bg-accent"
                    aria-label="Notifications"
                >
                    <Bell className="h-5 w-5" />
                    {unread > 0 && (
                        <Badge
                            className="absolute -top-1 -right-1 h-5 w-5 flex items-center justify-center p-0 text-[10px] rounded-full bg-red-500 text-white border-2 border-background"
                        >
                            {unread > 99 ? "99+" : unread}
                        </Badge>
                    )}
                </Button>
            </DropdownMenuTrigger>

            <DropdownMenuContent
                align="end"
                className="w-96 max-h-[min(480px,calc(100vh-120px))] p-0"
            >
                {/* Header */}
                <div className="flex items-center justify-between px-4 py-3 border-b">
                    <span className="text-sm font-semibold">Notifications</span>
                    {unread > 0 && (
                        <button
                            onClick={handleMarkAllRead}
                            className="text-xs text-primary hover:underline flex items-center gap-1"
                            disabled={markingRead}
                        >
                            {markingRead ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                                <CheckCheck className="h-3 w-3" />
                            )}
                            Mark all read
                        </button>
                    )}
                </div>

                {/* List */}
                <div className="overflow-y-auto max-h-[420px]">
                    {loading && notifications.items.length === 0 ? (
                        <div className="flex items-center justify-center py-12">
                            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        </div>
                    ) : showError ? (
                        <div className="py-12 text-center space-y-3">
                            <p className="text-sm text-muted-foreground">
                                Couldn&apos;t load notifications.
                            </p>
                            <Button
                                variant="outline"
                                size="sm"
                                onClick={() => {
                                    setLoading(true);
                                    void fetchNotifications();
                                }}
                            >
                                Retry
                            </Button>
                        </div>
                    ) : notifications.items.length === 0 ? (
                        <div className="py-12 text-center text-sm text-muted-foreground">
                            No notifications yet
                        </div>
                    ) : (
                        notifications.items.map((item) => {
                            const rowClassName = `flex gap-3 px-4 py-3 hover:bg-accent/50 transition-colors text-left w-full ${
                                !item.read ? "bg-accent/20" : ""
                            }`;
                            const content = (
                                <>
                                    {/* Icon */}
                                    <div className="shrink-0 mt-0.5">
                                        <NotificationKindIcon kind={item.kind} />
                                    </div>

                                    {/* Content */}
                                    <div className="flex-1 min-w-0">
                                        <p className="text-sm font-medium leading-snug">{item.title}</p>
                                        {item.body && (
                                            <p className="text-xs text-muted-foreground line-clamp-2 mt-0.5">
                                                {item.body}
                                            </p>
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

                                    {/* Unread dot */}
                                    {!item.read && (
                                        <div className="shrink-0 mt-2">
                                            <div className="h-2 w-2 rounded-full bg-blue-500" />
                                        </div>
                                    )}
                                </>
                            );
                            return item.link ? (
                                <Link
                                    key={item._id}
                                    href={item.link}
                                    className={rowClassName}
                                    aria-label={`Open notification: ${item.title}`}
                                    onClick={() => handleMarkRead(item._id)}
                                >
                                    {content}
                                </Link>
                            ) : (
                                <button
                                    key={item._id}
                                    type="button"
                                    className={rowClassName}
                                    aria-label={`Mark as read: ${item.title}`}
                                    onClick={() => handleMarkRead(item._id)}
                                >
                                    {content}
                                </button>
                            );
                        })
                    )}
                </div>

                {/* Footer */}
                <div className="border-t px-4 py-2">
                    <Link
                        href="/notifications"
                        className="text-xs text-primary hover:underline block text-center"
                    >
                        View all notifications
                    </Link>
                </div>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
