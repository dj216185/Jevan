import { zValidator } from "@hono/zod-validator";
import type { ValidationTargets } from "hono";
import type { ZodSchema } from "zod";
import type { ApiError } from "@jevan/shared";

/**
 * zValidator with a typed failure body.
 *
 * The default @hono/zod-validator handler serialises a raw ZodError and returns
 * it directly, bypassing app.onError entirely. That breaks the contract the
 * frontend relies on — every failure is a typed ApiError — so the client's
 * error parser would choke on a shape it has never seen. This wrapper is the
 * single place that gets fixed instead of every route remembering to.
 */
export function validate<T extends ZodSchema, Target extends keyof ValidationTargets>(
  target: Target,
  schema: T,
) {
  return zValidator(target, schema, (result, c) => {
    if (result.success) return;
    const first = result.error.issues[0];
    const where = first?.path.join(".") ?? String(target);
    const body: ApiError = {
      error: {
        code: "BAD_REQUEST",
        message: first === undefined ? "Invalid request." : `${where}: ${first.message}`,
        recoverable: false,
      },
    };
    return c.json(body, 400);
  });
}
