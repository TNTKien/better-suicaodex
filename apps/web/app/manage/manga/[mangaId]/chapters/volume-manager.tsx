import { useState } from "react"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { LibraryIcon, Undo2Icon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@workspace/ui/components/dialog"
import { Spinner } from "@workspace/ui/components/spinner"
import { toast } from "@workspace/ui/components/toast"

import { ChapterApiError, chapterRequest } from "./new/upload-client"
import {
  chapterInfo,
  chapterName,
  emptyDraft,
  volumePatch,
  type Draft,
  type Management,
  type VolumePatch,
} from "./volume-draft"
import { VolumeWorkspace } from "./volume-workspace"

function saveError(error: Error, data: Management) {
  if (!(error instanceof ChapterApiError))
    return "Không nhận được xác nhận từ máy chủ. Bản chỉnh sửa vẫn được giữ."
  const affected = new Set(
    error.details
      ?.filter((d) => /^chapters\.\d+\.id$/.test(d.path))
      .map((d) => d.message)
  )
  const chapters = data.chapters
    .filter((c) => affected.has(c.id))
    .map((c) => {
      const volume = data.volumes.find((v) => v.id === c.volumeId)
      return [
        volume ? `Vol. ${volume.number}` : null,
        chapterName(c),
        chapterInfo(c),
      ]
        .filter(Boolean)
        .join(" · ")
    })
  const messages: Record<string, string> = {
    STALE_CHAPTER:
      "Chương đã được cập nhật. Mở lại QL Volume để lấy phiên bản mới.",
    CHAPTER_UPLOAD_ACTIVE:
      "Chương đang có phiên tải ảnh. Hãy lưu hoặc hủy phiên trước khi đổi volume.",
    DEFAULT_CHAPTER_CONFLICT:
      "Đã có bản mặc định cùng số chương và ngôn ngữ ở volume đích.",
    NOT_FOUND: "Mục cần chỉnh sửa đã bị xóa hoặc nằm ngoài phạm vi quản lý.",
  }
  return [messages[error.code ?? ""] ?? error.message, ...chapters].join(" — ")
}

export function VolumeManager({
  apiBaseUrl,
  groupId,
  mangaId,
  userId,
  onSaved,
}: {
  apiBaseUrl: string
  groupId: string
  mangaId: string
  userId: string | undefined
  onSaved?: () => Promise<void>
}) {
  const [open, setOpen] = useState(false)
  const [history, setHistory] = useState<Draft[]>([])
  const [snapshot, setSnapshot] = useState<Management | null>(null)
  const [workspaceKey, setWorkspaceKey] = useState(0)
  const [creatingVolume, setCreatingVolume] = useState(false)
  const client = useQueryClient()
  const path = `/v1/contribution/groups/${encodeURIComponent(groupId)}/manga/${encodeURIComponent(mangaId)}`
  const aggregate = useQuery({
    queryKey: ["management-volumes", apiBaseUrl, userId, groupId, mangaId],
    enabled: open,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    retry: false,
    queryFn: async ({ signal }) =>
      (
        await chapterRequest<{ data: Management }>(
          apiBaseUrl,
          path + "/volumes",
          {},
          signal
        )
      ).data,
  })
  const data = snapshot ?? aggregate.data
  const draft = history.at(-1) ?? emptyDraft
  const dirty = draft.moves.size > 0 || draft.newVolumes.length > 0
  const overLimit = draft.moves.size > 1000 || draft.newVolumes.length > 100
  const save = useMutation({
    mutationFn: (patch: VolumePatch) =>
      chapterRequest(
        apiBaseUrl,
        path + "/chapter-volumes",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        },
        undefined,
        30_000
      ),
    onSuccess: async () => {
      toast.add({ type: "success", title: "Đã lưu thay đổi volume" })
      await Promise.all([
        aggregate.refetch(),
        onSaved?.(),
        client.invalidateQueries({
          queryKey: ["group-chapters", apiBaseUrl, groupId, mangaId],
        }),
        client.invalidateQueries({
          queryKey: ["manga-management", apiBaseUrl, groupId, mangaId],
        }),
      ])
      setHistory([])
      setSnapshot(null)
      setWorkspaceKey((k) => k + 1)
    },
  })

  function changeOpen(next: boolean) {
    if (
      !next &&
      (save.isPending ||
        (dirty && !window.confirm("Bỏ các thay đổi volume chưa lưu?")))
    )
      return
    if (next) {
      setHistory([])
      setCreatingVolume(false)
      setSnapshot(null)
      save.reset()
    }
    setOpen(next)
  }

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogTrigger
        render={<Button variant="secondary" className="w-full md:w-auto" />}
      >
        <LibraryIcon aria-hidden="true" />
        QL Volume
      </DialogTrigger>
      <DialogContent
        showCloseButton={false}
        className="flex h-dvh max-h-dvh max-w-full flex-col gap-0 overflow-hidden rounded-none p-0 sm:max-w-full md:h-[min(85dvh,50rem)] md:max-w-[min(64rem,95vw)] md:rounded-md"
      >
        <DialogHeader className="border-b p-4">
          <DialogTitle>
            {creatingVolume ? "Tạo volume" : "Quản lý volume"}
          </DialogTitle>
          <DialogDescription>
            {creatingVolume
              ? "Chọn chương trên lưới rồi nhập số volume mới."
              : "Bấm một ô để chuyển một chương, hoặc bấm hai đầu trong cùng volume để chọn cả khoảng."}
          </DialogDescription>
        </DialogHeader>
        {open &&
          ((aggregate.isFetching && !snapshot) || aggregate.isPending ? (
            <div className="grid flex-1 place-items-center">
              <Spinner aria-label="Đang tải chương và volume" />
            </div>
          ) : aggregate.isError && !snapshot ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-3">
              <p role="alert">{aggregate.error.message}</p>
              <Button
                variant="outline"
                onClick={() => void aggregate.refetch()}
              >
                Thử lại
              </Button>
            </div>
          ) : data?.canManageVolumes ? (
            <fieldset
              disabled={save.isPending}
              className="flex min-h-0 min-w-0 flex-1 flex-col"
            >
              <VolumeWorkspace
                key={workspaceKey}
                data={data}
                draft={draft}
                creatingVolume={creatingVolume}
                setCreatingVolume={setCreatingVolume}
                onChange={(next) => {
                  setSnapshot(data)
                  setHistory((previous) => [...previous, next])
                  save.reset()
                }}
              />
            </fieldset>
          ) : (
            <p className="flex-1 p-4">
              Bạn chưa có quyền quản lý volume của truyện này.
            </p>
          ))}
        {!creatingVolume && (
          <footer className="space-y-2 border-t p-3">
            {data && save.error && (
              <p role="alert" className="text-sm text-destructive">
                {saveError(save.error, data)}
              </p>
            )}
            {overLimit && (
              <p role="alert" className="text-sm text-destructive">
                Mỗi lần lưu tối đa 100 volume mới và 1.000 chương thay đổi.
              </p>
            )}
            <div className="grid grid-cols-1 sm:grid-cols-3 sm:w-1/2 items-center justify-end gap-2 sm:ml-auto">
              <Button
                variant="ghost"
                disabled={!history.length || save.isPending}
                onClick={() => {
                  setHistory((previous) => previous.slice(0, -1))
                  setWorkspaceKey((k) => k + 1)
                  save.reset()
                }}
              >
                <Undo2Icon aria-hidden="true" />
                Hoàn tác
              </Button>
              <Button
                variant="outline"
                disabled={save.isPending}
                onClick={() => changeOpen(false)}
                className="min-w-[6rem]"
              >
                Hủy
              </Button>
              <Button
                disabled={
                  !data?.canManageVolumes ||
                  !dirty ||
                  overLimit ||
                  save.isPending
                }
                onClick={() => {
                  if (data) save.mutate(volumePatch(data, draft))
                }}
              >
                {save.isPending && <Spinner aria-hidden="true" />}Lưu thay đổi
              </Button>
            </div>
          </footer>
        )}
      </DialogContent>
    </Dialog>
  )
}
