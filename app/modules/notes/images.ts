import { getDatabase } from '~/utils/database'
export const imageTypes = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/svg+xml',
]
export const imageDefaults = { maxDimension: 2048, quality: 0.85 }
export function imagePreferences() {
  try {
    const data = JSON.parse(
      localStorage.getItem('devdeck.note-images') || '{}',
    )
    return {
      maxDimension: Math.min(
        8192,
        Math.max(256, Number(data.maxDimension) || 2048),
      ),
      quality: Math.min(1, Math.max(0.1, Number(data.quality) || 0.85)),
    }
  } catch {
    return imageDefaults
  }
}
export async function storeImage(file: File, db = getDatabase()) {
  if (!imageTypes.includes(file.type))
    throw new Error('Choose a PNG, JPEG, WebP, GIF, or SVG image.')
  const { maxDimension, quality } = imagePreferences()
  let blob: Blob = file
  if (file.type !== 'image/svg+xml' && file.type !== 'image/gif') {
    const image = await createImageBitmap(file)
    try {
      const scale = Math.min(
        1,
        maxDimension / Math.max(image.width, image.height),
      )
      if (scale < 1 || file.size > 4 * 1024 * 1024) {
        const canvas = document.createElement('canvas')
        canvas.width = Math.max(1, Math.round(image.width * scale))
        canvas.height = Math.max(1, Math.round(image.height * scale))
        canvas
          .getContext('2d')!
          .drawImage(image, 0, 0, canvas.width, canvas.height)
        blob = await new Promise<Blob>((resolve, reject) =>
          canvas.toBlob(
            (result) =>
              result
                ? resolve(result)
                : reject(new Error('Could not compress image.')),
            'image/webp',
            quality,
          ),
        )
      }
    } finally {
      image.close()
    }
  }
  if (blob.size > 20 * 1024 * 1024)
    throw new Error('Images must be 20 MiB or smaller after compression.')
  const id = crypto.randomUUID()
  await db.noteImages.add({ id, blob, createdAt: Date.now() })
  return id
}
