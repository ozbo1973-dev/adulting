import { validator } from "hono/validator";
import type { z } from "zod";

export function jsonBody<T extends z.ZodType>(schema: T) {
  return validator("json", (value, c) => {
    const result = schema.safeParse(value);
    if (!result.success) {
      return c.json({ error: "invalid_body", issues: result.error.issues } as const, 400);
    }
    return result.data as z.output<T>;
  });
}

export function queryParams<T extends z.ZodType>(schema: T) {
  return validator("query", (value, c) => {
    const result = schema.safeParse(value);
    if (!result.success) {
      return c.json({ error: "invalid_query", issues: result.error.issues } as const, 400);
    }
    return result.data as z.output<T>;
  });
}
