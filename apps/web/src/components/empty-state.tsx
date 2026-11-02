import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";

/** A short message in a muted card, where a list or figure would be when there's nothing to show. */
export function EmptyState({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <Card className={cn("gap-0 border-dashed bg-muted/40 py-4 shadow-none", className)}>
      <CardContent className="px-4">
        <p className="text-sm text-muted-foreground">{children}</p>
      </CardContent>
    </Card>
  );
}
