"use client";

import type { ListedCategory } from "@adulting/api";
import { CATEGORY_TYPES, formatMonth, type CategoryType } from "@adulting/shared";
import { FINANCE_NAME_MAX_LENGTH, categoryCreateSchema, categoryRenameSchema } from "@adulting/validation";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiClient } from "@/lib/api-client";
import { categoryTypeHeadings } from "./category-figures";
import { DeleteButton } from "./delete-button";
import { useApiAction } from "./use-api-action";

const placeholders: Record<CategoryType, string> = { income: "e.g. Salary", expense: "e.g. Groceries" };

/** The Budget's income and expense Categories, archived ones apart, with every change to them made in place. */
export function CategoryList({ categories }: { categories: ListedCategory[] }) {
  const archived = categories.filter((category) => category.archived);
  return (
    <div className="flex flex-col gap-6">
      {CATEGORY_TYPES.map((type) => {
        const ofType = categories.filter((category) => category.type === type && !category.archived);
        return (
          <section key={type} className="flex flex-col gap-4 rounded-lg border bg-card p-6 text-card-foreground">
            <h2 className="text-lg font-semibold">{categoryTypeHeadings[type]}</h2>
            {ofType.length === 0 ? (
              <p className="text-sm text-muted-foreground">No {type} categories yet.</p>
            ) : (
              <ul className="flex flex-col divide-y">
                {ofType.map((category) => (
                  <CategoryRow key={category.id} category={category} />
                ))}
              </ul>
            )}
            <NewCategoryForm type={type} />
          </section>
        );
      })}
      {archived.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-semibold">Archived</h2>
          <p className="text-sm text-muted-foreground">
            Archived categories keep their planned amounts and transactions, but can&rsquo;t be planned or used for new
            transactions.
          </p>
          <ul aria-label="Archived categories" className="flex flex-col divide-y">
            {archived.map((category) => (
              <CategoryRow key={category.id} category={category} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

/** What the user confirms before archiving `category`, naming the later months that still plan it. */
function archiveConfirmation({ name, plannedLater }: ListedCategory) {
  const archiving = `Archive the category "${name}"? It keeps its planned amounts and transactions, but can't be planned or used for new transactions.`;
  if (plannedLater.length === 0) return archiving;
  const months = plannedLater.map(formatMonth).join(", ");
  return `${archiving}\n\nIt's still planned in ${months}. Remove it from ${plannedLater.length === 1 ? "that month's plan" : "those months' plans"} if you no longer need it there.`;
}

function NewCategoryForm({ type }: { type: CategoryType }) {
  const { run, error, setError, pending } = useApiAction();
  const nameId = `new-category-${type}`;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const parsed = categoryCreateSchema.safeParse({ name: new FormData(form).get("name"), type });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.categories.$post({ json: parsed.data }))) form.reset();
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-2">
      <Label htmlFor={nameId}>Add {type === "income" ? "an income" : "an expense"} category</Label>
      <div className="flex gap-2">
        <Input id={nameId} name="name" placeholder={placeholders[type]} maxLength={FINANCE_NAME_MAX_LENGTH} />
        <Button type="submit" variant="outline" disabled={pending}>
          Add
        </Button>
      </div>
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </form>
  );
}

function CategoryRow({ category }: { category: ListedCategory }) {
  const { run, error, setError, pending } = useApiAction();
  const [renaming, setRenaming] = useState(false);
  const param = { id: category.id };

  function setArchived(archived: boolean) {
    return run(() => getApiClient().api.v1.categories[":id"].$patch({ param, json: { archived } }));
  }

  async function onRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const parsed = categoryRenameSchema.safeParse({ name: new FormData(event.currentTarget).get("name") });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message);
      return;
    }
    if (await run(() => getApiClient().api.v1.categories[":id"].$patch({ param, json: parsed.data }))) {
      setRenaming(false);
    }
  }

  return (
    <li className="flex flex-col gap-2 py-3">
      {renaming ? (
        <form onSubmit={onRename} className="flex gap-2">
          <Input
            name="name"
            aria-label="Category name"
            defaultValue={category.name}
            maxLength={FINANCE_NAME_MAX_LENGTH}
            autoFocus
          />
          <Button type="submit" size="sm" disabled={pending}>
            Save
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setRenaming(false)}>
            Cancel
          </Button>
        </form>
      ) : (
        <div className="flex items-center justify-between gap-4">
          <span className="font-medium">{category.name}</span>
          <div className="flex gap-1">
            <Button variant="ghost" size="sm" onClick={() => setRenaming(true)}>
              Rename
            </Button>
            {category.archived ? (
              <Button variant="ghost" size="sm" disabled={pending} onClick={() => void setArchived(false)}>
                Restore
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                disabled={pending}
                onClick={() => {
                  if (confirm(archiveConfirmation(category))) void setArchived(true);
                }}
              >
                Archive
              </Button>
            )}
            {category.deletable && (
              <DeleteButton
                confirmation={`Delete the category "${category.name}"? It has never been planned or used, so nothing else changes.`}
                disabled={pending}
                onConfirm={() => run(() => getApiClient().api.v1.categories[":id"].$delete({ param }))}
              />
            )}
          </div>
        </div>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}
