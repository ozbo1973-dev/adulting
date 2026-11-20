/**
 * Shown in place of what an Administrator using Support Access can't do (the API refuses it too, in
 * `support-access-limits.ts`): changing how the user signs in or who is in their Household.
 */
export function NotDuringSupportAccess({ what }: { what: string }) {
  return <p className="text-sm text-muted-foreground">Using Support Access, you can&apos;t {what}. Only the user can.</p>;
}
