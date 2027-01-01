import assert from "node:assert/strict"
import { firstPosition, lastPosition } from "grabfold"
import {
  bookFace,
  bookLayout,
  bookTapDirection,
} from "../modules/reading/book-layout"

// A 642px cover centred on a 1915px screen lies entirely in the middle
// 40% of the viewport. Its edges must still turn the page.
const front = { kind: "front", sheet: 0 } as const
const back = { kind: "back", sheet: 0 } as const
const cover = { left: null, right: front }
const spread = { left: back, right: front }
assert.equal(bookTapDirection(650 - 1915 / 2, 642, cover), 1)
assert.equal(bookTapDirection(1260 - 1915 / 2, 642, cover), -1)
assert.equal(bookTapDirection(0, 642, cover), 0)
assert.equal(bookTapDirection(300, 642, { left: back, right: null }), -1)
assert.equal(bookTapDirection(200, 642, spread), 0)
assert.equal(bookTapDirection(-550, 642, spread), 1)
assert.equal(bookTapDirection(550, 642, spread), -1)
assert.equal(bookTapDirection(-750, 642, cover), 1)
assert.equal(bookTapDirection(-160, 390, cover), 1)
assert.equal(bookTapDirection(70, 390, cover), 0)

const page = { width: 800, height: 1200 }
const wide = { width: 1600, height: 1200 }
const chapter = [page, page, page, wide, page, wide, page]
const book = bookLayout(chapter, true)
assert.deepEqual(book.viewByPage, [0, 1, 1, 2, 3, 4, 5])
assert.equal(book.covers, "none")
assert.equal(book.lastBack, true)
assert.equal(book.pageRatio, 2 / 3)
assert.deepEqual(bookFace(book, { kind: "front", sheet: 0 }), {
  page: 0,
  half: null,
})
assert.deepEqual(bookFace(book, { kind: "back", sheet: 0 }), {
  page: 1,
  half: null,
})
assert.deepEqual(bookFace(book, { kind: "front", sheet: 1 }), {
  page: 2,
  half: null,
})
assert.deepEqual(bookFace(book, { kind: "back", sheet: 1 }), {
  page: 3,
  half: "right",
})
assert.deepEqual(bookFace(book, { kind: "front", sheet: 2 }), {
  page: 3,
  half: "left",
})
assert.equal(
  bookFace(book, { kind: "front", sheet: 3 }),
  null,
  "Leave space before a wide scan"
)

const wideOnly = bookLayout([wide], true)
assert.equal(wideOnly.covers, "inside")
assert.deepEqual(
  bookFace(wideOnly, { kind: "cover", side: "front", face: "inside" }),
  { page: 0, half: "right" }
)
assert.deepEqual(
  bookFace(wideOnly, { kind: "cover", side: "back", face: "inside" }),
  { page: 0, half: "left" }
)

// Check both layouts against Grabfold's actual position boundaries, including
// every combination of leading, consecutive and trailing wide scans.
for (let length = 1; length <= 7; length++) {
  for (let mask = 0; mask < 1 << length; mask++) {
    const pages = Array.from({ length }, (_, i) =>
      mask & (1 << i) ? wide : page
    )
    for (const mode of ["single", "spread"] as const) {
      const layout = bookLayout(pages, mode === "spread")
      assert.equal(firstPosition(mode, layout), -1)
      assert.equal(lastPosition(mode, layout), layout.views.length - 2)
      const visited: number[] = []
      for (const [i, view] of layout.views.entries()) {
        for (let p = view.first; p <= view.last; p++) {
          assert.equal(layout.viewByPage[p], i)
          visited.push(p)
        }
        if (mode === "single") {
          assert.deepEqual(bookFace(layout, { kind: "front", sheet: i }), {
            page: i,
            half: null,
          })
          assert.equal(bookFace(layout, { kind: "back", sheet: i }), null)
        }
      }
      assert.deepEqual(
        visited,
        pages.map((_, i) => i)
      )
    }
  }
}
console.log("Book reader layout checks passed")
