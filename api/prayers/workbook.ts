import { z } from "zod";
import { categories } from "./validation";

export const prayerWorkbookSort = {
  content: "contentKey",
  sender: "requesterNameKey",
  category: "category",
  receivedOn: "receivedOn",
  state: "state",
  visibility: "visibility",
} as const;

export const prayerWorkbookQuery = z.strictObject({
  view: z.enum(["sheet", "shared-search"]),
  q: z.string().max(100).optional(),
  state: z.enum(["all", "active", "open", "shared", "closed", "cancelled"]).optional(),
  category: z.enum(categories).optional(),
  visibility: z.enum(["all", "shared", "pastoral"]).optional(),
  sort: z.enum(Object.keys(prayerWorkbookSort) as (keyof typeof prayerWorkbookSort)[]).optional(),
  direction: z.enum(["asc", "desc"]).optional(),
  limit: z.number().int().min(1).max(100).optional(),
  cursor: z.string().min(1).max(4096).optional(),
});
