import { validator } from "hono/validator";
import { z } from "zod";

const idSchema = z.uuid();

/** Whether `value` could be the id of a row; anything else names nothing. */
export function isId(value: string) {
  return idSchema.safeParse(value).success;
}

/** Route parameters checked by `schema`. Ones that can't name anything are a 404, as is another user's. */
export function routeParams<T extends z.ZodType>(schema: T) {
  return validator("param", (value: Record<string, string>, c) => {
    const result = schema.safeParse(value);
    if (!result.success) return c.json({ error: "not_found" } as const, 404);
    return result.data as z.output<T>;
  });
}

/** The `:id` route parameter. */
export function idParam() {
  return routeParams(z.object({ id: idSchema }));
}
