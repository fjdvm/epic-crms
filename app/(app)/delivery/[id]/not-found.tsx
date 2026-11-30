import { BackButton } from "@/components/shared/back-button";

export default function NotFound() {
  return (
    <div className="space-y-4 px-8 py-7">
      <BackButton href="/delivery" label="Delivery" />
      <h1 className="text-2xl font-semibold text-[#1f1a2e]">Delivery not found</h1>
      <p className="text-sm text-[#6e6680]">There is no Order with this number. It may have been mistyped.</p>
    </div>
  );
}
