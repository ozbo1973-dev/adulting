"use client";

import type { Category } from "@adulting/api";
import { CATEGORY_TYPES, type CategoryType } from "@adulting/shared";
import { FINANCE_NAME_MAX_LENGTH, categoryCreateSchema, categoryRenameSchema } from "@adulting/validation";
import { useState } from "react";
import { FormMessage } from "@/components/auth/form-parts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiClient } from "@/lib/api-client";
import { DeleteButton } from "./delete-button";
import { useApiAction } from "./use-api-action";

export const categoryTypeHeadings: Record<CategoryType, string> = { income: "Income", expense: "Expenses" };

const placeholders: Record<CategoryType, string> = { income: "e.g. Salary", expense: "e.g. Groceries" };

/** The Budget's income and expense Categories, with every change to them made in place. */
export function CategoryList({ categories }: { categories: Category[] }) {
  return (
    <div className="flex flex-col gap-6">
      {CATEGORY_TYPES.map((type) => {
        const ofType = categories.filter((category) => category.type === type);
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
    </div>
  );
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

function CategoryRow({ category }: { category: Category }) {
  const { run, error, setError, pending } = useApiAction();
  const [renaming, setRenaming] = useState(false);
  const param = { id: category.id };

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
            <DeleteButton
              confirmation={`Delete the category "${category.name}"? It's taken out of every month's plan.`}
              disabled={pending}
              onConfirm={() => run(() => getApiClient().api.v1.categories[":id"].$delete({ param }))}
            />
          </div>
        </div>
      )}
      {error && <FormMessage tone="error">{error}</FormMessage>}
    </li>
  );
}
