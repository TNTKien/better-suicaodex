export function parseTikTokMediaUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.length > 4096) return null
  try {
    const url = new URL(value)
    if (
      url.protocol !== "https:" ||
      url.username ||
      url.password ||
      url.port ||
      url.hash ||
      !["ibyteimg.com", "tiktokcdn.com"].some(
        (host) => url.hostname === host || url.hostname.endsWith("." + host)
      )
    )
      return null
    return url
  } catch {
    return null
  }
}

// /obj/ may return a lossy JPEG. The full-size PNG template preserves RGB data.
export function tikTokChapterPngUrl(value: string) {
  const url = parseTikTokMediaUrl(value)
  if (!url) return null
  const uri = url.pathname.replace(/^\/(?:obj\/)?/, "").split("~tplv-", 1)[0]!
  if (
    uri.length > 2048 ||
    !/^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)+$/.test(uri)
  )
    return null
  const namespace = uri.split("/", 1)[0]!
  const token = /(?:^|-)i-([a-z0-9]+)(?:-|$)/i.exec(namespace)?.[1]
  if (!token) return null
  return (
    "https://p21-lp-sg.ibyteimg.com/" +
    uri +
    "~tplv-" +
    token +
    "-resize:0:0.png"
  )
}
