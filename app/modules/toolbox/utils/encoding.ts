export function encodeBase64(bytes: Uint8Array, urlSafe: boolean) {
  const chunks: string[] = []
  for (let offset = 0; offset < bytes.length; offset += 32768) {
    chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + 32768)))
  }
  const encoded = btoa(chunks.join(''))
  return urlSafe
    ? encoded.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
    : encoded
}

export function decodeBase64(input: string, urlSafe: boolean) {
  let normalized = input.replace(/\s/g, '')
  if (urlSafe) normalized = normalized.replace(/-/g, '+').replace(/_/g, '/')
  try {
    return Uint8Array.from(atob(normalized), (character) =>
      character.charCodeAt(0),
    )
  } catch {
    throw new Error(
      'Enter valid Base64 and check whether URL-safe mode is needed.',
    )
  }
}

export async function hashText(input: string, algorithm: string) {
  if (!['SHA-1', 'SHA-256', 'SHA-512'].includes(algorithm))
    throw new Error('Choose a supported hash algorithm.')
  const digest = await crypto.subtle.digest(
    algorithm,
    new TextEncoder().encode(input),
  )
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}

export function detectImageMime(bytes: Uint8Array) {
  const starts = (...signature: number[]) =>
    signature.every((byte, index) => bytes[index] === byte)
  if (starts(137, 80, 78, 71, 13, 10, 26, 10)) return 'image/png'
  if (starts(255, 216, 255)) return 'image/jpeg'
  if (starts(71, 73, 70, 56)) return 'image/gif'
  if (
    starts(82, 73, 70, 70) &&
    bytes[8] === 87 &&
    bytes[9] === 69 &&
    bytes[10] === 66 &&
    bytes[11] === 80
  )
    return 'image/webp'
  return ''
}
