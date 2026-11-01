/** What an archived Category's history shows: it keeps its past, but takes nothing new (ADR 0004). */
const ARCHIVED_NOTE = "Archived: it keeps its planned amounts and transactions, but takes no new ones.";

/** Marks an archived Category wherever its history shows. */
export function ArchivedMark() {
  return (
    <span title={ARCHIVED_NOTE} className="rounded-sm bg-muted px-1 text-xs font-normal text-muted-foreground">
      archived
    </span>
  );
}

/** A Category's name, marked when it's archived. */
export function CategoryName({ category }: { category: { name: string; archived: boolean } }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {category.name}
      {category.archived && <ArchivedMark />}
    </span>
  );
}
