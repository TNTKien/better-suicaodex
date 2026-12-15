const maxConcurrentTransforms = 3
const maxQueuedTransforms = 8
let activeTransforms = 0
const transformQueue: Array<() => void> = []

export class ImageTransformBusyError extends Error {}

export type ImageTransformDiagnostics = {
  queueWaitMs?: number
  activeTransformsAtArrival?: number
  queuedTransformsAtArrival?: number
}

export async function withImageTransformSlot<T>(
  operation: () => Promise<T>,
  diagnostics?: ImageTransformDiagnostics
) {
  const queuedAt = performance.now()
  if (diagnostics) {
    diagnostics.activeTransformsAtArrival = activeTransforms
    diagnostics.queuedTransformsAtArrival = transformQueue.length
    diagnostics.queueWaitMs = 0
  }
  if (activeTransforms >= maxConcurrentTransforms) {
    if (transformQueue.length >= maxQueuedTransforms)
      throw new ImageTransformBusyError("The image processor is busy")
    await new Promise<void>((resolve) => transformQueue.push(resolve))
  } else activeTransforms++

  try {
    if (diagnostics)
      diagnostics.queueWaitMs = Math.round(performance.now() - queuedAt)
    return await operation()
  } finally {
    const next = transformQueue.shift()
    if (next) next()
    else activeTransforms--
  }
}
