import { is } from "drizzle-orm"
import { PgTransaction } from "drizzle-orm/pg-core"

import type { Database } from "./client.js"

type Reader = Pick<Database, "select">
type Read<T> = () => PromiseLike<T>

// A pool can use separate connections. A transaction owns one pg client, so
// even nested reads must wait for the previous query before starting.
export function readQueries<T extends unknown[]>(
  reader: Reader,
  reads: { [K in keyof T]: Read<T[K]> }
): Promise<T>
export async function readQueries(reader: Reader, reads: Read<unknown>[]) {
  if (!is(reader, PgTransaction))
    return Promise.all(reads.map((read) => read()))

  const results: unknown[] = []
  for (const read of reads) results.push(await read())
  return results
}
