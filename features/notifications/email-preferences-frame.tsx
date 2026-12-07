/** The frame of the "Email notifications" page: title and a scrolling body. */
export function EmailPreferencesFrame({ children }: { children?: React.ReactNode }) {
  return (
    <div className="flex h-[calc(100vh-4rem)] flex-col gap-5 overflow-hidden px-8 py-7">
      <div className="shrink-0 space-y-1">
        <h1 className="text-2xl font-semibold leading-[normal] text-[#1f1a2e]">Email notifications</h1>
        <p className="text-sm leading-[normal] text-[#6e6680]">
          Get an email copy of your CREOMS alerts, sent at once. Each email gives the number, the Customer&apos;s name, a short reason and an Open in CREOMS button.
        </p>
      </div>
      <div className="min-h-0 max-w-[48rem] flex-1 overflow-y-auto pb-2">{children}</div>
    </div>
  );
}
