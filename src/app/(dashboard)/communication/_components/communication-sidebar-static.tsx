"use client";

import React from "react";
import {
    Inbox,
    FileText,
    Mail,
    MailOpen,
    AlertCircle,
    Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * Secondary sidebar panel for Communication (used by AppSidebar).
 * The section cards are real links into the page's tabs.
 */
const CommunicationSidebarStatic = () => {
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const onCommunication = pathname.startsWith("/communication");
    const activeTab = searchParams.get("tab") === "templates" ? "templates" : "inbox";

    const sections = [
        {
            id: "inbox" as const,
            label: "Inbox",
            description: "Sent emails and internal notes for this organization",
            icon: Inbox,
            href: "/communication?tab=inbox",
        },
        {
            id: "templates" as const,
            label: "Templates",
            description: "Reusable messages for invites, rejections, follow-ups",
            icon: FileText,
            href: "/communication?tab=templates",
        },
    ];

    const tips = [
        {
            icon: Mail,
            title: "Outbound only",
            text: "This inbox shows email you send. Candidate replies arrive in your own mailbox via reply-to.",
        },
        {
            icon: MailOpen,
            title: "Placeholders",
            text: "Use {{candidateName}}, {{jobTitle}}, and {{companyName}} in templates — they are filled in when the email is sent.",
        },
        {
            icon: AlertCircle,
            title: "Automations",
            text: "Pipeline emails still fire via Resend smart triggers in Settings.",
        },
    ];

    return (
        <div className="p-4 flex flex-col h-full space-y-6 overflow-y-auto">
            <div className="space-y-2">
                <Button className="w-full" asChild>
                    <Link href="/communication?tab=inbox">
                        <Plus size={16} className="mr-2" />
                        Open Communication
                    </Link>
                </Button>
            </div>

            <Separator />

            <div className="space-y-2">
                <div className="flex items-center gap-2 px-1">
                    <Inbox size={16} className="text-muted-foreground" />
                    <span className="text-sm font-medium">Sections</span>
                </div>
                {sections.map((section) => {
                    const Icon = section.icon;
                    const active = onCommunication && activeTab === section.id;
                    return (
                        <Link
                            key={section.id}
                            href={section.href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                                "block rounded-xl border p-3 space-y-1 transition-colors",
                                active
                                    ? "bg-primary/10 border-primary/20 text-primary"
                                    : "hover:bg-muted",
                            )}
                        >
                            <div className="flex items-center gap-2 text-sm font-medium">
                                <Icon size={14} />
                                {section.label}
                            </div>
                            <p className="text-xs text-muted-foreground ml-6">
                                {section.description}
                            </p>
                        </Link>
                    );
                })}
            </div>

            <Separator />

            <div className="space-y-3">
                <span className="text-sm font-medium px-1">Tips</span>
                {tips.map((tip) => {
                    const Icon = tip.icon;
                    return (
                        <div
                            key={tip.title}
                            className="p-3 rounded-xl border bg-card space-y-1"
                        >
                            <div className="flex items-center gap-2 text-sm font-medium">
                                <Icon size={14} />
                                {tip.title}
                            </div>
                            <p className="text-xs text-muted-foreground leading-relaxed">
                                {tip.text}
                            </p>
                        </div>
                    );
                })}
            </div>
        </div>
    );
};

export default CommunicationSidebarStatic;
