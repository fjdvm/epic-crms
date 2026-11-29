import { BackButton } from "@/components/shared/back-button";

export default function NotFound() {
  return (
    <div className="flex flex-col gap-4 px-8 py-7">
      <BackButton href="/orders" label="Orders" />
      <div className="space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Order not found</h1>
        <p className="text-sm text-[#6e6680]">There is no Order with this number.</p>
      </div>
    </div>
  );
}
