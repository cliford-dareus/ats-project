"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { FileText, User } from "lucide-react";
import { Button } from "@/components/ui/button";
import CommunicationInbox from "./communication-inbox";
import CommunicationTemplates from "./communication-templates";
import ComposeEmailDialog from "./compose-email-dialog";
import { CustomTabsTrigger, Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { EmailTemplateDTO, ThreadItem } from "@/types";
import { MentionUser } from "@/components/mentions-text-area";
import type { CommunicationCandidateDTO } from "@/server/actions/communication-actions";

type Props = {
    templates: EmailTemplateDTO[];
    systemTemplates: {
        name: string;
        body: string;
        subject: string;
        templateId: string;
        isSystem?: boolean;
    }[];
    logs: ThreadItem[];
    nextCursor: string | null;
    candidates: CommunicationCandidateDTO[];
    users: MentionUser[];
    canSend: boolean;
    currentUserName: string | null;
    companyName: string | null;
    composeCandidateId: number | null;
};

const TAB_VALUES = ["inbox", "templates"] as const;
type TabValue = (typeof TAB_VALUES)[number];
const DEFAULT_TAB: TabValue = "inbox";

const parse_tab = (raw: string | null): TabValue =>
    TAB_VALUES.includes(raw as TabValue) ? (raw as TabValue) : DEFAULT_TAB;

const CommunicationPageClient = ({
    logs,
    nextCursor,
    candidates,
    templates,
    systemTemplates,
    users,
    canSend,
    currentUserName,
    companyName,
    composeCandidateId,
}: Props) => {
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const [activeTab, setActiveTab] = useState<TabValue>(() => parse_tab(searchParams.get("tab")));
    const [composeOpen, setComposeOpen] = useState(false);
    // Thread to select in the inbox after composing (the refreshed
    // list may not include it on the first page yet).
    const [pendingSelectThreadId, setPendingSelectThreadId] = useState<string | null>(null);

    const refresh = () => router.refresh();

    const handleTabChange = useCallback((value: string) => {
        const tab = parse_tab(value);
        setActiveTab(tab);
        const newPath = tab === DEFAULT_TAB
            ? pathname
            : `${pathname}?tab=${tab}`;
        router.push(newPath);
    }, [pathname, router]);

    useEffect(() => {
        setActiveTab(parse_tab(searchParams.get("tab")));
    }, [searchParams]);

    // Deep link: /communication?compose=<candidateId> opens the
    // compose dialog with that candidate preselected.
    useEffect(() => {
        if (composeCandidateId != null && canSend) {
            setComposeOpen(true);
        }
    }, [composeCandidateId, canSend]);

    const handleComposeSent = (thread: ThreadItem | undefined) => {
        if (thread) setPendingSelectThreadId(thread._id);
        setActiveTab("inbox");
        refresh();
    };

    return (
        <div className="space-y-6">
            <Tabs className="px-0 h-full w-full" defaultValue={DEFAULT_TAB} value={activeTab}
                onValueChange={handleTabChange}>
                <div className="flex items-center justify-between border-b border-border pb-4">
                    <TabsList className="bg-transparent rounded-none p-0 border-b w-full justify-start">
                        {[
                            { id: 'inbox', label: 'Inbox', icon: User },
                            { id: 'templates', label: 'Templates', icon: FileText },
                        ].map((tab) => (
                            <CustomTabsTrigger
                                key={tab.id}
                                className="px-4 flex items-center gap-4 py-2 rounded-lg text-xs font-bold transition-all text-[10px] uppercase tracking-widest"
                                value={tab.id}
                            >
                                <tab.icon size={18} />
                                <p>{tab.label}</p>
                            </CustomTabsTrigger>
                        ))}
                    </TabsList>

                    {canSend && (
                        <Button onClick={() => setComposeOpen(true)}>Compose</Button>
                    )}
                </div>

                <TabsContent value="inbox">
                    <CommunicationInbox
                        logs={logs}
                        nextCursor={nextCursor}
                        templates={templates}
                        systemTemplates={systemTemplates}
                        users={users}
                        currentUserName={currentUserName}
                        companyName={companyName}
                        pendingSelectThreadId={pendingSelectThreadId}
                        onPendingSelectConsumed={() => setPendingSelectThreadId(null)}
                    />
                </TabsContent>

                <TabsContent value="templates">
                    <CommunicationTemplates
                        templates={templates}
                        systemTemplates={systemTemplates}
                        onRefresh={refresh}
                    />
                </TabsContent>
            </Tabs>

            <ComposeEmailDialog
                open={composeOpen}
                onOpenChange={setComposeOpen}
                templates={templates}
                systemTemplates={systemTemplates}
                onSent={handleComposeSent}
                candidates={candidates}
                companyName={companyName}
                preselectCandidateId={composeCandidateId}
            />
        </div>
    );
};

export default CommunicationPageClient;
