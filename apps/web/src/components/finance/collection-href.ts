// Pages that show the whole Budget or one Collection take it as `?collectionId=`; used on server and client.

export function withCollection(href: string, collectionId?: string) {
  if (!collectionId) return href;
  return `${href}${href.includes("?") ? "&" : "?"}collectionId=${collectionId}`;
}
