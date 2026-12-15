import { useMemo, useState } from "react"
import { ListFilterIcon, PlusIcon, SearchIcon } from "lucide-react"

import { Badge } from "@workspace/ui/components/badge"
import { Button } from "@workspace/ui/components/button"
import { Input } from "@workspace/ui/components/input"
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@workspace/ui/components/input-group"

import {
  chapterName,
  emptySelection,
  groupChaptersByVolume,
  moveChapters,
  normalizedVolumeNumber,
  orderedChapters,
  pickGridChapter,
  volumeOf,
  type Chapter,
  type Draft,
  type Management,
  type Volume,
} from "./volume-draft"
import { VolumeGrid } from "./volume-range"
import { VolumeSelect } from "./volume-select"

export function VolumeWorkspace({
  data,
  draft,
  creatingVolume,
  setCreatingVolume,
  onChange,
}: {
  data: Management
  draft: Draft
  creatingVolume: boolean
  setCreatingVolume: (creating: boolean) => void
  onChange: (next: Draft) => void
}) {
  const [filter, setFilter] = useState("all")
  const [search, setSearch] = useState("")
  const [changesOnly, setChangesOnly] = useState(false)
  const [selection, setSelection] = useState(emptySelection)
  const [number, setNumber] = useState("")
  const volumes = useMemo(
    () =>
      [...data.volumes, ...draft.newVolumes].sort(
        (a, b) => Number(b.number) - Number(a.number)
      ),
    [data.volumes, draft.newVolumes]
  )
  const chapters = useMemo(
    () => orderedChapters(data.chapters, "desc"),
    [data.chapters]
  )
  const groups = useMemo(
    () => groupChaptersByVolume(chapters, volumes, draft, true),
    [chapters, volumes, draft]
  )
  const names = new Map(groups.map((g) => [g.id, g.label]))
  const options = groups.map((g) => ({ value: g.id ?? "", label: g.label }))
  const hasChanges = draft.moves.size > 0 || draft.newVolumes.length > 0
  const reviewing = changesOnly && hasChanges
  const newIds = new Set(draft.newVolumes.map((v) => v.id))
  const needle = search.trim().toLocaleLowerCase("vi")
  const visible = groups.flatMap((group) => {
    if (filter !== "all" && filter !== (group.id ?? "")) return []
    const matches = group.items.filter(
      (c) =>
        (!reviewing || draft.moves.has(c.id)) &&
        chapterName(c).toLocaleLowerCase("vi").includes(needle)
    )
    if (
      !matches.length &&
      (needle || (reviewing && !newIds.has(group.id ?? "")))
    )
      return []
    return [{ group, matches }]
  })
  const chosen = chapters.filter((c) => selection.ids.has(c.id))
  const sources = new Set(chosen.map((c) => volumeOf(c, draft) ?? ""))
  const normalized = normalizedVolumeNumber(number)
  const duplicate =
    normalized !== null &&
    volumes.some((v) => Number(v.number) === Number(normalized))

  function assign(target: string | null, newVolume?: Volume) {
    onChange(moveChapters(draft, chosen, target, newVolume))
    setSelection(emptySelection)
    setNumber("")
    setCreatingVolume(false)
    if (!newVolume) {
      if (filter !== "all") setFilter(target ?? "")
      setSearch("")
    }
  }

  function pick(chapter: Chapter, group: (typeof groups)[number]) {
    setSelection((previous) => pickGridChapter(previous, group.items, chapter))
    // Reveal the full volume before choosing an endpoint in filtered results.
    if (needle || reviewing) {
      setFilter(group.id ?? "")
      setSearch("")
      setChangesOnly(false)
    }
  }

  return (
    <section
      className="flex min-h-0 flex-1 flex-col"
      aria-label="Lưới chương theo volume"
    >
      <div className="grid grid-cols-2 gap-2 border-b p-3 sm:flex sm:items-center sm:px-5">
        <InputGroup className="col-span-2 sm:flex-1">
          <InputGroupAddon>
            <SearchIcon aria-hidden="true" />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Tìm chương"
            placeholder="Tìm theo số chương…"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </InputGroup>
        <VolumeSelect
          label="Lọc theo volume"
          className="w-full min-w-0 sm:w-auto"
          items={[{ value: "all", label: "Tất cả volume" }, ...options]}
          value={filter}
          onChange={setFilter}
        />
        <Button
          variant="outline"
          disabled={creatingVolume}
          onClick={() => setCreatingVolume(true)}
        >
          <PlusIcon aria-hidden="true" />
          Tạo volume
        </Button>
      </div>
      {creatingVolume && (
        <form
          className="grid grid-cols-1 sm:grid-cols-[auto_1fr_auto] w-full items-center gap-2 border-b px-3 py-2 sm:px-5"
          onSubmit={(e) => {
            e.preventDefault()
            if (!normalized || duplicate) return
            const id = `new-${normalized.replace(".", "-")}`
            assign(id, { id, number: normalized })
          }}
        >
          <label className="flex items-center gap-2 text-sm">
            Số volume
            <Input
              className="w-24"
              inputMode="decimal"
              value={number}
              placeholder="Ví dụ 4"
              onChange={(e) => setNumber(e.target.value)}
            />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              type="button"
              onClick={() => {
                setCreatingVolume(false)
                setNumber("")
              }}
            >
              Quay lại
            </Button>
            <Button type="submit" disabled={normalized === null || duplicate}>
              {chosen.length ? "Tạo và gán" : "Tạo volume rỗng"}
            </Button>
          </div>
          {number && (!normalized || duplicate) && (
            <p className="w-full text-xs text-destructive" role="alert">
              {duplicate
                ? "Số volume đã tồn tại."
                : "Nhập số volume không âm, tối đa 3 chữ số thập phân."}
            </p>
          )}
        </form>
      )}
      {hasChanges && (
        <div className="flex justify-end border-b px-3 py-1">
          <Button
            size="sm"
            variant={reviewing ? "secondary" : "ghost"}
            aria-pressed={reviewing}
            onClick={() => {
              setChangesOnly(!reviewing)
              if (!reviewing) {
                setFilter("all")
                setSearch("")
              }
            }}
          >
            <ListFilterIcon aria-hidden="true" />
            Chỉ xem thay đổi
          </Button>
        </div>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        {visible.map(({ group, matches }) => (
          <section key={group.id ?? ""} aria-label={group.label}>
            <div className="flex min-h-10 items-center justify-between gap-2 border-b bg-muted px-3 py-2 text-sm sm:px-5">
              <div className="flex items-center gap-2">
                <h3 className="font-semibold">{group.label} </h3>
                {newIds.has(group.id ?? "") && (
                  <Badge variant="outline">Mới</Badge>
                )}
              </div>

              <span className="text-muted-foreground">
                {matches.length} chương
              </span>
            </div>
            {matches.length > 0 && (
              <VolumeGrid
                chapters={matches}
                selection={selection}
                movedFrom={(c) =>
                  draft.moves.has(c.id) ? names.get(c.volumeId) : undefined
                }
                onPick={(c) => pick(c, group)}
              />
            )}
          </section>
        ))}
        {!visible.length && (
          <p className="p-5 text-center text-sm text-muted-foreground">
            Không có chương phù hợp với bộ lọc.
          </p>
        )}
      </div>
      {chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-t bg-accent/30 px-3 py-2 sm:px-5">
          <div className="mr-auto min-w-0" aria-live="polite">
            <span className="font-medium">Đã chọn {chosen.length} chương</span>
            {/* {chosen.length > 0 && (
              <p className="text-xs text-muted-foreground">
                {selection.anchor
                  ? `Chọn volume đích hoặc bấm đầu còn lại trong ${names.get(volumeOf(chosen[0]!, draft))}.`
                  : "Bấm từng ô để thêm hoặc bỏ chương."}
              </p>
            )} */}
          </div>
          <Button
            size="sm"
            variant="ghost"
            onClick={() => setSelection(emptySelection)}
          >
            Bỏ chọn
          </Button>
          {!creatingVolume && (
            <VolumeSelect
              label="Gán volume cho chương đã chọn"
              placeholder="Chuyển đến…"
              value={null}
              items={[
                { value: "create", label: "Volume mới" },
                ...options
                  .filter((v) => sources.size > 1 || !sources.has(v.value))
                  .map((v) =>
                    v.value ? v : { ...v, label: "No Volume" }
                  ),
              ]}
              onChange={(v) =>
                v === "create" ? setCreatingVolume(true) : assign(v || null)
              }
            />
          )}
        </div>
      )}
    </section>
  )
}
