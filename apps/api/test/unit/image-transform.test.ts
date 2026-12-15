import { expect, test } from "bun:test"

import {
  ImageTransformBusyError,
  withImageTransformSlot,
} from "../../src/shared/image-transform"

test("runs three transforms and refills queued slots after success or failure", async () => {
  const gates = Array.from({ length: 11 }, () => Promise.withResolvers<void>())
  const started: number[] = []
  const jobs = gates.map((gate, index) =>
    withImageTransformSlot(async () => {
      started.push(index)
      await gate.promise
      return index
    })
  )
  const settled = Promise.allSettled(jobs)

  try {
    expect(started).toEqual([0, 1, 2])
    await expect(
      withImageTransformSlot(async () => {
        throw new Error("Overflow must not start")
      })
    ).rejects.toBeInstanceOf(ImageTransformBusyError)

    gates[0]!.resolve()
    expect(await jobs[0]).toBe(0)
    expect(started).toEqual([0, 1, 2, 3])

    const failure = new Error("Image could not be decoded")
    gates[1]!.reject(failure)
    await expect(jobs[1]!).rejects.toBe(failure)
    expect(started).toEqual([0, 1, 2, 3, 4])
  } finally {
    for (const gate of gates) gate.resolve()
    await settled
  }

  expect(started).toEqual(Array.from({ length: 11 }, (_, index) => index))
  expect(await withImageTransformSlot(async () => "available")).toBe(
    "available"
  )
})
