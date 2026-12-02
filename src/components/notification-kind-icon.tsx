"use client";

import React from "react";
import {
    Bell,
    CalendarCheck,
    CalendarClock,
    CalendarX,
    Mail,
    Zap,
} from "lucide-react";

/**
 * Shared kind → icon map for notifications (dropdown + /notifications
 * page). Kinds mirror NotificationKind in @/models/notification.
 */
const KIND_ICONS: Record<string, React.ReactNode> = {
    mention: <Mail className="h-4 w-4 text-blue-500" />,
    automation: <Zap className="h-4 w-4 text-amber-500" />,
    interview_confirmed: <CalendarCheck className="h-4 w-4 text-emerald-500" />,
    interview_declined: <CalendarX className="h-4 w-4 text-red-500" />,
    interview_expired: <CalendarClock className="h-4 w-4 text-amber-500" />,
    interview_cancelled: <CalendarX className="h-4 w-4 text-red-500" />,
    system: <Bell className="h-4 w-4 text-gray-500" />,
};

export function NotificationKindIcon({ kind }: { kind: string }) {
    return <>{KIND_ICONS[kind] ?? KIND_ICONS.system}</>;
}
