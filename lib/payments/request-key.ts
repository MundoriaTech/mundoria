import { createHash } from "node:crypto";

type Json =
  | string
  | number
  | boolean
  | null
  | undefined
  | Json[]
  | { [key: string]: Json };
function canonical(value: Json): Json {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .filter((key) => value[key] !== undefined)
        .map((key) => [key, canonical(value[key])]),
    );
  return value;
}
/** Full payload hashing avoids truncating away distinguishing fields or exposing PII. */
export function paymentRequestKey(operation: string, payload: Json) {
  return `${operation.slice(0, 40)}_${createHash("sha256")
    .update(JSON.stringify(canonical(payload)))
    .digest("hex")}`;
}
