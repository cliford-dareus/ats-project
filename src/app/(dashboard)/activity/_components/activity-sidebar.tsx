"use client";

import React from "react";
import Link from "next/link";
import { ArrowRight, History } from "lucide-react";

/**
 * Contextual sidebar for the Activity section. The feed itself lives on
 * /activity (get_activity_log_action) — this pane only explains what
 * the feed shows and links to it; it renders no activity data of its
 * own, so nothing here can go stale or pretend to be live.
 */
const ActivitySidebar = () => {
    return (
        <div className="p-4 flex flex-col h-full space-y-6 overflow-y-auto">
            <div className="space-y-3">
                <div className="flex items-center gap-2">
                    <History className="w-4 h-4 text-muted-foreground" />
                    <h3 className="text-xs font-bold uppercase tracking-widest text-foreground">
                        Activity feed
                    </h3>
                </div>
                <p className="text-xs text-muted-foreground leading-relaxed">
                    Who did what across your organization, newest first —
                    jobs published, candidates moved between stages,
                    interviews scheduled, and plugin changes. Entries stay
                    in the feed even after the record they refer to is
                    deleted.
                </p>
                <Link
                    href="/activity"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-primary hover:underline"
                >
                    View activity feed
                    <ArrowRight className="w-3.5 h-3.5" />
                </Link>
            </div>
        </div>
    );
};

export default ActivitySidebar;
