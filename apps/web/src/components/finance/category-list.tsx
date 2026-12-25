"use client";

import type { ListedCategory } from "@adulting/api";
import { CATEGORY_TYPES, byStanding, formatMonth, type CategoryType } from "@adulting/shared";
import { FINANCE_NAME_MAX_LENGTH, categoryCreateSchema, categoryRenameSchema } from "@adulting/validation";
import { useState } from "react";
import { FormMessage } from "@/components/forms/form-message";
import { EmptyState } from "@/components/empty-state";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { getApiClient } from "@/lib/api-client";
import { ARCHIVED_NOTE } from "./archived-mark";
import { categoryTypeHeadings } from "./category-figures";
import { DeleteButton } from "@/components/forms/delete-button";
import { useApiAction } from "@/components/forms/use-api-action";
import { ConfirmButton } from "@/components/forms/use-confirm";

const placeholders: Record<CategoryType, string> = { income: "e.g. Salary", expense: "e.g. Groceries" };

/** The Budget's income and expense Categories, archived ones apart, with every change to them made in place. */
export function CategoryList({ categories }: { categories: ListedCategory[] }) {
  const { active, archived } = byStanding(categories);
  return (
    <div className="flex flex-col gap-6">
      {CATEGORY_TYPES.map((type) => {
        const ofType = active[type];
        return (
          <Card key={type}>
            <CardHeader>
              <h2 className="text-lg font-semibold">{categoryTypeHeadings[type]}</h2>
            </CardHeader>
            <CardContent className="flex flex-col gap-4">
              {ofType.length === 0 ? (
                <EmptyState>No {type} categories yet.</EmptyState>
              ) : (
                <ul className="flex flex-col divide-y">
                  {ofType.map((category) => (
                    <CategoryRow key={category.id} category={category} />
                  ))}
                </ul>
              )}
              <NewCategoryForm type={type} />
            </CardContent>
          </Card>
        );
      })}
      {archived.length > 0 && (
        <Card>
          <CardHeader>
            <h2 className="text-lg font-semibold">Archived</h2>
            <CardDescription>{ARCHIVED_NOTE}</CardDescription>
          </CardHeader>
          <CardContent>
            <ul aria-label="Archived categories" className="flex flex-col divide-y">
              {archived.map((category) => (
                <CategoryRow key={category.id} category={category} />
              ))}
            </ul>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

/** What the user confirms before archiving `category`, naming the later months that still plan it. */
function archiveConfirmation({ name, plannedLater }: ListedCategory) {
  const archiving = `Archive the category "${name}"? ${ARCHIVED_NOTE}`;
  if (plannedLater.length === 0) return archiving;
  const months = plannedLater.map(formatMonth).join(", ");
  return `${archiving}\n\nIt's still planned in ${months}. Remove it from ${plannedLater.length === 1 ? "that month's plan" : "those months' plans"} if you no longer need it there.`;
}

function NewCategoryForm({ type }: { type: CategoryType }) {
  const { submit, error, pending } = useApiAction();
  const nameId = `new-category-${type}`;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const saved = await submit(categoryCreateSchema, { name: new FormData(form).get("name"), type }, (json) =>
      getApiClient().api.v1.categories.$post({ json }),
    );
    if (saved) form.reset();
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
  const { run, submit, error, pending } = useApiAction();
  const [renaming, setRenaming] = useState(false);
  const param = { id: category.id };

  function setArchived(archived: boolean) {
    return run(() => getApiClient().api.v1.categories[":id"].$patch({ param, json: { archived } }));
  }

  async function onRename(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const saved = await submit(categoryRenameSchema, { name: new FormData(event.currentTarget).get("name") }, (json) =>
      getApiClient().api.v1.categories[":id"].$patch({ param, json }),
    );
    if (saved) setRenaming(false);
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
              <ConfirmButton
                variant="ghost"
                size="sm"
                disabled={pending}
                confirmation={{
                  title: "Archive category?",
                  message: archiveConfirmation(category),
                  confirmLabel: "Archive",
                  destructive: false,
                }}
                onConfirm={() => setArchived(true)}
              >
                Archive
              </ConfirmButton>
            )}
            {category.deletable && (
              <DeleteButton
                what="category"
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
