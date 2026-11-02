"use client";

import type { Account, Budget, Collection } from "@adulting/api";
import { accountTypeLabel } from "@adulting/shared";
import {
  ACCOUNT_WEBSITE_MAX_LENGTH,
  FINANCE_NAME_MAX_LENGTH,
  accountCreateSchema,
  accountUpdateSchema,
  collectionInputSchema,
} from "@adulting/validation";
import Link from "next/link";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { NativeSelect } from "@/components/ui/native-select";
import { getApiClient } from "@/lib/api-client";
import { AccountTypeSelect } from "./account-type-select";
import { AccountWebsite } from "./account-website";
import { DeleteButton } from "./delete-button";
import { useApiAction } from "./use-api-action";

/** The Budget's Collections and their Accounts, with every change to them made in place. */
export function BudgetStructure({ budget }: { budget: Budget }) {
  return (
    <div className="flex flex-col gap-6">
      {budget.collections.length === 0 && (
        <EmptyState>
          No collections yet. Start with one, such as &ldquo;Personal&rdquo;, then add your accounts to it.
        </EmptyState>
      )}
      {budget.collections.map((collection) => (
        <CollectionCard key={collection.id} collection={collection} collections={budget.collections} />
      ))}
      <NewCollectionForm />
    </div>
  );
}

function NewCollectionForm() {
  const { run, error, setError, pending } = useApiAction();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = collectionInputSchema.safeParse({ name: new FormData(form).get("name") });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.collections.$post({ json: parsed.data }))) form.reset();
  }

  return (
    <Card>
      <CardContent>
        <form onSubmit={onSubmit} className="flex flex-col gap-2">
          <Label htmlFor="new-collection">New collection</Label>
          <div className="flex gap-2">
            <Input id="new-collection" name="name" placeholder="e.g. Rental property" maxLength={FINANCE_NAME_MAX_LENGTH} />
            <Button type="submit" disabled={pending}>
              Add collection
            </Button>
          </div>
          {error && <FormMessage tone="error">{error}</FormMessage>}
        </form>
      </CardContent>
    </Card>
  );
}

function CollectionCard({ collection, collections }: { collection: Collection; collections: Collection[] }) {
  const { run, error, setError, pending } = useApiAction();
  const [renaming, setRenaming] = useState(false);
  const param = { id: collection.id };

  async function onRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = collectionInputSchema.safeParse({ name: new FormData(event.currentTarget).get("name") });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.collections[":id"].$patch({ param, json: parsed.data }))) {
      setRenaming(false);
    }
  }

  return (
    <section>
      <Card>
        <CardHeader>
          {renaming ? (
            <form onSubmit={onRename} className="flex gap-2">
              <Input
                name="name"
                aria-label="Collection name"
                defaultValue={collection.name}
                maxLength={FINANCE_NAME_MAX_LENGTH}
                autoFocus
              />
              <Button type="submit" disabled={pending}>
                Save
              </Button>
              <Button type="button" variant="ghost" onClick={() => setRenaming(false)}>
                Cancel
              </Button>
            </form>
          ) : (
            <header className="flex items-center justify-between gap-4">
              <h2 className="text-lg font-semibold">{collection.name}</h2>
              <div className="flex gap-1">
                <Button variant="ghost" size="sm" onClick={() => setRenaming(true)}>
                  Rename
                </Button>
                <DeleteButton
                  confirmation={`Delete the collection "${collection.name}"?`}
                  disabled={pending}
                  onConfirm={() => run(() => getApiClient().api.v1.collections[":id"].$delete({ param }))}
                />
              </div>
            </header>
          )}
          {error && <FormMessage tone="error">{error}</FormMessage>}
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          {collection.accounts.length === 0 ? (
            <EmptyState>No accounts in this collection yet.</EmptyState>
          ) : (
            <ul className="flex flex-col divide-y">
              {collection.accounts.map((account) => (
                <AccountRow key={account.id} account={account} collections={collections} />
              ))}
            </ul>
          )}
          <NewAccountForm collectionId={collection.id} />
        </CardContent>
      </Card>
    </section>
  );
}

function NewAccountForm({ collectionId }: { collectionId: string }) {
  const { run, error, setError, pending } = useApiAction();
  const nameId = `new-account-${collectionId}`;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const parsed = accountCreateSchema.safeParse({
      name: data.get("name"),
      type: data.get("type"),
      collectionId,
      website: data.get("website"),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.accounts.$post({ json: parsed.data }))) form.reset();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <Label htmlFor={nameId}>Add an account</Label>
      <div className="flex flex-wrap gap-2 sm:flex-nowrap">
        <Input id={nameId} name="name" placeholder="e.g. Wells Fargo Joint" maxLength={FINANCE_NAME_MAX_LENGTH} />
        <AccountTypeSelect name="type" aria-label="Account type" className="sm:w-48" />
        <WebsiteInput className="sm:w-56" />
        <Button type="submit" variant="outline" disabled={pending}>
          Add
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </form>
  );
}

function AccountRow({ account, collections }: { account: Account; collections: Collection[] }) {
  const { run, error, setError, pending } = useApiAction();
  const [editing, setEditing] = useState(false);
  const param = { id: account.id };

  async function onSave(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const parsed = accountUpdateSchema.safeParse({
      name: data.get("name"),
      type: data.get("type"),
      collectionId: data.get("collectionId"),
      website: data.get("website"),
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.accounts[":id"].$patch({ param, json: parsed.data }))) {
      setEditing(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 py-3">
      {editing ? (
        <form onSubmit={onSave} className="flex flex-col gap-2">
          <Input
            name="name"
            aria-label="Account name"
            defaultValue={account.name}
            maxLength={FINANCE_NAME_MAX_LENGTH}
            autoFocus
          />
          <div className="flex flex-wrap gap-2 sm:flex-nowrap">
            <AccountTypeSelect name="type" aria-label="Account type" defaultValue={account.type} />
            <NativeSelect name="collectionId" aria-label="Collection" defaultValue={account.collectionId}>
              {collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
            </NativeSelect>
          </div>
          <WebsiteInput defaultValue={account.website ?? ""} />
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={pending}>
              Save
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(false)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-4">
          <div className="flex flex-col">
            <Link href={`/finance/accounts/${account.id}`} className="font-medium underline-offset-4 hover:underline">
              {account.name}
            </Link>
            <div className="flex flex-wrap items-center gap-x-3">
              <span className="text-sm text-muted-foreground">{accountTypeLabel(account.type)}</span>
              <AccountWebsite website={account.website} />
            </div>
          </div>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setEditing(true)}>
              Edit
            </Button>
            <DeleteButton
              confirmation={`Delete the account "${account.name}" and its balance history?`}
              disabled={pending}
              onConfirm={() => run(() => getApiClient().api.v1.accounts[":id"].$delete({ param }))}
            />
          </div>
        </div>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}

/** An Account's optional Website. Plain text, not `type="url"`, so a bare domain like `wellsfargo.com` is taken. */
function WebsiteInput(props: { defaultValue?: string; className?: string }) {
  return (
    <Input
      name="website"
      aria-label="Website (optional)"
      placeholder="Website (optional)"
      inputMode="url"
      autoComplete="url"
      maxLength={ACCOUNT_WEBSITE_MAX_LENGTH}
      {...props}
    />
  );
}
