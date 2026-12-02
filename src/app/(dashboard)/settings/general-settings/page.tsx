import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import GeneralSettingsForm from "./_components/general-settings-form";
import CalendarConnectionCard from "@/app/(dashboard)/settings/_components/calendar-connection-card";
import { hasPermission } from "@/server/permissions";
import { get_general_settings_action } from "@/server/actions/organization_actions";

const GeneralSettingsPage = async () => {
  const { userId, orgId, orgRole } = await auth();
  if (!userId) redirect("/sign-in");
  if (!orgId) redirect("/onboarding");

  const settings = await get_general_settings_action();
  // Mirror the Organization Profile gate: non-managers see the form
  // disabled with a denial notice (the save action enforces the same
  // permission server-side).
  const canManage =
    orgRole === "org:admin" || (await hasPermission("settings:manage"));
  const rootDomain = process.env.NEXT_PUBLIC_ROOT_DOMAIN ?? "aplico.online";

  return (
    <div className="p-6 space-y-6">
      <GeneralSettingsForm initial={settings} rootDomain={rootDomain} canManage={canManage} />
      <CalendarConnectionCard />
    </div>
  );
};

export default GeneralSettingsPage;
