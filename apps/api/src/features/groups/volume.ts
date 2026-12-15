import type { OpenAPIHono } from "@hono/zod-openapi"
import {
  and,
  asc,
  eq,
  exists,
  gt,
  inArray,
  isNull,
  ne,
  notExists,
  or,
  sql,
} from "drizzle-orm"
import {
  chapter,
  chapterGroup,
  chapterUploadSession,
  manga,
  mangaVolume,
  moderationAction,
} from "../../db/schema.js"
import { chapterPositionOrder, normalizeDecimal } from "../catalog/routes.js"
import {
  authorizeRead,
  lockChapterParent,
  recomputeMangaProjection,
  requireMangaAvailable,
  requirePermission,
  resolveVolume,
  type Dependencies,
} from "./chapter.js"
import {
  groupFailure,
  lockGroup,
  membershipFor,
  permissionsFor,
} from "./service.js"
import {
  getVolumeManagementRoute,
  updateChapterVolumesRoute,
} from "./volume-contract.js"

function chapterError(
  index: number,
  id: string,
  code: string,
  message: string,
  status: 404 | 409 = 409
): never {
  groupFailure(status, code, message, [
    { path: `chapters.${index}.id`, message: id },
  ])
}

const activeSession = (now: Date) =>
  or(
    eq(chapterUploadSession.state, "finalizing"),
    and(
      eq(chapterUploadSession.state, "open"),
      gt(chapterUploadSession.expiresAt, now)
    )
  )

export function registerVolumeRoutes(
  app: OpenAPIHono,
  dependencies: Dependencies
) {
  const { database, cache } = dependencies
  app.openapi(getVolumeManagementRoute, async (c) => {
    const actor = c.get("accountUserId")
    const { groupId, mangaId } = c.req.valid("param")
    const data = await database.transaction(async (tx) => {
      const isAdmin = await authorizeRead(tx, actor, groupId, mangaId)
      const [target] = await tx
        .select({
          numberingMode: manga.numberingMode,
          publicationState: manga.publicationState,
          moderationHiddenAt: manga.moderationHiddenAt,
        })
        .from(manga)
        .where(eq(manga.id, mangaId))
        .for("share")
      const group = await lockGroup(tx, groupId)
      const member = isAdmin
        ? undefined
        : await membershipFor(tx, groupId, actor)
      const canManageVolumes =
        (isAdmin || permissionsFor(group, member).canEditChapter) &&
        target!.publicationState !== "draft" &&
        (isAdmin || !target!.moderationHiddenAt)
      const now = dependencies.now?.() ?? new Date()
      const volumes = await tx
        .select({ id: mangaVolume.id, number: mangaVolume.number })
        .from(mangaVolume)
        .where(
          and(eq(mangaVolume.mangaId, mangaId), isNull(mangaVolume.deletedAt))
        )
        .orderBy(asc(mangaVolume.number), asc(mangaVolume.id))
      const rows = canManageVolumes
        ? await tx
            .select({
              id: chapter.id,
              volumeId: sql<
                string | null
              >`case when ${mangaVolume.deletedAt} is null then ${chapter.volumeId} else null end`.as(
                "volume_id"
              ),
              number: chapter.number,
              status: sql<"draft" | "hidden" | null>`case
            when ${chapter.moderationHiddenAt} is not null or ${chapter.publicationState} = 'hidden' then 'hidden'
            when ${chapter.publicationState} = 'draft' then 'draft' end`,
              version: chapter.version,
            })
            .from(chapter)
            .leftJoin(mangaVolume, eq(mangaVolume.id, chapter.volumeId))
            .where(
              and(
                eq(chapter.mangaId, mangaId),
                isNull(chapter.deletedAt),
                notExists(
                  tx
                    .select({ id: chapterUploadSession.chapterId })
                    .from(chapterUploadSession)
                    .where(
                      and(
                        eq(chapterUploadSession.chapterId, chapter.id),
                        activeSession(now)
                      )
                    )
                ),
                isAdmin
                  ? undefined
                  : and(
                      ne(chapter.publicationState, "hidden"),
                      isNull(chapter.moderationHiddenAt),
                      exists(
                        tx
                          .select({ id: chapterGroup.chapterId })
                          .from(chapterGroup)
                          .where(
                            and(
                              eq(chapterGroup.chapterId, chapter.id),
                              eq(chapterGroup.groupId, groupId)
                            )
                          )
                      )
                    )
              )
            )
            .orderBy(...chapterPositionOrder("asc", "volume"), asc(chapter.id))
        : []
      return {
        numberingMode: target!.numberingMode,
        canManageVolumes,
        volumes: volumes.map((v) => ({
          ...v,
          number: normalizeDecimal(v.number)!,
        })),
        chapters: rows.map((row) => ({
          id: row.id,
          volumeId: row.volumeId,
          version: row.version,
          number: normalizeDecimal(row.number),
          status: row.status ?? undefined,
        })),
      }
    })
    c.header("Cache-Control", "private, no-store")
    return c.json({ data }, 200)
  })

  app.openapi(updateChapterVolumesRoute, async (c) => {
    const actor = c.get("accountUserId")
    const { groupId, mangaId } = c.req.valid("param")
    const input = c.req.valid("json")
    const result = await database.transaction(async (tx) => {
      // Use the same content lock as chapter edits, finalize and moderation.
      // Lock and validate all selected chapters together, including the first.
      const context = await lockChapterParent(
        tx,
        actor,
        groupId,
        mangaId,
        input.chapters.length ? "chapters" : "manga"
      )
      requirePermission(context, "edit")
      const now = dependencies.now?.() ?? new Date()
      const ids = input.chapters.map((item) => item.id)
      const rows = ids.length
        ? await tx
            .select()
            .from(chapter)
            .where(
              and(
                eq(chapter.mangaId, mangaId),
                inArray(chapter.id, ids),
                isNull(chapter.deletedAt)
              )
            )
            .orderBy(asc(chapter.id))
            .for("update")
        : []
      const byId = new Map(rows.map((row) => [row.id, row]))
      const owned =
        !context.isAdmin && ids.length
          ? await tx
              .select({ id: chapterGroup.chapterId })
              .from(chapterGroup)
              .where(
                and(
                  inArray(chapterGroup.chapterId, ids),
                  eq(chapterGroup.groupId, groupId)
                )
              )
          : []
      const ownedIds = new Set(owned.map((row) => row.id))
      const sessions = ids.length
        ? await tx
            .select({ chapterId: chapterUploadSession.chapterId })
            .from(chapterUploadSession)
            .where(
              and(
                inArray(chapterUploadSession.chapterId, ids),
                activeSession(now)
              )
            )
            .for("update")
        : []
      const busy = new Set(sessions.map((s) => s.chapterId))
      input.chapters.forEach((item, index) => {
        const row = byId.get(item.id)
        if (
          !row ||
          (!context.isAdmin &&
            (!ownedIds.has(row.id) || row.publicationState === "hidden"))
        )
          chapterError(index, item.id, "NOT_FOUND", "Chapter not found", 404)
        if (!context.isAdmin && row.moderationHiddenAt)
          chapterError(
            index,
            item.id,
            "CONTENT_MODERATED",
            "Chapter is hidden by an administrator"
          )
        if (row.version !== item.expectedVersion)
          chapterError(
            index,
            item.id,
            "STALE_CHAPTER",
            `Chapter changed; current version is ${row.version}`
          )
        if (busy.has(row.id))
          chapterError(
            index,
            item.id,
            "CHAPTER_UPLOAD_ACTIVE",
            "Finish or cancel the chapter upload before changing its volume"
          )
      })
      requireMangaAvailable(context)
      const existing = await tx
        .select({ id: mangaVolume.id, number: mangaVolume.number })
        .from(mangaVolume)
        .where(
          and(eq(mangaVolume.mangaId, mangaId), isNull(mangaVolume.deletedAt))
        )
      const volumeIds = new Set(existing.map((v) => v.id))
      input.chapters.forEach((item, index) => {
        if (
          item.volume &&
          "id" in item.volume &&
          !volumeIds.has(item.volume.id)
        )
          chapterError(
            index,
            item.id,
            "VOLUME_NOT_FOUND",
            "Target volume does not belong to this manga or was deleted",
            404
          )
      })
      const volumes: Array<{ clientId: string; id: string; number: string }> =
        []
      for (const requested of input.volumes) {
        const volume = await resolveVolume(
          tx,
          mangaId,
          groupId,
          requested.number,
          actor,
          now
        )
        volumes.push({
          clientId: requested.clientId,
          id: volume!.id,
          number: normalizeDecimal(volume!.number)!,
        })
      }
      const created = new Map(volumes.map((v) => [v.clientId, v.id]))
      const moves = input.chapters.map((item, index) => ({
        index,
        row: byId.get(item.id)!,
        volumeId:
          item.volume === null
            ? null
            : "id" in item.volume
              ? item.volume.id
              : created.get(item.volume.clientId)!,
      }))
      const changed = moves.filter(
        (move) => move.row.volumeId !== move.volumeId
      )
      if (context.manga.numberingMode === "volume" && changed.length) {
        const defaults = await tx
          .select({
            id: chapter.id,
            number: chapter.number,
            language: chapter.language,
            volumeId: chapter.volumeId,
          })
          .from(chapter)
          .where(
            and(
              eq(chapter.mangaId, mangaId),
              isNull(chapter.deletedAt),
              eq(chapter.isDefault, true)
            )
          )
        const destinations = new Map(
          changed.map((move) => [move.row.id, move.volumeId])
        )
        const positions = new Map<string, string>()
        for (const row of defaults) {
          const volumeId = destinations.has(row.id)
            ? destinations.get(row.id)!
            : row.volumeId
          if (row.number === null || volumeId === null) continue
          const key = JSON.stringify([
            row.language,
            volumeId,
            normalizeDecimal(row.number),
          ])
          const other = positions.get(key)
          if (other) {
            const move = changed.find(
              (m) => m.row.id === row.id || m.row.id === other
            )!
            chapterError(
              move.index,
              move.row.id,
              "DEFAULT_CHAPTER_CONFLICT",
              "A default release already exists at the target position"
            )
          }
          positions.set(key, row.id)
        }
        // Free old reading slots inside this transaction so swaps do not hit the
        // immediate unique index. Never change isDefault or chapter numbers.
        await tx
          .update(chapter)
          .set({ volumeId: null })
          .where(
            inArray(
              chapter.id,
              changed.map((m) => m.row.id)
            )
          )
      }
      if (changed.length) {
        const destinations = sql`case ${chapter.id} ${sql.join(
          changed.map(
            (move) => sql`when ${move.row.id}::uuid then ${move.volumeId}::uuid`
          ),
          sql` `
        )} end`
        await tx
          .update(chapter)
          .set({
            volumeId: destinations,
            version: sql`${chapter.version} + 1`,
            updatedAt: now,
          })
          .where(
            inArray(
              chapter.id,
              changed.map((move) => move.row.id)
            )
          )
        await tx.insert(moderationAction).values(
          changed.map((move) => ({
            actorUserId: actor,
            action: "chapter.volume_updated",
            targetKind: "chapter" as const,
            targetId: move.row.id,
            reason: "chapter volume updated",
            before: {
              mangaId,
              volumeId: move.row.volumeId,
              version: move.row.version,
            },
            after: {
              mangaId,
              volumeId: move.volumeId,
              version: move.row.version + 1,
            },
            createdAt: now,
          }))
        )
        await recomputeMangaProjection(tx, mangaId, now)
      }
      return {
        dirty: changed.length > 0 || volumes.some((v) => !volumeIds.has(v.id)),
        data: {
          volumes,
          chapters: moves.map((move) => ({
            id: move.row.id,
            volumeId: move.volumeId,
            version:
              move.row.version + (move.row.volumeId === move.volumeId ? 0 : 1),
          })),
        },
      }
    })
    if (result.dirty) await cache.invalidateCatalog()
    return c.json({ data: result.data }, 200)
  })
}
