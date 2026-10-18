"use client";

import type { Collection } from "@adulting/api";
import { useRouter } from "next/navigation";
import { NativeSelect } from "@/components/ui/native-select";
import { withCollection } from "./collection-href";

/** Chooses whether the page at `href` shows the whole Budget or one Collection. */
export function CollectionPicker({
  href,
  collectionId,
  collections,
}: {
  href: string;
  collectionId?: string;
  collections: Collection[];
}) {
  const router = useRouter();

  return (
    <NativeSelect
      aria-label="Collection"
      value={collectionId ?? ""}
      onChange={(event) => router.push(withCollection(href, event.target.value || undefined))}
      className="w-48"
    >
      <option value="">All collections</option>
      {collections.map((collection) => (
        <option key={collection.id} value={collection.id}>
          {collection.name}
        </option>
      ))}
    </NativeSelect>
  );
}
