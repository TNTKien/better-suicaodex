import { createRoute, z } from "@hono/zod-openapi"
import { ApiErrorSchema, IdSchema } from "../../shared/contract.js"
import { ChapterDecimalSchema } from "./chapter-contract.js"

export const isChapterVolumeUpdate = (method: string, path: string) =>
  method === "PATCH" &&
  /^\/v1\/contribution\/groups\/[^/]+\/manga\/[^/]+\/chapter-volumes$/.test(
    path
  )

const clientId = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9_-]+$/)
const inputId = IdSchema.transform((value) => value.toLowerCase())
const volume = z.object({ id: IdSchema, number: z.string() })
const chapterVolume = z.object({
  id: IdSchema,
  volumeId: z.union([IdSchema, z.null()]),
  version: z.number().int().positive(),
})
export const ChapterVolumesInputSchema = z
  .object({
    volumes: z
      .array(z.object({ clientId, number: ChapterDecimalSchema }).strict())
      .max(100)
      .default([]),
    chapters: z
      .array(
        z
          .object({
            id: inputId,
            expectedVersion: z.number().int().positive(),
            volume: z.union([
              z.object({ id: inputId }).strict(),
              z.object({ clientId }).strict(),
              z.null(),
            ]),
          })
          .strict()
      )
      .max(1000)
      .default([]),
  })
  .strict()
  .superRefine((value, ctx) => {
    if (!value.volumes.length && !value.chapters.length)
      ctx.addIssue({
        code: "custom",
        path: ["chapters"],
        message: "At least one change is required",
      })
    const clients = new Set<string>()
    const numbers = new Set<string>()
    value.volumes.forEach((v, index) => {
      if (clients.has(v.clientId) || numbers.has(v.number))
        ctx.addIssue({
          code: "custom",
          path: ["volumes", index],
          message: "Duplicate volume client ID or number",
        })
      clients.add(v.clientId)
      numbers.add(v.number)
    })
    const ids = new Set<string>()
    value.chapters.forEach((c, index) => {
      if (ids.has(c.id))
        ctx.addIssue({
          code: "custom",
          path: ["chapters", index, "id"],
          message: "Duplicate chapter ID",
        })
      ids.add(c.id)
      if (c.volume && "clientId" in c.volume && !clients.has(c.volume.clientId))
        ctx.addIssue({
          code: "custom",
          path: ["chapters", index, "volume"],
          message: "Unknown new volume reference",
        })
    })
  })
  .openapi("ChapterVolumesInput")
export type ChapterVolumesInput = z.infer<typeof ChapterVolumesInputSchema>

export const VolumeManagementSchema = z
  .object({
    numberingMode: z.enum(["global", "volume"]),
    canManageVolumes: z.boolean(),
    volumes: z.array(volume),
    chapters: z.array(
      chapterVolume.extend({
        number: z.string().nullable(),
        status: z.enum(["draft", "hidden"]).optional(),
      })
    ),
  })
  .openapi("VolumeManagement")

const params = z.object({ groupId: inputId, mangaId: inputId })
const root = "/v1/contribution/groups/{groupId}/manga/{mangaId}"
const response = (schema: z.ZodType) => ({
  description: "Success",
  content: { "application/json": { schema } },
})
const errors = {
  400: response(ApiErrorSchema),
  401: response(ApiErrorSchema),
  403: response(ApiErrorSchema),
  404: response(ApiErrorSchema),
  409: response(ApiErrorSchema),
  413: response(ApiErrorSchema),
}
export const getVolumeManagementRoute = createRoute({
  method: "get",
  path: `${root}/volumes`,
  tags: ["Chapter management"],
  request: { params },
  responses: {
    200: response(z.object({ data: VolumeManagementSchema })),
    ...errors,
  },
})
export const updateChapterVolumesRoute = createRoute({
  method: "patch",
  path: `${root}/chapter-volumes`,
  tags: ["Chapter management"],
  request: {
    params,
    body: {
      required: true,
      content: { "application/json": { schema: ChapterVolumesInputSchema } },
    },
  },
  responses: {
    200: response(
      z.object({
        data: z.object({
          volumes: z.array(volume.extend({ clientId })),
          chapters: z.array(chapterVolume),
        }),
      })
    ),
    ...errors,
  },
})
