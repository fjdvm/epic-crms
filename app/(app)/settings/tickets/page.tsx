import { ServiceLevelsForm } from "@/features/management/service-levels-form";
import { SettingsSection } from "@/features/settings/settings-frame";
import { currentTargets } from "@/features/tickets/service-level-store";
import { crmsDatabase } from "@/lib/crms-db";
import { requireManagement } from "@/lib/portal/staff";

export default async function TicketSettingsPage() {
  await requireManagement();
  const targets = await currentTargets(crmsDatabase()).catch(() => null);

  return (
    <SettingsSection title="Tickets" description="How quickly the team should first reply to and resolve a Ticket.">
      <div className="grid grid-cols-2 gap-5">
        <ServiceLevelsForm current={targets} />
      </div>
    </SettingsSection>
  );
}
