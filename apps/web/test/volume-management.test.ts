import assert from "node:assert/strict"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"

import {
  chapterInfo,
  emptySelection,
  emptyDraft,
  groupChaptersByVolume,
  moveChapters,
  normalizedVolumeNumber,
  orderedChapters,
  pickGridChapter,
  volumePatch,
  type Chapter,
  type Management,
} from "../app/manage/manga/[mangaId]/chapters/volume-draft"
import { VolumeWorkspace } from "../app/manage/manga/[mangaId]/chapters/volume-workspace"

function chapter(
  id: string,
  number: string | null,
  volumeId: string | null = null
): Chapter {
  return {
    id,
    number,
    volumeId,
    version: 7,
  }
}
const first = chapter("first", "2")
const extra = chapter("extra", "2.5")
const last = chapter("last", "10")
const alternate = chapter("alternate", "2")
const inVolume = chapter("other", "2", "existing")
const oneshot = chapter("oneshot", null)
assert.equal(chapterInfo(first), "")
assert.equal(chapterInfo({ ...first, status: "hidden" }), "Đang ẩn")
const chapters = orderedChapters(
  [last, inVolume, first, alternate, extra, oneshot],
  "asc"
)
const data: Management = {
  chapters,
  numberingMode: "volume",
  canManageVolumes: true,
  volumes: [{ id: "existing", number: "1" }],
}
const workspace = renderToStaticMarkup(
  createElement(VolumeWorkspace, {
    data: {
      ...data,
      volumes: [
        ...data.volumes,
        { id: "ten", number: "10" },
        { id: "fraction", number: "2.5" },
      ],
    },
    draft: emptyDraft,
    creatingVolume: false,
    setCreatingVolume() {},
    onChange() {},
  })
)
function expectOrder(labels: string[]) {
  const markup = workspace.replace(/\s+</g, "<")
  const positions = labels.map((label) => markup.indexOf(label))
  assert.ok(
    positions.every((p, i) => p >= 0 && (i === 0 || p > positions[i - 1]!))
  )
}
expectOrder(["No Volume", ">Vol. 10<", ">Vol. 2.5<", ">Vol. 1<"])
expectOrder([">Ch. 10<", ">Ch. 2.5<", ">Ch. 2<", ">Oneshot<"])
const creating = renderToStaticMarkup(
  createElement(VolumeWorkspace, {
    data,
    draft: emptyDraft,
    creatingVolume: true,
    setCreatingVolume() {},
    onChange() {},
  })
)
assert.match(creating, /<form\b[\s\S]*?Số volume[\s\S]*?<\/form>[\s\S]*?<h3\b/)
assert.doesNotMatch(workspace, /Chọn khoảng/)
const group = orderedChapters(
  chapters.filter((c) => c.volumeId === null),
  "desc"
)
const one = pickGridChapter(emptySelection, group, alternate)
assert.deepEqual([...one.ids], [alternate.id])
assert.equal(one.anchor, alternate.id)
const span = pickGridChapter(one, group, last)
assert.equal(span.anchor, null)
assert.deepEqual(span.ids, new Set([alternate.id, first.id, extra.id, last.id]))
assert.deepEqual(
  pickGridChapter(
    pickGridChapter(emptySelection, group, last),
    group,
    alternate
  ).ids,
  span.ids
)
const except = pickGridChapter(span, group, extra)
assert.equal(except.ids.has(extra.id), false)
assert.deepEqual(pickGridChapter(except, group, extra).ids, span.ids)
assert.deepEqual(pickGridChapter(one, group, alternate), emptySelection)
assert.deepEqual(
  pickGridChapter(one, [inVolume], inVolume).ids,
  new Set([alternate.id, inVolume.id])
)

const volume = { id: "new-2-5", number: "2.5" }
const created = moveChapters(emptyDraft, [alternate, last], volume.id, volume)
const moved = moveChapters(created, [first], "existing")
const draft = moveChapters(moved, [inVolume], null)
assert.deepEqual(
  groupChaptersByVolume(
    chapters,
    [volume, { id: "empty", number: "2" }, ...data.volumes],
    draft
  ),
  [
    { id: null, label: "No Volume", items: [inVolume, extra, oneshot] },
    { id: volume.id, label: "Vol. 2.5", items: [alternate, last] },
    { id: "existing", label: "Vol. 1", items: [first] },
  ]
)
assert.deepEqual(volumePatch(data, draft), {
  volumes: [{ clientId: volume.id, number: volume.number }],
  chapters: [
    { id: inVolume.id, expectedVersion: 7, volume: null },
    { id: first.id, expectedVersion: 7, volume: { id: "existing" } },
    { id: alternate.id, expectedVersion: 7, volume: { clientId: volume.id } },
    { id: last.id, expectedVersion: 7, volume: { clientId: volume.id } },
  ],
})
assert.equal(created.moves.size, 2)
assert.equal(emptyDraft.moves.size, 0)
assert.deepEqual(
  volumePatch(data, moveChapters(moved, [first], null)),
  volumePatch(data, created)
)
assert.deepEqual(
  volumePatch(data, moveChapters(created, [alternate, last], null)),
  {
    volumes: [{ clientId: volume.id, number: volume.number }],
    chapters: [],
  }
)
assert.equal(normalizedVolumeNumber(" 2.500 "), "2.5")
assert.equal(normalizedVolumeNumber("0"), "0")
for (const invalid of ["", "00", "-1", "1e2", "1.2345", "10000000"])
  assert.equal(normalizedVolumeNumber(invalid), null)
