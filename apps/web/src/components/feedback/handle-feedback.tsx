"use client";

import { FEEDBACK_STATUSES, type FeedbackStatus } from "@adulting/shared";
import { feedbackUpdateSchema, type FeedbackUpdate } from "@adulting/validation";
import { DeleteButton } from "@/components/forms/delete-button";
import { Field } from "@/components/forms/field";
import { FormMessage } from "@/components/forms/form-message";
import { useApiAction } from "@/components/forms/use-api-action";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { FEEDBACK_STATUS_NAMES } from "./feedback-names";

/**
 * On each piece of Feedback in the admin area: its status, the GitHub issue written from it, and deleting it. Each
 * change refreshes the page, so the list and the New count on the admin nav follow. The link is only stored and shown.
 */
export function HandleFeedback({
  id,
  status,
  issueUrl,
}: {
  id: string;
  status: FeedbackStatus;
  issueUrl: string | null;
}) {
  const { run, submit, error, pending } = useApiAction();
  const param = { id };

  const update = (input: FeedbackUpdate) =>
    submit(feedbackUpdateSchema, input, (json) => getApiClient().api.v1.admin.feedback[":id"].$patch({ param, json }));

  return (
    <div className="flex flex-col gap-3 border-t pt-4">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Set status" className="min-w-40">
          {/* Keyed by the saved status, so it shows the new one while the page refreshes, and the saved one after. */}
          <NativeSelect
            key={status}
            defaultValue={status}
            disabled={pending}
            onChange={async (event) => {
              const select = event.currentTarget;
              if (!(await update({ status: select.value as FeedbackStatus }))) select.value = status;
            }}
          >
            {FEEDBACK_STATUSES.map((value) => (
              <option key={value} value={value}>
                {FEEDBACK_STATUS_NAMES[value]}
              </option>
            ))}
          </NativeSelect>
        </Field>
        {/* Keyed by the link, so it shows the saved one after each change. */}
        <form
          key={issueUrl ?? ""}
          // The API's message, not the browser's, explains a link that isn't GitHub's.
          noValidate
          className="flex min-w-64 flex-1 flex-wrap items-end gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            void update({ issueUrl: String(new FormData(event.currentTarget).get("issueUrl") ?? "") });
          }}
        >
          <Field label="GitHub issue link" className="min-w-56 flex-1">
            <Input
              name="issueUrl"
              type="url"
              inputMode="url"
              placeholder="https://github.com/…"
              defaultValue={issueUrl ?? ""}
              disabled={pending}
            />
          </Field>
          <Button type="submit" variant="outline" disabled={pending}>
            Save link
          </Button>
          {issueUrl && (
            <Button type="button" variant="ghost" disabled={pending} onClick={() => void update({ issueUrl: null })}>
              Remove link
            </Button>
          )}
        </form>
        <DeleteButton
          what="Feedback"
          confirmation="Delete this Feedback for good? It can't be brought back."
          disabled={pending}
          onConfirm={() => run(() => getApiClient().api.v1.admin.feedback[":id"].$delete({ param }))}
        />
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </div>
  );
}
