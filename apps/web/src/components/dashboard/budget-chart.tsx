"use client";

import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { budgetPlanText, type BudgetPlan } from "@/components/dashboard/dashboard-text";
import { ChartContainer, ChartLegend, ChartLegendContent, type ChartConfig } from "@/components/ui/chart";

const config = {
  plannedCents: { label: "Planned", color: "var(--chart-3)" },
  actualCents: { label: "Actual", color: "var(--chart-1)" },
} satisfies ChartConfig;

/** The chart takes no clicks or hover, so a click on it follows the Budget card's link; hence no tooltip. */
export function BudgetChart({ plan }: { plan: BudgetPlan }) {
  const data = [
    { type: "Income", ...plan.income },
    { type: "Expense", ...plan.expense },
  ];
  return (
    <div role="img" aria-label={budgetPlanText(plan)}>
      <ChartContainer config={config} aria-hidden="true" className="pointer-events-none aspect-auto h-40 w-full">
        <BarChart data={data} accessibilityLayer={false}>
          <CartesianGrid vertical={false} />
          <XAxis dataKey="type" tickLine={false} axisLine={false} />
          <ChartLegend content={<ChartLegendContent />} />
          <Bar dataKey="plannedCents" fill="var(--color-plannedCents)" radius={4} isAnimationActive={false} />
          <Bar dataKey="actualCents" fill="var(--color-actualCents)" radius={4} isAnimationActive={false} />
        </BarChart>
      </ChartContainer>
    </div>
  );
}
