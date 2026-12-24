import { z } from 'zod'

const id = z.number().int().positive()
const text = z.string().nullish().transform(v=>v ?? '')
const common = z.object({
  title:text, content:text, category:text, summary:text,
  is_pinned:z.union([z.boolean(),z.literal(0),z.literal(1)]).nullish().transform(v=>Number(!!v)),
})
export const noteSchema = common.extend({
  id, revision:z.number().int().nonnegative(),
  is_voice:z.number().nullish(), created_at:text, updated_at:text,
})
export const listSchema = z.object({data:z.array(noteSchema),hasMore:z.boolean()})
export const backupSchema = z.object({
  formatVersion:z.union([z.literal(1),z.literal(2)]).optional(),
  notes:z.array(z.looseObject({
    title:z.string().nullable().optional(), content:z.string().nullable().optional(),
    deleted_at:z.string().nullish()
  }).refine(row=>'title' in row || 'content' in row)),
})
export type Note = z.infer<typeof noteSchema>
