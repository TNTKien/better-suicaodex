import { expect, test } from "bun:test"

import {
  type ImageTransformDiagnostics,
  withImageTransformSlot,
} from "../../src/shared/image-transform"

test("records active and queued transforms when each image arrives", async () => {
  const gate = Promise.withResolvers<void>()
  const samples: ImageTransformDiagnostics[] = Array.from({ length: 5 }, () => ({}))
  let running = 0
  const jobs = samples.map((sample) =>
    withImageTransformSlot(async () => {
      running++
      await gate.promise
    }, sample)
  )
  try {
    expect(running).toBeLessThan(samples.length)
    expect(running).toBeGreaterThan(0)
    for (const [index, sample] of samples.entries()) {
      expect(sample.activeTransformsAtArrival).toBe(Math.min(index, running))
      expect(sample.queuedTransformsAtArrival).toBe(Math.max(0, index - running))
    }
  } finally {
    gate.resolve()
    await Promise.all(jobs)
  }
  for (const sample of samples)
    expect(sample.queueWaitMs).toBeGreaterThanOrEqual(0)
})
