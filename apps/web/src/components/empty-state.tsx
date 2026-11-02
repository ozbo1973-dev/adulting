import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/**
 * A short message in a muted card, where a list or figure would be when there's nothing to show, or as a quiet
 * notice (`role="status"`).
 */
export function EmptyState({
  className,
  role,
  children,
}: {
  className?: string;
  role?: React.AriaRole;
  children: React.ReactNode;
}) {
  return (
    <Card role={role} className={cn("gap-0 border-dashed bg-muted/40 py-4 shadow-none", className)}>
      <CardContent className="px-4">
        <p className="text-sm text-muted-foreground">{children}</p>
      </CardContent>
    </Card>
  );
}
