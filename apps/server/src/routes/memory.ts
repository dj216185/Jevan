import { Hono } from "hono";
import {
  LanguageSchema,
  MemoryDeleteSchema,
  MemorySettingsSchema,
  MemoryUpsertSchema,
  type Language,
  type MemoryResponse,
} from "@jevan/shared";
import { validate } from "../lib/validate.js";
import {
  forgetAll,
  forgetItem,
  forgetKind,
  memoryView,
  setMemoryEnabled,
  upsertPinnedMemory,
} from "../services/memory.js";
import { memoryIdentityFromRequest } from "./memoryIdentity.js";

function requestLanguage(value: string | undefined): Language {
  const parsed = LanguageSchema.safeParse(value?.toLowerCase());
  return parsed.success ? parsed.data : "en";
}

export const memoryRoutes = new Hono()
  .get("/", async (c) => {
    const identity = await memoryIdentityFromRequest(c, null);
    const body: MemoryResponse = {
      memory: await memoryView(identity, requestLanguage(c.req.header("x-language"))),
    };
    return c.json(body);
  })
  .patch("/", validate("json", MemorySettingsSchema), async (c) => {
    const identity = await memoryIdentityFromRequest(c, null);
    await setMemoryEnabled(identity, c.req.valid("json").enabled);
    return c.json({
      memory: await memoryView(identity, requestLanguage(c.req.header("x-language"))),
    } satisfies MemoryResponse);
  })
  .put("/", validate("json", MemoryUpsertSchema), async (c) => {
    const identity = await memoryIdentityFromRequest(c, null);
    const { value, itemId } = c.req.valid("json");
    await upsertPinnedMemory(identity, value, itemId);
    return c.json({
      memory: await memoryView(identity, requestLanguage(c.req.header("x-language"))),
    } satisfies MemoryResponse);
  })
  .delete("/", validate("query", MemoryDeleteSchema), async (c) => {
    const identity = await memoryIdentityFromRequest(c, null);
    const { itemId, kind } = c.req.valid("query");
    if (itemId !== undefined) await forgetItem(identity, itemId);
    else if (kind !== undefined) await forgetKind(identity, kind);
    else await forgetAll(identity);
    return c.json({
      memory: await memoryView(identity, requestLanguage(c.req.header("x-language"))),
    } satisfies MemoryResponse);
  });
