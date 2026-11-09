/**
 * Where signing in or up leads: an invite's page when they came from its link, `?invite=` carrying its token and
 * `?next=` a path handed between the sign-in and sign-up pages, else the dashboard. Only invite pages are honoured,
 * so a crafted link can't send someone elsewhere after they sign in.
 */
export function signInDestination(invite: string | string[] | undefined, next: string | string[] | undefined) {
  if (typeof invite === "string" && invite !== "") return `/invite/${encodeURIComponent(invite)}`;
  if (typeof next === "string" && /^\/invite\/[\w%-]+$/.test(next)) return next;
  return "/";
}
