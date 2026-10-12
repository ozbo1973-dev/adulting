import "server-only";
import { serverEnvSchema, type ServerEnv } from "@adulting/validation";

let env: ServerEnv | undefined;

export function getServerEnv(): ServerEnv {
  env ??= serverEnvSchema.parse(process.env);
  return env;
}
