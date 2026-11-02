import { Badge } from "@/components/ui/badge";

/** What archiving a Category means, wherever it's explained: it keeps its past, but takes nothing new (ADR 0004). */
export const ARCHIVED_NOTE =
  "An archived category keeps its planned amounts and transactions, but can't be planned or used for new transactions.";

/** Marks an archived Category wherever its history shows. */
export function ArchivedMark() {
  return (
    <Badge variant="secondary" title={ARCHIVED_NOTE} className="font-normal">
      archived
    </Badge>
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
