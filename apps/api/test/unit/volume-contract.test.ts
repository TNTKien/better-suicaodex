import { expect, test } from "bun:test"
import { v7 as uuidv7 } from "uuid"
import { ChapterVolumesInputSchema } from "../../src/features/groups/volume-contract"

test("volume changes normalize decimals and validate new-volume references", () => {
  const id = uuidv7()
  const valid = {
    volumes: [{ clientId: "new-1", number: "1.500" }],
    chapters: [{ id, expectedVersion: 1, volume: { clientId: "new-1" } }],
  }
  expect(ChapterVolumesInputSchema.parse(valid).volumes[0]!.number).toBe("1.5")
  for (const input of [
    {},
    { ...valid, chapters: [...valid.chapters, ...valid.chapters] },
    {
      ...valid,
      chapters: [
        ...valid.chapters,
        { ...valid.chapters[0], id: id.toUpperCase() },
      ],
    },
    {
      ...valid,
      volumes: [
        { clientId: "new-1", number: "1.5" },
        { clientId: "new-2", number: "1.500" },
      ],
    },
    { ...valid, volumes: [] },
    { ...valid, chapters: [{ id, expectedVersion: 0, volume: null }] },
    {
      ...valid,
      chapters: [
        { id, expectedVersion: 1, volume: { id: uuidv7(), clientId: "new-1" } },
      ],
    },
    { ...valid, volumes: [{ clientId: "new-1", number: "-1" }] },
  ])
    expect(ChapterVolumesInputSchema.safeParse(input).success).toBe(false)
  expect(
    ChapterVolumesInputSchema.safeParse({
      chapters: [{ id, expectedVersion: 1, volume: null }],
    }).success
  ).toBe(true)
})
