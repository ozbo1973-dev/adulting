"use client";

import { CartesianGrid, Line, LineChart, XAxis, YAxis } from "recharts";
import { lineChartText, type MonthEndPoint } from "@/components/dashboard/dashboard-text";
import { ChartContainer, type ChartConfig } from "@/components/ui/chart";

const shortMonth = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short" });

/**
 * A dashboard card's line of an amount at each month-end, such as Net Worth's, with its text version for screen
 * readers ("Net worth, June to November: $41,200 to $48,900"). The drawing itself is hidden from them.
 *
 * It takes no clicks or hover, so a click on it follows a `linksWholeCard` card's link; there's no tooltip for that
 * reason. `color` is a theme colour, `--chart-1` unless given. Nothing shows for an empty `series`.
 */
export function MonthEndLineChart({
  label,
  series,
  color = "var(--chart-1)",
}: {
  label: string;
  series: readonly MonthEndPoint[];
  color?: string;
}) {
  if (series.length === 0) return null;
  const config = { cents: { label, color } } satisfies ChartConfig;
  return (
    <figure className="m-0">
      <figcaption className="sr-only">{lineChartText(label, series)}</figcaption>
      <ChartContainer config={config} aria-hidden="true" className="pointer-events-none aspect-auto h-32 w-full">
        <LineChart data={[...series]} accessibilityLayer={false} margin={{ top: 8, right: 12, bottom: 0, left: 12 }}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="month"
            tickLine={false}
            axisLine={false}
            tickMargin={8}
            minTickGap={16}
            tickFormatter={(month: string) => shortMonth.format(new Date(`${month}-01T00:00:00Z`))}
          />
          <YAxis hide domain={["auto", "auto"]} />
          <Line
            dataKey="cents"
            type="monotone"
            stroke="var(--color-cents)"
            strokeWidth={2}
            // One month of data is a point, not a line.
            dot={series.length === 1 ? { r: 4, fill: "var(--color-cents)" } : false}
            isAnimationActive={false}
          />
        </LineChart>
      </ChartContainer>
    </figure>
  );
}
