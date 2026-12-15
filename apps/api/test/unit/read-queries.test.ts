import { expect, test } from "bun:test"
import { drizzle } from "drizzle-orm/node-postgres"
import type { Client } from "pg"

import { readQueries } from "../../src/db/read-queries"

test("pool reads start together and retain their input order", async () => {
  const first = Promise.withResolvers<number>()
  let secondStarted = false
  const result = readQueries(drizzle.mock(), [
    () => first.promise,
    async () => {
      secondStarted = true
      return "second"
    },
  ])
  const overlapped = secondStarted
  first.resolve(1)
  expect(await result).toEqual([1, "second"])
  expect(overlapped).toBe(true)
})

test("a failed transaction read stops the remaining reads before rollback", async () => {
  const statements: string[] = []
  const db = drizzle({
    async query({ text }: { text: string }) {
      statements.push(text.trim())
      return { rows: [] }
    },
  } as unknown as Client)
  const failure = new Error("read failed")
  await expect(
    db.transaction((tx) =>
      readQueries(tx, [
        async () => {
          throw failure
        },
        async () => {
          statements.push("unexpected read")
        },
      ])
    )
  ).rejects.toBe(failure)
  expect(statements).toEqual(["begin", "rollback"])
})
