"use client";

import Link from "next/link";
import { FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { getApiClient } from "@/lib/api-client";
import { useApiAction } from "./use-api-action";

/** Year Totals' prompt to add a Baseline, shown until the user dismisses it; the dismissal is a preference. */
export function BaselinePrompt() {
  const { run, error, pending } = useApiAction();

  return (
    <section aria-labelledby="baseline-prompt" className="flex flex-col gap-2 rounded-md border border-dashed p-4 text-sm">
      <h2 id="baseline-prompt" className="font-semibold">
        Add a Baseline
      </h2>
      <p>
        A Baseline is your figures for the year before you started: each account&rsquo;s balance on Dec 31, and that
        year&rsquo;s income and expenses. With one, your first year changes from those balances and has a year to
        compare with.
      </p>
      <div className="flex items-center gap-2">
        <Button asChild size="sm">
          <Link href="/finance/baseline">Add a Baseline</Link>
        </Button>
        <Button
          variant="outline"
          size="sm"
          disabled={pending}
          onClick={() =>
            void run(() => getApiClient().api.v1.preferences.$patch({ json: { baselinePromptDismissed: true } }))
          }
        >
          Dismiss
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </section>
  );
}
