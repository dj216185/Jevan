import type { Context } from "hono";
import { HTTPException } from "hono/http-exception";
import type { ApiError } from "@jevan/shared";

/**
 * Session identity. Read from the X-Session-Id header the client sets on every
 * call; a request without one cannot be attributed to a conversation's memory
 * or rate-limit bucket, so it is a client bug and gets a typed 400.
 */
export function requireSessionId(c: Context): string {
  const header = c.req.header("x-session-id");
  if (header !== undefined && header.length >= 8 && header.length <= 128) return header;

  const body: ApiError = {
    error: {
      code: "BAD_REQUEST",
      message: "Missing or malformed X-Session-Id header.",
      recoverable: false,
    },
  };
  throw new HTTPException(400, { res: Response.json(body, { status: 400 }) });
}
