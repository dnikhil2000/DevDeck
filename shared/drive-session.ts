const encoder = new TextEncoder()
const decoder = new TextDecoder()

export function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
}
function decode(value: string) {
  return Uint8Array.from(
    atob(value.replaceAll('-', '+').replaceAll('_', '/')),
    (ch) => ch.charCodeAt(0),
  )
}
async function key(secret: string) {
  return crypto.subtle.importKey(
    'raw',
    await crypto.subtle.digest('SHA-256', encoder.encode(secret)),
    'AES-GCM',
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function sealDriveSession(
  value: unknown,
  secret: string,
  purpose: string,
) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(purpose) },
    await key(secret),
    encoder.encode(JSON.stringify(value)),
  )
  return base64url(iv) + '.' + base64url(new Uint8Array(encrypted))
}
export async function openDriveSession(
  value: string | undefined,
  secret: string,
  purpose: string,
): Promise<unknown> {
  if (
    !value ||
    value.length > 4000 ||
    !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(value)
  )
    return
  try {
    const [iv, data] = value.split('.') as [string, string]
    const result = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: decode(iv),
        additionalData: encoder.encode(purpose),
      },
      await key(secret),
      decode(data),
    )
    return JSON.parse(decoder.decode(result))
  } catch {
    return undefined
  }
}
