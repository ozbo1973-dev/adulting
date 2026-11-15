"use client";

import { Bar, BarChart, CartesianGrid, XAxis } from "recharts";
import { budgetPlanText, type BudgetPlan } from "@/components/dashboard/dashboard-text";
import { ChartContainer, ChartLegend, ChartLegendContent, type ChartConfig } from "@/components/ui/chart";

const config = {
  plannedCents: { label: "Planned", color: "var(--chart-3)" },
  actualCents: { label: "Actual", color: "var(--chart-1)" },
} satisfies ChartConfig;

/**
 * This Budget Month's income and expense as bars, planned beside actual. Screen readers get `budgetPlanText` in
 * place of the bars. It has no tooltip: it sits under the Budget card's link, which takes its hovers and clicks.
 */
export function BudgetChart({ plan }: { plan: BudgetPlan }) {
  const data = [
    { type: "Income", ...plan.income },
    { type: "Expense", ...plan.expense },
  ];
  return (
    <div role="img" aria-label={budgetPlanText(plan)}>
      <ChartContainer config={config} className="aspect-auto h-40 w-full">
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
