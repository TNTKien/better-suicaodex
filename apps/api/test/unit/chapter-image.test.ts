import { describe, expect, test } from "bun:test"
import sharp from "sharp"

import {
  ChapterImageError,
  type ChapterImageDiagnostics,
  CHAPTER_PAGE_MAX_INPUT_BYTES,
  transformChapterPage,
} from "../../src/features/groups/chapter-image"

const source = (width: number, height: number) =>
  sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 245, g: 245, b: 245 },
    },
  })
    .jpeg()
    .toBuffer()

describe("chapter page transform", () => {
  test("captures source metadata and separate timings, including decode failures", async () => {
    const diagnostics: ChapterImageDiagnostics = {}
    await transformChapterPage(await source(64, 96), { diagnostics })
    expect(diagnostics).toMatchObject({
      sourceFormat: "jpeg",
      sourceWidth: 64,
      sourceHeight: 96,
    })
    for (const time of [
      diagnostics.queueWaitMs,
      diagnostics.metadataMs,
      diagnostics.encodeMs,
    ])
      expect(time).toBeGreaterThanOrEqual(0)
    expect(diagnostics.transformFailureStage).toBeUndefined()

    const failed: ChapterImageDiagnostics = {}
    await expect(
      transformChapterPage(new Uint8Array([0xff, 0xd8, 0xff]), {
        diagnostics: failed,
      })
    ).rejects.toBeInstanceOf(ChapterImageError)
    expect(failed.transformFailureStage).toBe("metadata")
    expect(failed.metadataMs).toBeGreaterThanOrEqual(0)
    expect(failed.encodeMs).toBeUndefined()
  })
  test("accepts double-page scans above 40 megapixels and resizes them", async () => {
    const input = await source(8400, 6060)
    expect(input.byteLength).toBeLessThan(CHAPTER_PAGE_MAX_INPUT_BYTES)

    const result = await transformChapterPage(input)
    expect(await sharp(result.data).metadata()).toMatchObject({
      format: "webp",
      width: 3327,
      height: 2400,
    })
  })

  test("resizes normal pages by height and long strips by width", async () => {
    const normal = await transformChapterPage(await source(1500, 3000))
    expect({ width: normal.width, height: normal.height }).toEqual({
      width: 1200,
      height: 2400,
    })

    const longStrip = await transformChapterPage(await source(1200, 4800))
    expect({ width: longStrip.width, height: longStrip.height }).toEqual({
      width: 1000,
      height: 4000,
    })
    expect((await sharp(longStrip.data).metadata()).format).toBe("webp")
  })

  test("accepts AVIF and rejects unsupported or oversized input", async () => {
    const avif = await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 3,
        background: "white",
      },
    })
      .avif()
      .toBuffer()
    expect((await transformChapterPage(avif)).width).toBe(64)

    await expect(
      transformChapterPage(Buffer.from("BM invalid"))
    ).rejects.toBeInstanceOf(ChapterImageError)
    await expect(
      transformChapterPage(Buffer.alloc(CHAPTER_PAGE_MAX_INPUT_BYTES + 1))
    ).rejects.toBeInstanceOf(ChapterImageError)
  })
})
