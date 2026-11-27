"use client";

import { administratorAddSchema, NAME_MAX_LENGTH } from "@adulting/validation";
import { Field } from "@/components/forms/field";
import { FormDialog } from "@/components/forms/form-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { getApiClient } from "@/lib/api-client";

/** Add Administrator: they're emailed a link to choose a password, then set up TOTP at their first sign-in. */
export function AddAdministrator() {
  return (
    <FormDialog
      title="Add Administrator"
      submitLabel="Add"
      trigger={<Button>Add Administrator</Button>}
      save={(form, submit) => {
        const data = new FormData(form);
        return submit(administratorAddSchema, { name: data.get("name"), email: data.get("email") }, (json) =>
          getApiClient().api.v1.admin.administrators.$post({ json }),
        );
      }}
    >
      <p className="text-sm text-muted-foreground">
        Their email can&apos;t be any user&apos;s. They&apos;ll get an email to choose a password, and set up an authenticator app
        when they first sign in.
      </p>
      <Field label="Name">
        <Input name="name" required maxLength={NAME_MAX_LENGTH} autoComplete="off" />
      </Field>
      <Field label="Email">
        <Input name="email" type="email" required autoComplete="off" />
      </Field>
    </FormDialog>
  );
}
