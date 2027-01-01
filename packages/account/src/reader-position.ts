export function clampReaderPage(page: number, pageCount: number) {
  return Math.min(Math.max(page, 0), Math.max(pageCount - 1, 0))
}

export function readerPageFromHash(hash: string, pageCount: number) {
  const page = Number(hash.match(/^#page-(\d+)$/)?.[1]) - 1
  return clampReaderPage(Number.isInteger(page) ? page : 0, pageCount)
}

export function saveReaderPage(pageCount: number, currentPage: number | null) {
  if (typeof window === "undefined" || pageCount === 0) return
  try {
    const { pathname, search, hash } = window.location
    if (currentPage === null && !/^#page-\d+$/.test(hash)) return
    const target = currentPage === null ? "" : `#page-${currentPage + 1}`
    if (hash === target) return
    window.history.replaceState(
      window.history.state,
      "",
      `${pathname}${search}${target}`
    )
  } catch {
    return
  }
}
