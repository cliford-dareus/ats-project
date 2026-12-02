// ─────────────────────────────────────────────────────────────────────────────
// Billing — Settings page (feat: Stripe Billing + plan limits).
//
// Own Settings surface: billing is org-level admin infrastructure, gated on
// billing:manage (org:admin only today). The overview comes from the billing
// server action, which resolves the org from the session — never from a
// client-supplied id. Checkout returns land here with ?checkout=success or
// ?checkout=canceled, forwarded to the client as a plain flag.
// ─────────────────────────────────────────────────────────────────────────────
import { auth } from "@clerk/nextjs/server";
import { redirect } from "next/navigation";
import { hasPermission } from "@/server/permissions";
import { get_billing_overview_action } from "@/server/actions/billing-actions";
import BillingClient from "./_components/billing-client";

interface Props {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}

const BillingPage = async ({ searchParams }: Props) => {
    const { userId, orgId } = await auth();
    if (!userId) redirect("/sign-in");
    if (!orgId) redirect("/onboarding");

    if (!(await hasPermission("billing:manage"))) {
        return (
            <div className="p-6 space-y-2">
                <h1 className="text-xl font-semibold">Billing</h1>
                <p className="text-muted-foreground text-sm">
                    You don&apos;t have permission to manage billing. Ask an
                    organization admin.
                </p>
            </div>
        );
    }

    const params = await searchParams;
    const checkoutParam = Array.isArray(params.checkout)
        ? params.checkout[0]
        : params.checkout;
    const checkoutFlag =
        checkoutParam === "success" || checkoutParam === "canceled"
            ? checkoutParam
            : null;

    const result = await get_billing_overview_action();
    console.log(result);
    
    if (!result.ok) {
        return (
            <div className="p-6 space-y-2">
                <h1 className="text-xl font-semibold">Billing</h1>
                <p className="text-destructive text-sm">{result.error}</p>
            </div>
        );
    }

    return (
        <div className="p-6 space-y-6">
            <BillingClient overview={result.data} checkoutFlag={checkoutFlag} />
        </div>
    );
};

export default BillingPage;
