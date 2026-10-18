// Pages that show the whole Budget or one Collection take it as `?collectionId=`; used on server and client.

/** `href` for one Collection, given its `collectionId`, or for the whole Budget without one. */
export function withCollection(href: string, collectionId?: string) {
  if (!collectionId) return href;
  return `${href}${href.includes("?") ? "&" : "?"}collectionId=${collectionId}`;
}
