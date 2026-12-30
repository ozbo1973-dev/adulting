"use client";

import { FEEDBACK_KINDS, type FeedbackKind } from "@adulting/shared";
import { FEEDBACK_MESSAGE_MAX_LENGTH, feedbackCreateSchema } from "@adulting/validation";
import { usePathname } from "next/navigation";
import { useId, useState } from "react";
import { Field } from "@/components/forms/field";
import { FormDialog } from "@/components/forms/form-dialog";
import { NativeSelect } from "@/components/ui/native-select";
import { Textarea } from "@/components/ui/textarea";
import { useToast } from "@/components/ui/toast";
import { getApiClient } from "@/lib/api-client";

const kindLabels: Record<FeedbackKind, string> = { bug: "Bug", idea: "Idea", other: "Other" };

/**
 * Feedback goes to the people who run Adulting with the page it was sent from. Opened by the sidebar, which closes
 * itself on a phone first, so this lives outside it.
 */
export function SendFeedbackDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const pathname = usePathname();
  const toast = useToast();
  return (
    <FormDialog
      title="Send feedback"
      submitLabel="Send"
      open={open}
      onOpenChange={onOpenChange}
      save={async (form, submit) => {
        const data = new FormData(form);
        const sent = await submit(
          feedbackCreateSchema,
          { kind: data.get("kind") || undefined, message: data.get("message"), page: pathname },
          (json) => getApiClient().api.v1.feedback.$post({ json }),
        );
        if (sent) toast("Thanks, your feedback was sent.");
        return sent;
      }}
    >
      <p className="text-sm text-muted-foreground">
        Only the people who run Adulting see it. The page you&apos;re on is sent with it.
      </p>
      <Field label="Kind">
        <NativeSelect name="kind" required defaultValue="">
          <option value="" disabled>
            Choose one
          </option>
          {FEEDBACK_KINDS.map((kind) => (
            <option key={kind} value={kind}>
              {kindLabels[kind]}
            </option>
          ))}
        </NativeSelect>
      </Field>
      <MessageField />
    </FormDialog>
  );
}

/** Mounted each time the dialog opens, so its count starts at zero with the message. */
function MessageField() {
  const [length, setLength] = useState(0);
  const countId = useId();
  return (
    <div className="flex flex-col gap-1">
      <Field label="Message">
        <Textarea
          name="message"
          required
          rows={6}
          maxLength={FEEDBACK_MESSAGE_MAX_LENGTH}
          aria-describedby={countId}
          onChange={(event) => setLength(event.target.value.length)}
        />
      </Field>
      <p id={countId} className="text-right text-xs text-muted-foreground">
        {length.toLocaleString("en-US")} of {FEEDBACK_MESSAGE_MAX_LENGTH.toLocaleString("en-US")} characters
      </p>
    </div>
  );
}
