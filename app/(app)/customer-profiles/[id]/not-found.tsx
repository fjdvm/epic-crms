import { BackButton } from "@/components/shared/back-button";

export default function NotFound() {
  return (
    <div className="flex flex-col gap-4 px-8 py-7">
      <BackButton href="/customer-profiles" label="Customer Profiles" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Customer not found</h1>
        <p className="text-sm text-[#6e6680]">
          There is no Customer with this id. They may not have verified their email yet.
        </p>
      </div>
    </div>
  );
}
