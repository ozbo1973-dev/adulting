import { validator } from "hono/validator";
import { z } from "zod";

const idSchema = z.uuid();

/** Whether `value` could be the id of a row; anything else names nothing. */
export function isId(value: string) {
  return idSchema.safeParse(value).success;
}

/** The `:id` route parameter. An id that can't exist is a 404, as is one that belongs to another user. */
export function idParam() {
  return validator("param", (value: Record<string, string>, c) => {
    const id = idSchema.safeParse(value.id);
    if (!id.success) return c.json({ error: "not_found" } as const, 404);
    return { id: id.data };
  });
}
