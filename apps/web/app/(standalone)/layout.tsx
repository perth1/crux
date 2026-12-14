import { Wordmark } from "@/components/layout/Wordmark";

/**
 * Sign-in and first-run frame: the task on the left, the product's one line on the right.
 * Left-biased on purpose; the right column is a quiet well, not a card. Phones get the left only.
 */
export default function StandaloneLayout({ children }: LayoutProps<"/">) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[minmax(0,5fr)_minmax(0,4fr)]">
      <div className="flex flex-col px-4 pt-3 pb-10 sm:px-8 lg:px-12">
        <Wordmark className="-ml-2.5 self-start" />
        <main className="flex w-full max-w-sm flex-col pt-12 lg:my-auto lg:pt-0">{children}</main>
      </div>
      <aside className="hidden flex-col justify-end border-l bg-surface p-12 lg:flex">
        <p className="max-w-[18ch] text-3xl leading-[1.35] font-semibold tracking-[-0.015em] text-balance">
          Every asset and your target allocation, in one place
        </p>
      </aside>
    </div>
  );
}
