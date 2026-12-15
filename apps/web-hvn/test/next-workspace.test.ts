import assert from "node:assert/strict"
import { readFileSync } from "node:fs"

function manifest(workspace: string) {
  const url = new URL(`../../../${workspace}/package.json`, import.meta.url)
  return JSON.parse(readFileSync(url, "utf8")) as {
    dependencies: Record<string, string>
    devDependencies: Record<string, string>
    peerDependencies: Record<string, string>
  }
}

const next = manifest("apps/web").dependencies.next
assert.ok(next)
assert.equal(manifest("apps/web-hvn").dependencies.next, next)
assert.equal(manifest("packages/account").dependencies.next, next)
for (const workspace of ["packages/catalog", "packages/ui"]) {
  const pkg = manifest(workspace)
  assert.equal(pkg.peerDependencies.next, next, workspace)
  assert.equal(pkg.devDependencies.next, next, workspace)
}
assert.equal(
  manifest("packages/eslint-config").devDependencies["@next/eslint-plugin-next"],
  `^${next}`
)
