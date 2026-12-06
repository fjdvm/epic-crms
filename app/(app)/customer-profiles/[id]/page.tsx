import { canWork, shopRole } from "@/lib/portal/roles";
import { notFound } from "next/navigation";

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { CustomerProfileView } from "@/features/customer-profiles/customer-profile";
import { ProfileViewAudit } from "@/features/customer-profiles/profile-view-audit";
import { loadCustomerProfile } from "@/features/customer-profiles/profile";
import { database } from "@/lib/db";
import { flagFor } from "@/features/orders/failed-delivery";
import { loadFailedDeliveryFlags } from "@/features/orders/failed-delivery-flag";
import { CUSTOMER_PROFILES_MODULE, RETURNS_MODULE } from "@/lib/portal/config";
import { canOpenOrders, heldModules, requireModule } from "@/lib/portal/staff";

export default async function CustomerProfilePage({ params }: { params: Promise<{ id: string }> }) {
  const staff = await requireModule(CUSTOMER_PROFILES_MODULE);

  const { id } = await params;
  const canViewReturns = (await heldModules([RETURNS_MODULE])).includes(RETURNS_MODULE);
  const result = await loadCustomerProfile(database, id, undefined, canViewReturns);

  if (!result.ok) {
    return (
      <div className="p-md sm:p-lg">
        <Alert variant="destructive">
          <AlertTitle>This profile is temporarily unavailable</AlertTitle>
          <AlertDescription>
            CREOMS could not read the store&apos;s customer data. Reload to try again; if it keeps
            happening, tell whoever maintains CREOMS.
          </AlertDescription>
        </Alert>
      </div>
    );
  }

  if (!result.profile) notFound();
  // Staff and Managers (Admin act as Managers) see the latest failed delivery this Customer caused.
  const role = shopRole(staff.role);
  const flags = role === "staff" || role === "manager" ? await loadFailedDeliveryFlags(database, [result.profile.id]) : null;

  return (
    <div className="h-[calc(100dvh-4rem)] min-h-0 overflow-hidden px-xl py-7">
      <ProfileViewAudit id={id} />
      <CustomerProfileView key={id} noteAuthor={canWork(staff) ? { id: staff.id, name: staff.name } : undefined} taskViewer={canWork(staff) ? { id: staff.id, name: staff.name, role: shopRole(staff.role) === "manager" ? "manager" : "staff" } : undefined} profile={result.profile} failedDeliveryFlag={flagFor(flags?.get(result.profile.id))} canOpenOrder={await canOpenOrders()} canViewReturns={canViewReturns} />
    </div>
  );
}
