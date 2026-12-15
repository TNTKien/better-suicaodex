import {
  afterAll,
  beforeAll,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from "bun:test"
import { fileURLToPath } from "node:url"
import { addHours, subHours } from "date-fns"
import { and, eq, inArray } from "drizzle-orm"
import { migrate } from "drizzle-orm/node-postgres/migrator"
import { v7 as uuidv7 } from "uuid"
import { createApp } from "../../src/app"
import { createDatabase } from "../../src/db/client"
import {
  chapter,
  chapterGroup,
  chapterPage,
  chapterUploadSession,
  manga,
  mangaGroup,
  mangaVolume,
  member,
  moderationAction,
  organization,
  translationGroupMemberProfile,
  translationGroupProfile,
  user,
  userProfile,
} from "../../src/db/schema"
import type { Auth } from "../../src/features/account/auth"
import type { BusinessCache } from "../../src/shared/cache"
import { VolumeManagementSchema } from "../../src/features/groups/volume-contract"

setDefaultTimeout(120_000)
const origin = "http://localhost:3000"
const actor = uuidv7(),
  admin = uuidv7(),
  reader = uuidv7(),
  outsider = uuidv7()
const group = uuidv7(),
  otherGroup = uuidv7()
const actorMember = uuidv7()
const mangaIds: string[] = []
let connection: ReturnType<typeof createDatabase>
let app: ReturnType<typeof createApp>
let invalidations = 0
let storageCalls = 0
const base = (id: string) => `/v1/contribution/groups/${group}/manga/${id}`
function request(
  id: string,
  body?: unknown,
  who = actor,
  requestOrigin = origin
) {
  return app.request(
    base(id) + (body === undefined ? "/volumes" : "/chapter-volumes"),
    {
      method: body === undefined ? "GET" : "PATCH",
      headers: {
        Authorization: `Bearer ${who}`,
        Origin: requestOrigin,
        "Content-Type": "application/json",
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }
  )
}
async function fixture(mode: "global" | "volume" = "volume") {
  const id = uuidv7()
  await connection.db.insert(manga).values({
    id,
    ownerGroupId: group,
    title: "Volume fixture",
    searchTitle: "volume fixture",
    slug: `volume-${id}`,
    originalLanguage: "ja",
    status: "ongoing",
    contentRating: "safe",
    publicationState: "published",
    numberingMode: mode,
    publishedAt: new Date(),
  })
  mangaIds.push(id)
  await connection.db.insert(mangaGroup).values({ mangaId: id, groupId: group })
  const volumes = await connection.db
    .insert(mangaVolume)
    .values(
      [1, 2, 3].map((number) => ({ mangaId: id, number: String(number) }))
    )
    .returning({ id: mangaVolume.id, number: mangaVolume.number })
  const add = async (
    patch: Partial<typeof chapter.$inferInsert> = {},
    groups = [group]
  ) => {
    const [row] = await connection.db
      .insert(chapter)
      .values({
        id: uuidv7(),
        mangaId: id,
        ownerGroupId: groups[0]!,
        numberingMode: mode,
        volumeId: volumes[0]!.id,
        number: "1",
        language: "vi",
        isDefault: true,
        title: "Fixture chapter",
        pageCount: 1,
        availablePageCount: 1,
        pagesVersion: 7,
        isFull: true,
        publicationState: "published",
        publishedAt: new Date(),
        ...patch,
      })
      .returning()
    await connection.db
      .insert(chapterGroup)
      .values(groups.map((groupId) => ({ chapterId: row!.id, groupId })))
    return row!
  }
  return { id, volumes, add }
}
const change = (
  row: { id: string; version: number },
  volumeId: string | null
) => ({
  id: row.id,
  expectedVersion: row.version,
  volume: volumeId ? { id: volumeId } : null,
})
async function stored(id: string) {
  return (
    await connection.db.select().from(chapter).where(eq(chapter.id, id))
  )[0]!
}

describe.serial("bulk volume management", () => {
  beforeAll(async () => {
    const url = process.env.TEST_DATABASE_URL
    if (
      !url ||
      url === process.env.DATABASE_URL ||
      !new URL(url).pathname.includes("test")
    )
      throw new Error("A dedicated TEST_DATABASE_URL is required")
    connection = createDatabase(url)
    await migrate(connection.db, {
      migrationsFolder: fileURLToPath(
        new URL("../../drizzle", import.meta.url)
      ),
    })
    for (const id of [actor, admin, reader, outsider]) {
      await connection.db.insert(user).values({
        id,
        name: "Volume test",
        email: `volume-${id}@example.test`,
        role: id === admin ? "admin" : "user",
      })
      await connection.db.insert(userProfile).values({ userId: id })
    }
    for (const id of [group, otherGroup]) {
      await connection.db.insert(organization).values({
        id,
        name: "Volume group",
        slug: `volume-${id}`,
        createdAt: new Date(),
      })
      await connection.db.insert(translationGroupProfile).values({
        organizationId: id,
        approvalStatus: "approved",
        publicationState: "published",
      })
    }
    for (const [userId, memberId, canEdit] of [
      [actor, actorMember, true],
      [reader, uuidv7(), false],
    ] as const) {
      await connection.db.insert(member).values({
        id: memberId,
        organizationId: group,
        userId,
        role: "member",
        createdAt: new Date(),
      })
      await connection.db
        .insert(translationGroupMemberProfile)
        .values({ memberId, canEditChapter: canEdit })
    }
    // Exercise the real application middleware while substituting session lookup only.
    const auth = {
      api: {
        getSession: async ({ headers }: { headers: Headers }) => {
          const id = headers.get("Authorization")?.replace("Bearer ", "")
          return [actor, admin, reader, outsider].includes(id ?? "")
            ? { user: { id, name: "Volume test" } }
            : null
        },
      },
    } as unknown as Auth
    const cache = {
      invalidateCatalog: async () => {
        invalidations++
        return true
      },
    } as unknown as BusinessCache
    app = createApp({
      auth,
      account: { database: connection.db },
      catalog: {
        database: connection.db,
        assetBaseUrl: "https://assets.example.test",
        cache,
      },
      webOrigin: origin,
      logger: () => undefined,
      chapterStorage: {
        put: async () => {
          storageCalls++
        },
        copyToPublic: async () => {
          storageCalls++
        },
      } as never,
    })
  })
  afterAll(async () => {
    if (!connection) return
    try {
      await connection.db
        .delete(moderationAction)
        .where(
          inArray(moderationAction.actorUserId, [
            actor,
            admin,
            reader,
            outsider,
          ])
        )
      if (mangaIds.length)
        await connection.db.delete(manga).where(inArray(manga.id, mangaIds))
      await connection.db
        .delete(member)
        .where(inArray(member.organizationId, [group, otherGroup]))
      await connection.db
        .delete(organization)
        .where(inArray(organization.id, [group, otherGroup]))
      await connection.db
        .delete(user)
        .where(inArray(user.id, [actor, admin, reader, outsider]))
    } finally {
      await connection.pool.end()
    }
  })

  test("aggregate includes empty volumes, stable decimal order and only the caller's manageable chapters", async () => {
    const f = await fixture()
    const a = await f.add({ number: "2.5" })
    const b = await f.add({
      number: "10",
      publicationState: "draft",
      publishedAt: null,
    })
    const shared = await f.add({ number: null, isDefault: false }, [
      group,
      otherGroup,
    ])
    const foreign = await f.add({ number: "99" }, [otherGroup])
    const hidden = await f.add({ number: "11", publicationState: "hidden" })
    const moderated = await f.add({
      number: "2.5",
      isDefault: false,
      moderationHiddenAt: new Date(),
    })
    const deleted = await f.add({ number: "13", deletedAt: new Date() })
    const [removedVolume] = await connection.db
      .insert(mangaVolume)
      .values({ mangaId: f.id, number: "4", deletedAt: new Date() })
      .returning()
    const unassigned = await f.add({
      number: null,
      volumeId: removedVolume!.id,
    })
    const response = await request(f.id)
    expect(response.status).toBe(200)
    expect(response.headers.get("Cache-Control")).toContain("no-store")
    const raw = (await response.json()).data
    const data = VolumeManagementSchema.parse(raw)
    expect(Object.keys(raw).sort()).toEqual([
      "canManageVolumes",
      "chapters",
      "numberingMode",
      "volumes",
    ])
    expect(raw.chapters[0]).toEqual({
      id: a.id,
      number: "2.5",
      volumeId: a.volumeId,
      version: a.version,
    })
    expect(data.chapters.map((c) => c.id)).toEqual([
      a.id,
      b.id,
      shared.id,
      unassigned.id,
    ])
    expect(raw.volumes).toEqual(
      f.volumes.map((v, i) => ({ id: v.id, number: String(i + 1) }))
    )
    expect(
      raw.chapters.find((c: { id: string }) => c.id === shared.id)
    ).toEqual({
      id: shared.id,
      number: null,
      volumeId: shared.volumeId,
      version: shared.version,
    })
    expect(data.chapters.find((c) => c.id === b.id)?.status).toBe("draft")
    expect(data.chapters.at(-1)!.volumeId).toBeNull()
    const adminData = (await (await request(f.id, undefined, admin)).json())
      .data
    expect(adminData.chapters.map((c: { id: string }) => c.id)).toEqual(
      expect.arrayContaining([foreign.id, hidden.id, moderated.id])
    )
    expect(adminData.chapters.map((c: { id: string }) => c.id)).not.toContain(
      deleted.id
    )
    expect(
      adminData.chapters.find((c: { id: string }) => c.id === moderated.id)
    ).toEqual({
      id: moderated.id,
      number: "2.5",
      volumeId: moderated.volumeId,
      version: moderated.version,
      status: "hidden",
    })
    const readOnly = (await (await request(f.id, undefined, reader)).json())
      .data
    expect(readOnly.canManageVolumes).toBe(false)
    expect(readOnly.chapters).toEqual([])
  })

  test("creates/reuses volumes, moves and unassigns chapters without touching images or default releases", async () => {
    const f = await fixture("global")
    const a = await f.add({ number: "1.5" })
    const b = await f.add({ number: null })
    const alternate = await f.add({ number: "1.5", isDefault: false }, [
      otherGroup,
      group,
    ])
    await connection.db.insert(chapterPage).values({
      chapterId: a.id,
      position: 0,
      originalKey: `test/${a.id}.webp`,
      width: 100,
      height: 200,
    })
    const beforePages = await connection.db
      .select()
      .from(chapterPage)
      .where(eq(chapterPage.chapterId, a.id))
    const before = invalidations
    const response = await request(f.id, {
      volumes: [
        { clientId: "new", number: "4.500" },
        { clientId: "existing", number: "2.000" },
      ],
      chapters: [
        { id: a.id, expectedVersion: a.version, volume: { clientId: "new" } },
        change(b, null),
        {
          id: alternate.id,
          expectedVersion: 1,
          volume: { clientId: "existing" },
        },
      ],
    })
    expect(response.status).toBe(200)
    const data = (await response.json()).data
    expect(data.volumes.map((v: { number: string }) => v.number)).toEqual([
      "4.5",
      "2",
    ])
    expect(data.volumes[1].id).toBe(f.volumes[1]!.id)
    expect(await stored(a.id)).toMatchObject({
      volumeId: data.volumes[0].id,
      version: 2,
      pagesVersion: 7,
      isDefault: true,
      number: "1.500",
    })
    expect(await stored(b.id)).toMatchObject({ volumeId: null, version: 2 })
    expect(await stored(alternate.id)).toMatchObject({
      volumeId: f.volumes[1]!.id,
      isDefault: false,
    })
    expect(
      await connection.db
        .select()
        .from(chapterPage)
        .where(eq(chapterPage.chapterId, a.id))
    ).toEqual(beforePages)
    expect(
      await connection.db
        .select()
        .from(chapterUploadSession)
        .where(eq(chapterUploadSession.mangaId, f.id))
    ).toHaveLength(0)
    expect(storageCalls).toBe(0)
    expect(invalidations).toBe(before + 1)
    const audits = await connection.db
      .select()
      .from(moderationAction)
      .where(
        and(
          eq(moderationAction.actorUserId, actor),
          eq(moderationAction.targetId, a.id)
        )
      )
    expect(audits[0]!.action).toBe("chapter.volume_updated")
    expect(audits[0]!.before).toMatchObject({
      volumeId: f.volumes[0]!.id,
      version: 1,
    })
    expect(audits[0]!.after).toMatchObject({
      volumeId: data.volumes[0].id,
      version: 2,
    })
  })

  test("volume-mode swaps succeed atomically; collisions roll back new volumes and every chapter", async () => {
    const f = await fixture()
    const a = await f.add(),
      b = await f.add({ volumeId: f.volumes[1]!.id })
    const swapped = await request(f.id, {
      chapters: [change(a, b.volumeId), change(b, a.volumeId)],
    })
    expect(swapped.status).toBe(200)
    expect(await stored(a.id)).toMatchObject({
      volumeId: b.volumeId,
      version: 2,
      isDefault: true,
    })
    expect(await stored(b.id)).toMatchObject({
      volumeId: a.volumeId,
      version: 2,
      isDefault: true,
    })
    const other = await f.add({ number: "2" })
    const before = invalidations
    const response = await request(f.id, {
      volumes: [{ clientId: "unused", number: "99" }],
      chapters: [
        change(other, f.volumes[2]!.id),
        { ...change(a, a.volumeId), expectedVersion: 2 },
      ],
    })
    expect(response.status).toBe(409)
    const error = (await response.json()).error
    expect(error.code).toBe("DEFAULT_CHAPTER_CONFLICT")
    expect(error.details).toContainEqual({
      path: "chapters.1.id",
      message: a.id,
    })
    expect(await stored(other.id)).toMatchObject({
      volumeId: other.volumeId,
      version: 1,
    })
    expect(
      await connection.db
        .select()
        .from(mangaVolume)
        .where(and(eq(mangaVolume.mangaId, f.id), eq(mangaVolume.number, "99")))
    ).toHaveLength(0)
    expect(
      await connection.db
        .select()
        .from(moderationAction)
        .where(eq(moderationAction.targetId, other.id))
    ).toHaveLength(0)
    expect(invalidations).toBe(before)
  })

  test("stale versions, deleted/foreign chapters and foreign/deleted volumes reject the whole batch", async () => {
    const f = await fixture(),
      g = await fixture()
    const a = await f.add(),
      b = await f.add({ number: "2" }),
      foreign = await g.add()
    const deleted = await f.add({ number: "3", deletedAt: new Date() })
    await connection.db
      .update(mangaVolume)
      .set({ deletedAt: new Date() })
      .where(eq(mangaVolume.id, f.volumes[2]!.id))
    for (const bad of [
      { ...change(b, null), expectedVersion: 99 },
      change(foreign, null),
      change(deleted, null),
      change(b, g.volumes[0]!.id),
      change(b, f.volumes[2]!.id),
    ]) {
      const response = await request(f.id, { chapters: [change(a, null), bad] })
      expect([404, 409]).toContain(response.status)
      expect((await response.json()).error.details).toContainEqual({
        path: "chapters.1.id",
        message: bad.id,
      })
      expect(await stored(a.id)).toMatchObject({
        volumeId: a.volumeId,
        version: 1,
      })
    }
  })

  test("requires permissions and trusted origin; admins may edit hidden content from any group", async () => {
    const f = await fixture()
    const a = await f.add(),
      foreign = await f.add(
        {
          number: "2",
          publicationState: "hidden",
          moderationHiddenAt: new Date(),
        },
        [otherGroup]
      )
    expect((await request(f.id, undefined, "guest")).status).toBe(401)
    expect(
      (
        await request(
          f.id,
          { chapters: [change(a, null)] },
          actor,
          "https://invalid.example"
        )
      ).status
    ).toBe(403)
    expect(
      (await request(f.id, { chapters: [change(a, null)] }, reader)).status
    ).toBe(403)
    expect((await request(f.id, undefined, outsider)).status).toBe(403)
    expect(
      (await request(f.id, { chapters: [change(foreign, null)] })).status
    ).toBe(404)
    expect(
      (
        await request(f.id, {
          chapters: [change(a, null), change(foreign, null)],
        })
      ).status
    ).toBe(404)
    expect(await stored(a.id)).toMatchObject({
      volumeId: a.volumeId,
      version: 1,
    })
    await connection.db
      .update(manga)
      .set({ moderationHiddenAt: new Date() })
      .where(eq(manga.id, f.id))
    expect((await request(f.id, { chapters: [change(a, null)] })).status).toBe(
      409
    )
    expect(
      (await request(f.id, { chapters: [change(foreign, null)] }, admin)).status
    ).toBe(200)
    expect(await stored(foreign.id)).toMatchObject({
      volumeId: null,
      publicationState: "hidden",
      isDefault: true,
    })
  })

  test("active editing/finalize blocks writes; expired editing sessions do not; no-ops preserve versions", async () => {
    const f = await fixture(),
      a = await f.add()
    const available = await f.add({ number: "2" })
    expect((await (await request(f.id)).json()).data.chapters).toHaveLength(2)
    const sessionId = uuidv7()
    await connection.db.insert(chapterUploadSession).values({
      id: sessionId,
      chapterId: a.id,
      mangaId: f.id,
      groupId: group,
      actorUserId: actor,
      mode: "replacement",
      expectedChapterVersion: 1,
      state: "open",
      expiresAt: addHours(new Date(), 1),
    })
    for (const state of ["open", "finalizing"] as const) {
      await connection.db
        .update(chapterUploadSession)
        .set({ state })
        .where(eq(chapterUploadSession.id, sessionId))
      for (const who of [actor, admin]) {
        const data = (await (await request(f.id, undefined, who)).json()).data
        expect(data.chapters.map((c: { id: string }) => c.id)).toEqual([
          available.id,
        ])
      }
      const response = await request(f.id, { chapters: [change(a, null)] })
      expect(response.status).toBe(409)
      expect((await response.json()).error.code).toBe("CHAPTER_UPLOAD_ACTIVE")
    }
    await connection.db
      .update(chapterUploadSession)
      .set({ state: "open", expiresAt: subHours(new Date(), 1) })
      .where(eq(chapterUploadSession.id, sessionId))
    expect(
      (await (await request(f.id)).json()).data.chapters.map(
        (c: { id: string }) => c.id
      )
    ).toEqual([a.id, available.id])
    const before = invalidations
    expect(
      (await request(f.id, { chapters: [change(a, a.volumeId)] })).status
    ).toBe(200)
    expect(invalidations).toBe(before)
    expect(await stored(a.id)).toMatchObject({ version: 1 })
    expect((await request(f.id, { chapters: [change(a, null)] })).status).toBe(
      200
    )
    expect(await stored(a.id)).toMatchObject({ version: 2, pagesVersion: 7 })
    expect(
      (
        await connection.db
          .select()
          .from(chapterUploadSession)
          .where(eq(chapterUploadSession.id, sessionId))
      )[0]
    ).toMatchObject({ state: "open", expectedChapterVersion: 1 })
  })

  test("preserves alternate releases and separates language slots in volume mode", async () => {
    const f = await fixture()
    const a = await f.add()
    const alternate = await f.add({
      isDefault: false,
      volumeId: f.volumes[1]!.id,
    })
    const english = await f.add({ language: "en", volumeId: f.volumes[1]!.id })
    expect(
      (
        await request(f.id, {
          chapters: [
            change(alternate, a.volumeId),
            change(english, a.volumeId),
          ],
        })
      ).status
    ).toBe(200)
    expect(await stored(alternate.id)).toMatchObject({
      isDefault: false,
      number: "1.000",
      language: "vi",
    })
    expect(await stored(english.id)).toMatchObject({
      isDefault: true,
      language: "en",
      volumeId: a.volumeId,
    })
  })

  test("concurrent submissions use chapter versions rather than silently overwriting", async () => {
    const f = await fixture(),
      a = await f.add()
    const responses = await Promise.all([
      request(f.id, { chapters: [change(a, f.volumes[1]!.id)] }),
      request(f.id, { chapters: [change(a, f.volumes[2]!.id)] }),
    ])
    expect(responses.map((r) => r.status).sort()).toEqual([200, 409])
    expect(
      (await responses.find((r) => r.status === 409)!.json()).error.code
    ).toBe("STALE_CHAPTER")
    expect(await stored(a.id)).toMatchObject({
      version: 2,
      pagesVersion: 7,
      isDefault: true,
    })
  })

  test("can create an empty volume and reuse it; inactive groups and restricted accounts cannot write", async () => {
    const f = await fixture()
    const body = { volumes: [{ clientId: "empty", number: "4" }] }
    const first = await request(f.id, body)
    expect(first.status).toBe(200)
    const result = (await first.json()).data
    expect(result.chapters).toEqual([])
    const before = invalidations
    const again = (await (await request(f.id, body)).json()).data
    expect(again.volumes[0].id).toBe(result.volumes[0].id)
    expect(invalidations).toBe(before)
    await connection.db
      .update(translationGroupProfile)
      .set({ inactive: true })
      .where(eq(translationGroupProfile.organizationId, group))
    try {
      expect(
        (
          await request(f.id, {
            volumes: [{ clientId: "blocked", number: "5" }],
          })
        ).status
      ).toBe(403)
    } finally {
      await connection.db
        .update(translationGroupProfile)
        .set({ inactive: false })
        .where(eq(translationGroupProfile.organizationId, group))
    }
    await connection.db
      .update(userProfile)
      .set({
        status: "banned",
        moderatedAt: new Date(),
        moderationReason: "Volume test restriction",
      })
      .where(eq(userProfile.userId, actor))
    try {
      expect((await request(f.id)).status).toBe(403)
      expect(
        (
          await request(f.id, {
            volumes: [{ clientId: "blocked", number: "5" }],
          })
        ).status
      ).toBe(403)
    } finally {
      await connection.db
        .update(userProfile)
        .set({ status: "active", moderatedAt: null, moderationReason: null })
        .where(eq(userProfile.userId, actor))
    }
  })

  test("accepts bulk bodies over the ordinary group limit and enforces its own size bound", async () => {
    const f = await fixture("global")
    const rows = await connection.db
      .insert(chapter)
      .values(
        Array.from({ length: 180 }, (_, i) => ({
          id: uuidv7(),
          mangaId: f.id,
          ownerGroupId: group,
          number: String(i),
          numberingMode: "global" as const,
          volumeId: f.volumes[0]!.id,
          isDefault: true,
          language: "vi",
          pageCount: 0,
          availablePageCount: 0,
          isFull: false,
          publicationState: "draft" as const,
        }))
      )
      .returning()
    await connection.db
      .insert(chapterGroup)
      .values(rows.map((r) => ({ chapterId: r.id, groupId: group })))
    const body = { chapters: rows.map((row) => change(row, f.volumes[1]!.id)) }
    expect(JSON.stringify(body).length).toBeGreaterThan(16384)
    expect((await request(f.id, body)).status).toBe(200)
    expect((await (await request(f.id)).json()).data.chapters).toHaveLength(180)
    expect(
      (await request(f.id, { padding: "x".repeat(256 * 1024) })).status
    ).toBe(413)
  })
})
