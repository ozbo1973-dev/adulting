/** The API refuses `what` too, in `support-access-limits.ts`. */
export function NotDuringSupportAccess({ what }: { what: string }) {
  return (
    <p className="text-sm text-muted-foreground">Using Support Access, you can&apos;t {what}. Only the user can.</p>
  );
}
