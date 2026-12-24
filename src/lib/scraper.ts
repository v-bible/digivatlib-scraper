import { retry } from 'es-toolkit'
import {
  DEFAULT_IMAGE_HEIGHT,
  DELAY_BETWEEN_REQUESTS_MS,
  MAX_RETRY_ATTEMPTS,
} from '@/constants'
import { logger } from '@/logger/logger'

type ImageData = {
  url: string
  name: string
}

async function fetchWithRetry(url: string): Promise<Response> {
  let status = 0

  return retry(async () => {
    const response = await fetch(url)
    status = response.status
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText} (${url})`)
    }
    return response
  }, {
    retries: MAX_RETRY_ATTEMPTS,
    // Exponential backoff, capped at one minute, to ride out rate limits
    delay: attempts => Math.min(DELAY_BETWEEN_REQUESTS_MS * 2 ** attempts, 60_000),
    // Client errors such as 403 or 404 do not change on retry
    shouldRetry: () => status < 400 || status >= 500 || status === 429,
  })
}

async function scrapeData(
  documentName: string,
  height?: number,
  width?: number,
): Promise<{
  images: ImageData[]
  manifest: any
}> {
  const manifestUrl = `https://digi.vatlib.it/iiif/${documentName}/manifest.json`

  const manifest = await (await fetchWithRetry(manifestUrl)).json()

  logger.info(`Fetched manifest from ${manifestUrl}`)

  // IIIF size: "!w,h" fits within the box (keeps aspect ratio), "w," or ",h" scales by one side
  let size = `,${height ?? DEFAULT_IMAGE_HEIGHT}`
  if (width !== undefined) {
    size = height === undefined
      ? `${width},`
      : `!${width},${height}`
  }

  // @ts-expect-error - manifest type is unknown
  // eslint-disable-next-line ts/no-unsafe-assignment, ts/no-unsafe-call, ts/no-unsafe-member-access
  const images: ImageData[] = (manifest?.sequences?.[0]?.canvases ?? []).map(
    (canvas: any, idx: number) => {
      // eslint-disable-next-line ts/no-unsafe-call, ts/no-unsafe-member-access
      const imageUrl = `${canvas.thumbnail['@id']
        .replace('thumb', 'iiif')
        // eslint-disable-next-line ts/no-unsafe-member-access
        .replace('.tif.jpg', '.jp2')}/full/${size}/0/native.jpg`
      // eslint-disable-next-line ts/no-unsafe-member-access
      const imageName = `[${idx + 1}]_${String(canvas.label).replace(/\s+/g, '_')}.jpg`

      return { url: imageUrl, name: imageName } satisfies ImageData
    },
  )

  return { images, manifest }
}

export { fetchWithRetry, scrapeData }
