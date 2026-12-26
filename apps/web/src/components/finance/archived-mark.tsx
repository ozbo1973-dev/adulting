import { Badge } from "@/components/ui/badge";

/** Used wherever archiving a Category is explained (ADR 0004). */
export const ARCHIVED_NOTE =
  "An archived category keeps its planned amounts and transactions, but can't be planned or used for new transactions.";

export function ArchivedMark() {
  return (
    <Badge variant="secondary" title={ARCHIVED_NOTE} className="font-normal">
      archived
    </Badge>
  );
}

export function CategoryName({ category }: { category: { name: string; archived: boolean } }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {category.name}
      {category.archived && <ArchivedMark />}
    </span>
  );
}
