import { neon } from "@neondatabase/serverless";
import { env } from "./env.mjs";

let client = null;
export function sql(strings, ...values) {
  client ??= neon(env().DATABASE_URL);
  return client(strings, ...values);
}
