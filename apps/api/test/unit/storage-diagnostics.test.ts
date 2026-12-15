import { expect, test } from "bun:test"
import type { RuntimeEnv } from "../../src/shared/env"
import {
  createStorages,
  type StorageDiagnostics,
} from "../../src/shared/storage"

test("storage diagnostics capture SDK retries and failures without raw responses", async () => {
  let puts = 0
  let rejectHead = false
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      await request.arrayBuffer()
      const headers = {
        "x-amz-request-id": "storage-request",
        "Content-Type": "image/webp",
      }
      if (request.method === "PUT" && ++puts === 1)
        return new Response(
          "<Error><Code>SlowDown</Code><Message>PRIVATE_SECRET</Message></Error>",
          {
            status: 503,
            headers,
          }
        )
      if (rejectHead) return new Response(null, { status: 400, headers })
      return new Response(null, { headers })
    },
  })
  try {
    const storage = createStorages({
      S3_ENDPOINT: `http://127.0.0.1:${server.port}`,
      S3_REGION: "us-east-1",
      S3_ACCESS_KEY_ID: "test",
      S3_SECRET_ACCESS_KEY: "PRIVATE_SECRET",
      S3_BUCKET: "public",
      S3_STAGING_BUCKET: "staging",
    } as RuntimeEnv).chapterStorage!
    const put: StorageDiagnostics = {}
    await storage.put("test.webp", new Uint8Array([1, 2, 3]), put)
    expect(puts).toBe(2)
    expect(put).toMatchObject({
      attempts: 2,
      httpStatusCode: 200,
      requestId: "storage-request",
    })
    expect(put.totalRetryDelayMs).toBeGreaterThanOrEqual(0)
    const head: StorageDiagnostics = {}
    await storage.head("test.webp", head)
    expect(head).toMatchObject({ attempts: 1, httpStatusCode: 200 })
    rejectHead = true
    const failed: StorageDiagnostics = {}
    await expect(storage.head("test.webp", failed)).rejects.toThrow()
    expect(failed).toMatchObject({
      attempts: 1,
      httpStatusCode: 400,
      requestId: "storage-request",
    })
    expect(Object.keys(failed).sort()).toEqual([
      "attempts",
      "httpStatusCode",
      "requestId",
      "totalRetryDelayMs",
    ])
    expect(JSON.stringify({ put, head, failed })).not.toContain(
      "PRIVATE_SECRET"
    )
  } finally {
    server.stop(true)
  }
}, 15_000)
