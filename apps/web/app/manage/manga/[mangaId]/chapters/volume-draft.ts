import type { components } from "@/src/lib/generated/api"

export type Management = components["schemas"]["VolumeManagement"]
export type Chapter = Management["chapters"][number]
export type Volume = Pick<Management["volumes"][number], "id" | "number">
export type VolumePatch = components["schemas"]["ChapterVolumesInput"]

export type Draft = {
  newVolumes: Volume[]
  moves: ReadonlyMap<string, string | null>
}

export const emptyDraft: Draft = { newVolumes: [], moves: new Map() }
export const unassignedLabel = "No Volume"

export function volumeOf(chapter: Chapter, draft: Draft) {
  return draft.moves.has(chapter.id)
    ? draft.moves.get(chapter.id)!
    : chapter.volumeId
}

export function chapterName(chapter: Chapter) {
  return chapter.number === null ? "Oneshot" : `Ch. ${chapter.number}`
}

export function groupChaptersByVolume(
  chapters: Chapter[],
  volumes: Volume[],
  draft: Draft,
  includeEmpty = false
) {
  const groups = [
    { id: null, label: unassignedLabel },
    ...volumes.map((v) => ({ id: v.id, label: `Vol. ${v.number}` })),
  ].map((volume) => ({ ...volume, items: [] as Chapter[] }))
  const byId = new Map(groups.map((group) => [group.id, group]))
  for (const chapter of chapters)
    byId.get(volumeOf(chapter, draft))?.items.push(chapter)
  return includeEmpty
    ? groups
    : groups.filter((group) => group.items.length > 0)
}

export function chapterInfo(chapter: Chapter) {
  if (chapter.status === "hidden") return "Đang ẩn"
  if (chapter.status === "draft") return "Nháp"
  return ""
}

export function normalizedVolumeNumber(input: string) {
  const value = input.trim()
  return /^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/.test(value)
    ? String(Number(value))
    : null
}

export function moveChapters(
  draft: Draft,
  chapters: Chapter[],
  target: string | null,
  newVolume?: Volume
): Draft {
  const moves = new Map(draft.moves)
  for (const chapter of chapters) {
    if (chapter.volumeId === target) moves.delete(chapter.id)
    else moves.set(chapter.id, target)
  }
  return {
    moves,
    newVolumes: newVolume ? [...draft.newVolumes, newVolume] : draft.newVolumes,
  }
}

export function orderedChapters(
  chapters: Chapter[],
  direction: "asc" | "desc"
) {
  // Stable ties retain the aggregate's language, reading key and ID order within a volume.
  return chapters.toSorted((a, b) => {
    if (a.number === b.number) return 0
    if (a.number === null) return 1
    if (b.number === null) return -1
    const difference = Number(a.number) - Number(b.number)
    return direction === "asc" ? difference : -difference
  })
}

export type GridSelection = { anchor: string | null; ids: ReadonlySet<string> }
export const emptySelection: GridSelection = { anchor: null, ids: new Set() }

export function pickGridChapter(
  selection: GridSelection,
  group: Chapter[],
  chapter: Chapter
): GridSelection {
  if (!selection.ids.size)
    return { anchor: chapter.id, ids: new Set([chapter.id]) }
  const ids = new Set(selection.ids)
  if (selection.anchor !== null && selection.anchor !== chapter.id) {
    const start = group.findIndex((c) => c.id === selection.anchor)
    const end = group.findIndex((c) => c.id === chapter.id)
    if (start >= 0 && end >= 0) {
      for (const c of group.slice(
        Math.min(start, end),
        Math.max(start, end) + 1
      )) {
        ids.add(c.id)
      }
      return { anchor: null, ids }
    }
  }
  if (ids.has(chapter.id)) ids.delete(chapter.id)
  else ids.add(chapter.id)
  return { anchor: null, ids }
}

export function volumePatch(data: Management, draft: Draft): VolumePatch {
  const newIds = new Set(draft.newVolumes.map((v) => v.id))
  return {
    volumes: draft.newVolumes.map(({ id, number }) => ({
      clientId: id,
      number,
    })),
    chapters: data.chapters
      .filter((c) => draft.moves.has(c.id))
      .map((c) => {
        const target = volumeOf(c, draft)
        return {
          id: c.id,
          expectedVersion: c.version,
          volume:
            target === null
              ? null
              : newIds.has(target)
                ? { clientId: target }
                : { id: target },
        }
      }),
  }
}
