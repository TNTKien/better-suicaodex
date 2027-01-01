"use client"

import { useMediaQuery } from "@mantine/hooks"
import { GrabfoldBook, type GrabfoldBookHandle } from "grabfold/react"
import { zoom, type ZoomPlugin } from "grabfold/plugins"
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from "lucide-react"
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react"
import { preload } from "react-dom"

import { AssetImage } from "@/components/asset-image"
import type { ChapterDetail } from "@/lib/api"
import { chapterLabel } from "@/lib/catalog"
import { readerImageSource } from "@/lib/reader"
import { Button } from "@workspace/ui/components/button"
import { cn } from "@workspace/ui/lib/utils"
import { bookFace, bookLayout, bookTapDirection } from "./book-layout"

export type BookControls = {
  turn: (delta: -1 | 1) => void
  start: () => void
}

export default function BookReader({
  chapter,
  chromeVisible,
  controlsRef,
  currentPage,
  intro,
  end,
  onPageChange,
  onPageSeen,
  toggleChrome,
}: {
  chapter: ChapterDetail
  chromeVisible: boolean
  controlsRef: Ref<BookControls>
  currentPage: number | null
  intro: ReactNode
  end: ReactNode
  onPageChange: (page: number | null) => void
  onPageSeen: (page: number) => void
  toggleChrome: () => void
}) {
  const book = useRef<GrabfoldBookHandle>(null)
  const lens = useRef<ZoomPlugin | null>(null)
  const [atEnd, setAtEnd] = useState(false)
  const stage = currentPage === null ? "intro" : atEnd ? "end" : "page"
  const swipeStart = useRef<{ x: number; y: number } | null>(null)
  const spread = useMediaQuery("(min-aspect-ratio: 23/20)", undefined, {
    getInitialValueInEffect: false,
  })
  const { pages } = chapter
  const layout = useMemo(() => bookLayout(pages, spread), [pages, spread])
  const index = layout.viewByPage[currentPage ?? 0] ?? 0
  const view = layout.views[index]!
  const last = index === layout.views.length - 1

  useLayoutEffect(() => {
    const instance = book.current?.book
    if (!instance) return
    const plugin = zoom(instance, { doubleTap: false })
    lens.current = plugin
    return () => {
      lens.current = null
      plugin.destroy()
    }
  }, [spread])

  useEffect(() => {
    if (stage !== "page") return
    // Let the chapter's view session initialise before reporting this spread.
    const frame = requestAnimationFrame(() => {
      onPageSeen(view.first)
      if (view.last !== view.first) onPageSeen(view.last)
    })
    return () => cancelAnimationFrame(frame)
  }, [stage, onPageSeen, view])

  function showPanel(panel: "intro" | "end") {
    setAtEnd(panel === "end")
    onPageChange(panel === "intro" ? null : view.last)
    if (!chromeVisible) toggleChrome()
  }

  function turn(delta: -1 | 1) {
    if (stage !== "page") {
      if (delta === (stage === "intro" ? 1 : -1)) {
        if (stage === "intro") onPageChange(0)
        else setAtEnd(false)
        if (chromeVisible) toggleChrome()
      }
      return
    }
    if (book.current?.book?.isTurning) return
    lens.current?.reset()
    if (delta === -1 && index === 0) {
      showPanel("intro")
    } else if (delta === 1 && last) {
      showPanel("end")
    } else if (delta === 1) void book.current?.next()
    else void book.current?.prev()
  }

  useImperativeHandle(controlsRef, () => ({
    turn,
    start() {
      showPanel("intro")
      lens.current?.reset()
      book.current?.jumpTo(-1)
    },
  }))

  // Only warm adjacent views. Grabfold mounts the destination during a turn.
  for (const neighbor of [layout.views[index + 1], layout.views[index - 1]]) {
    if (!neighbor) continue
    for (let i = neighbor.first; i <= neighbor.last; i++) {
      preload(readerImageSource(pages[i]!).src, {
        as: "image",
        fetchPriority: "low",
      })
    }
  }

  return (
    <main className="relative isolate h-dvh overflow-hidden bg-muted select-none dark:bg-neutral-900">
      <div
        className="absolute inset-0 touch-none"
        inert={stage !== "page"}
        onClick={(event) => {
          const instance = book.current?.book
          if (
            !instance ||
            instance.isTurning ||
            event.defaultPrevented ||
            (lens.current?.scale ?? 1) > 1
          )
            return
          const rect = event.currentTarget.getBoundingClientRect()
          const direction = bookTapDirection(
            event.clientX - rect.left - rect.width / 2,
            instance.dimensions.cellWidth,
            instance.view
          )
          if (direction === 0) toggleChrome()
          else turn(direction)
        }}
      >
        <GrabfoldBook
          key={spread ? "spread" : "single"}
          ref={book}
          label={chapterLabel(chapter)}
          className="h-full w-full drop-shadow-xl"
          binding="right"
          layout={spread ? "spread" : "single"}
          sheets={layout.sheets}
          covers={layout.covers}
          lastBack={layout.lastBack}
          pageRatio={layout.pageRatio}
          fit="contain"
          keyboard={false}
          grabBlock={false}
          thickness={spread ? 12 : 0}
          gutter={spread ? 0.16 : 0}
          duration={490}
          defaultPosition={index - 1}
          onPositionChange={(position) => {
            const target = layout.views[position + 1]
            if (target) onPageChange(target.first)
          }}
          renderPage={(face) => {
            const side = bookFace(layout, face)
            if (!side) return <div className="size-full bg-stone-100" />
            const page = pages[side.page]!
            return (
              <div className="relative size-full overflow-hidden bg-white text-neutral-700">
                <div
                  className={cn(
                    "h-full",
                    side.half && "w-[200%]",
                    side.half === "right" && "-translate-x-1/2"
                  )}
                >
                  <AssetImage
                    {...readerImageSource(page)}
                    alt={
                      side.half === "left"
                        ? ""
                        : `Trang ${side.page + 1} của ${chapterLabel(chapter)}`
                    }
                    className="size-full object-contain"
                    loading="eager"
                    retry
                    showSpinner
                  />
                </div>
              </div>
            )
          }}
        />
      </div>
      {stage !== "page" ? (
        <div
          className="absolute inset-0 flex touch-pan-y flex-col bg-background pt-12 pb-[calc(4.5rem+env(safe-area-inset-bottom))]"
          data-book-stage={stage}
          onTouchStart={(event) => {
            const touch = event.touches[0]
            swipeStart.current =
              event.touches.length === 1 && touch
                ? { x: touch.clientX, y: touch.clientY }
                : null
          }}
          onTouchEnd={(event) => {
            const start = swipeStart.current
            swipeStart.current = null
            const touch = event.changedTouches[0]
            if (!start || !touch) return
            const dx = touch.clientX - start.x
            const dy = touch.clientY - start.y
            if (Math.abs(dx) > Math.max(48, Math.abs(dy))) turn(dx > 0 ? 1 : -1)
          }}
        >
          {stage === "intro" ? intro : end}
          <Button
            className="mx-auto shrink-0"
            variant={stage === "intro" ? "default" : "outline"}
            onClick={() => turn(stage === "intro" ? 1 : -1)}
          >
            {stage === "intro" ? (
              <>
                <ChevronLeftIcon /> Bắt đầu đọc
              </>
            ) : (
              <>
                Quay lại trang cuối <ChevronRightIcon />
              </>
            )}
          </Button>
        </div>
      ) : (
        <div
          className={cn(
            "absolute bottom-(--controls-bottom) left-1/2 flex -translate-x-1/2 items-center rounded-md border bg-background/95 transition-transform duration-200 [--controls-bottom:calc(3rem+env(safe-area-inset-bottom))] motion-reduce:transition-none md:[--controls-bottom:4rem] lg:right-10 lg:left-auto lg:translate-x-0 lg:[--controls-bottom:1.25rem]",
            !chromeVisible &&
              "pointer-events-none translate-y-[calc(100%+var(--controls-bottom))]"
          )}
          inert={!chromeVisible}
          role="group"
          aria-label="Điều khiển lật sách"
        >
          <Button
            aria-label={last ? "Kết thúc chương" : "Trang tiếp"}
            size="icon"
            variant="ghost"
            onClick={() => turn(1)}
          >
            <ChevronLeftIcon />
          </Button>
          <span
            aria-live="polite"
            className="px-2 text-sm whitespace-nowrap tabular-nums"
          >
            {view.first + 1}
            {view.last !== view.first && `–${view.last + 1}`} / {pages.length}
          </span>
          <Button
            aria-label={index === 0 ? "Thông tin chương" : "Trang trước"}
            size="icon"
            variant="ghost"
            onClick={() => turn(-1)}
          >
            <ChevronRightIcon />
          </Button>
          <span className="mx-1 h-5 border-l" />
          <Button
            aria-label="Thu nhỏ"
            size="icon"
            variant="ghost"
            onClick={() => lens.current?.zoomTo(lens.current.scale - 0.5)}
          >
            <ZoomOutIcon />
          </Button>
          <Button
            aria-label="Phóng to"
            size="icon"
            variant="ghost"
            onClick={() => lens.current?.zoomTo(lens.current.scale + 0.5)}
          >
            <ZoomInIcon />
          </Button>
        </div>
      )}
    </main>
  )
}
