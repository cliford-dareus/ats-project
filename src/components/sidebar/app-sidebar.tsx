"use client"

import {
    Sidebar,
    SidebarContent, SidebarFooter,
    SidebarGroup, SidebarGroupContent,
    SidebarHeader,
    SidebarMenu, SidebarMenuButton,
    SidebarMenuItem, useSidebar
} from "@/components/ui/sidebar"
import {
    Command,
    Trash2,
    LucideLayoutDashboard,
    FileUser,
    BriefcaseBusiness,
    Users, Settings,
    FileText,
    History,
    Mail
} from "lucide-react";
import React from "react";
import Link from "next/link";
import {usePathname, useRouter} from "next/navigation";
import SidebarSettings from "@/app/(dashboard)/settings/_components/settings-sidebar";
import JobListingSidebar from "@/app/(dashboard)/jobs/_components/job-listing-sidebar";
import CandidatesSidebar from "@/app/(dashboard)/candidates/_components/candidates-sidebar";
import ReportsSidebar from "@/app/(dashboard)/reports/_components/reports-sidebar";
import TrashSidebar from "@/app/(dashboard)/trash/_components/trash-sidebar";
import StepNavigation from "@/app/(dashboard)/jobs/new/_component/side-navigation";
import SidebarDashboard from "@/app/(dashboard)/dashboard/_components/sidebar-dashboard";
import ApplicationsSidebar from "@/app/(dashboard)/applications/_components/application-sidebar";
import CommunicationSidebarStatic from "@/app/(dashboard)/communication/_components/communication-sidebar-static";
import ActivitySidebar from "@/app/(dashboard)/activity/_components/activity-sidebar";
import AppSidebarSearch from "./app-sidebar-search";

const data = {
    navMain: [
        {
            title: "Dashboard",
            url: "/dashboard",
            icon: LucideLayoutDashboard,
        },
        {
            title: "Jobs",
            url: "/jobs",
            icon: BriefcaseBusiness,
        },
        {
            title: "Applications",
            url: "/applications",
            icon: FileUser,
        },
        {
            title: "Candidates",
            url: "/candidates",
            icon: Users,
        },
        {
            title: "Communication",
            url: "/communication",
            icon: Mail,
        },
        {
            title: "Reports",
            url: "/reports",
            icon: FileText,
        },
        {
            title: "Activity",
            url: "/activity",
            icon: History,
        },
        {
            title: "Settings",
            url: "/settings",
            icon: Settings,
        },
        {
            title: "Trash",
            url: "/trash",
            icon: Trash2,
        },
    ]
};

export function AppSidebar({ orgProfileComplete, ...props }: React.ComponentProps<typeof Sidebar> & { orgProfileComplete?: boolean }) {
    const pathname = usePathname();
    const {setOpen} = useSidebar();
    const router = useRouter();

    const activeItem = data.navMain.find(nav =>
        nav.url === "/" ? pathname === "/" : pathname.startsWith(nav.url)
    ) || data.navMain[0];
   
    return (
        <Sidebar
            variant="floating"
            collapsible="icon"
            className="overflow-hidden [&>[data-sidebar=sidebar]]:flex-row"
            {...props}
        >
            <Sidebar
                collapsible="none"
                className="!w-[calc(var(--sidebar-width-icon)_+_1px)] border-r"
            >
                {/* LOGO */}
                <SidebarHeader>
                    <SidebarMenu>
                        <SidebarMenuItem>
                            <SidebarMenu className="md:h-8 md:p-0">
                                <Link href="/dashboard" aria-label="Applico home">
                                    <div
                                        className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                                        <Command className="size-4"/>
                                    </div>
                                </Link>
                            </SidebarMenu>
                        </SidebarMenuItem>
                    </SidebarMenu>
                </SidebarHeader>

                <SidebarContent>
                    <SidebarGroup>
                        <SidebarGroupContent className="px-1.5 md:px-0">
                            <SidebarMenu>
                                {data.navMain.map((item) => (
                                    <SidebarMenuItem key={item.url}>
                                        <SidebarMenuButton
                                            tooltip={{
                                                children: item.title,
                                                hidden: false,
                                            }}
                                            onClick={() => {
                                                router.push(`${item.url}`)
                                                setOpen(true)
                                            }}
                                            isActive={activeItem.title === item.title}
                                            className="px-2.5 md:px-2"
                                        >
                                            <item.icon/>
                                            <span>{item.title}</span>
                                        </SidebarMenuButton>
                                    </SidebarMenuItem>
                                ))}
                            </SidebarMenu>
                        </SidebarGroupContent>
                    </SidebarGroup>
                </SidebarContent>
                <SidebarFooter>
                    {/*<NavUser user={data.user} />*/}
                </SidebarFooter>
            </Sidebar>

            {/* FILTER / NAV */}
            <Sidebar collapsible="none" className="hidden flex-1 md:flex">
                <SidebarHeader className="gap-3.5 border-b py-2.5 px-4">
                    <div className="flex w-full items-center justify-between">
                        <span className="text-xl font-bold text-zinc-900 uppercase tracking-tight">
                            {activeItem.title}
                        </span>
                    </div>
                    {activeItem.title !== "Settings" && <AppSidebarSearch />}
                </SidebarHeader>

                <SidebarContent className="h-full">
                    <SidebarGroup className="px-0 h-full">
                        <SidebarGroupContent className="h-full">
                            {activeItem.title === "Dashboard" ? (
                                <SidebarDashboard orgProfileComplete={orgProfileComplete} />
                            ) : activeItem.title === "Jobs" && !pathname.startsWith('/jobs/new/step') ? (
                                <JobListingSidebar/>
                            ) : activeItem.title === "Applications" ? (
                                <ApplicationsSidebar/>
                            ) : activeItem.title === "Candidates" ? (
                                <CandidatesSidebar/>
                            ) : activeItem.title === "Communication" ? (
                                <CommunicationSidebarStatic />
                            ) : activeItem.title === "Reports" ? (
                                <ReportsSidebar/>
                            ) : activeItem.title === "Trash" ? (
                                <TrashSidebar/>
                            ) : activeItem.title === "Settings" ? (
                                <SidebarSettings/>
                            ) : activeItem.title === "Activity" ? (
                                <ActivitySidebar/>
                            ) : pathname.startsWith("/jobs/new/step") ? (
                                <StepNavigation/>
                            ) : (
                                <div className="px-4 py-2 text-xs text-muted-foreground">
                                    {activeItem.title}
                                </div>
                            )}
                        </SidebarGroupContent>
                    </SidebarGroup>
                </SidebarContent>
            </Sidebar>
        </Sidebar>
    )
};