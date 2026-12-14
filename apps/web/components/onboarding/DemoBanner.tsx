import { FlaskConical } from "lucide-react";
import Link from "next/link";

import { getCurrentUser } from "@/lib/auth";

/** Above every page of a demo (anonymous) account: what it is and how to keep it. */
export async function DemoBanner() {
  const user = await getCurrentUser();
  if (!user.isAnonymous) return null;
  return (
    <div role="note" className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-info-subtle px-4 py-2 text-sm text-info lg:px-8">
      <FlaskConical className="size-4 shrink-0" aria-hidden />
      <p className="min-w-0 flex-1">
        Demo account: all data is deleted automatically 7 days after it was started. The AI assistant allows 5 messages a day.
      </p>
      <Link href="/settings#save-account" className="font-medium underline underline-offset-2">
        Save with email
      </Link>
    </div>
  );
}
