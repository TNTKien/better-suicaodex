import type { PageRef, Shape, View } from "grabfold"

type PageSize = { width: number; height: number }
type BookView = { first: number; last: number; wide: boolean }

export type BookLayout = Shape & {
  spread: boolean
  views: BookView[]
  viewByPage: number[]
  pageRatio: number
}

// Grabfold centres a lone face even in spread mode. Keep the middle 40%
// of the visible paper for controls, with both outer margins turning pages.
export function bookTapDirection(
  offsetFromCenter: number,
  cellWidth: number,
  view: View
) {
  const paperWidth = cellWidth * (view.left && view.right ? 2 : 1)
  if (Math.abs(offsetFromCenter) <= paperWidth * 0.2) return 0
  return offsetFromCenter < 0 ? 1 : -1
}

export function bookLayout(
  pages: readonly PageSize[],
  spread: boolean
): BookLayout {
  const views: BookView[] = []
  const viewByPage: number[] = []
  const wide = (page: PageSize) => page.width > page.height
  const ratios: number[] = []

  for (let i = 0; i < pages.length; i++) {
    const page = pages[i]!
    const isWide = spread && wide(page)
    const next = pages[i + 1]
    // Keep the title page alone. Never pair a portrait with a double-page scan.
    const pair = spread && i > 0 && !isWide && next && !wide(next)
    const last = pair ? i + 1 : i
    viewByPage.push(views.length)
    if (pair) viewByPage.push(views.length)
    views.push({ first: i, last, wide: isWide })
    if (page.width > 0 && page.height > 0)
      ratios.push(page.width / page.height / (wide(page) ? 2 : 1))
    i = last
  }

  // Grabfold starts at position -1. Its inner covers let a wide first image
  // occupy both sides immediately. Otherwise the first front is centred.
  const inside = Boolean(views[0]?.wide)
  const last = views.at(-1)
  const lastBack =
    spread &&
    !inside &&
    views.length > 1 &&
    last !== undefined &&
    !last.wide &&
    last.first === last.last
  ratios.sort((a, b) => a - b)
  return {
    spread,
    views,
    viewByPage,
    covers: inside ? "inside" : "none",
    lastBack,
    sheets: views.length - (lastBack || inside ? 1 : 0),
    pageRatio: ratios[Math.floor(ratios.length / 2)] ?? 0.7,
  }
}

// Right binding mirrors the book, but Grabfold keeps the content upright.
// Backs appear on the right (read first) and fronts on the left.
export function bookFace(
  layout: BookLayout,
  face: PageRef
): { page: number; half: "left" | "right" | null } | null {
  if (!layout.spread && face.kind !== "front") return null
  const right =
    face.kind === "cover" ? face.side === "front" : face.kind === "back"
  const index =
    face.kind === "cover"
      ? right
        ? 0
        : layout.views.length - 1
      : face.sheet + (right ? 1 : 0)
  const view = layout.views[index]
  if (!view) return null
  if (view.wide) return { page: view.first, half: right ? "right" : "left" }
  if (!layout.spread || (index === 0 && layout.covers === "none"))
    return { page: view.first, half: null }
  if (!right && view.first === view.last) return null
  return { page: right ? view.first : view.last, half: null }
}
