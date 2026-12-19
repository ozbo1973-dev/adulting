"use client";

import Link from "next/link";
import { FormMessage } from "@/components/forms/form-message";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { getApiClient } from "@/lib/api-client";
import { useApiAction } from "@/components/forms/use-api-action";
import type { BaselinePromptText } from "./baseline-text";

/**
 * Year Totals' prompt to add a Baseline, or the year missing before the Budget (`baselinePrompt`), shown until the user
 * dismisses it; the one dismissal, a preference, hides either.
 */
export function BaselinePrompt({ text }: { text: BaselinePromptText }) {
  const { run, error, pending } = useApiAction();

  return (
    <section aria-labelledby="baseline-prompt">
      <Card className="gap-2 text-sm">
        <CardHeader>
          <h2 id="baseline-prompt" className="font-semibold">
            {text.title}
          </h2>
        </CardHeader>
        <CardContent className="flex flex-col gap-2">
          <p>{text.body}</p>
          <div className="flex items-center gap-2">
            <Button asChild size="sm">
              <Link href="/finance/baseline">{text.action}</Link>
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
        </CardContent>
      </Card>
    </section>
  );
}
