import { Hono } from "hono";
import { validate } from "../lib/validate.js";
import {
  ShareRequestSchema,
  type ApiError,
  type ShareResponse,
  type SharedConversation,
} from "@jevan/shared";
import { loadShare, saveShare } from "../services/shareStore.js";

const gone: ApiError = {
  error: {
    code: "TURN_NOT_FOUND",
    message: "That shared conversation has expired or never existed.",
    recoverable: false,
  },
};

export const shareRoutes = new Hono()
  .post("/", validate("json", ShareRequestSchema), async (c) => {
    const conversation = await saveShare(c.req.valid("json"));
    const body: ShareResponse = { id: conversation.id, url: `/s/${conversation.id}` };
    return c.json(body, 201);
  })
  .get("/:id", async (c) => {
    const found = await loadShare(c.req.param("id"));
    if (found === null) return c.json(gone, 404);
    const body: SharedConversation = found;
    return c.json(body);
  });
