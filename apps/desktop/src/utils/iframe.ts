import type { RefObject } from 'react'

export function getIframeOrigin(iframeRef: RefObject<HTMLIFrameElement | null>): string | null {
  const source = iframeRef.current?.src
  if (!source)
    return null
  try {
    const url = new URL(source)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.origin : null
  }
  catch {
    return null
  }
}
