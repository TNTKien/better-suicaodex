import { CheckIcon } from "lucide-react"

import { Button } from "@workspace/ui/components/button"
import {
  chapterInfo,
  chapterName,
  type Chapter,
  type GridSelection,
} from "./volume-draft"

export function VolumeGrid({
  chapters,
  selection,
  movedFrom,
  onPick,
}: {
  chapters: Chapter[]
  selection: GridSelection
  movedFrom: (chapter: Chapter) => string | undefined
  onPick: (chapter: Chapter) => void
}) {
  return (
    <div className="grid grid-cols-[repeat(auto-fill,minmax(6.5rem,1fr))] gap-2 px-3 py-3 sm:px-5">
      {chapters.map((chapter) => {
        const selected = selection.ids.has(chapter.id)
        const info = chapterInfo(chapter)
        const from = movedFrom(chapter)
        const label = [chapterName(chapter), info, from && `Từ ${from}`]
          .filter(Boolean)
          .join(" · ")
        return (
          <Button
            type="button"
            key={chapter.id}
            variant={selected ? "default" : "secondary"}
            className="relative h-auto min-w-0 flex-col items-start gap-0.5 px-2.5 py-2 text-left whitespace-normal"
            aria-label={label}
            aria-pressed={selected}
            title={label}
            onClick={() => onPick(chapter)}
          >
            <span className="flex w-full items-center justify-between gap-1">
              <span className="font-medium tabular-nums">
                {chapterName(chapter)}
              </span>
              {selected ? (
                <CheckIcon aria-hidden="true" className="size-3.5" />
              ) : null}
            </span>
            {info && (
              <span className="w-full text-xs font-normal break-words opacity-80">
                {info}
              </span>
            )}
            {from && <span className="text-xs">Từ {from}</span>}
          </Button>
        )
      })}
    </div>
  )
}
