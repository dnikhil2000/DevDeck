import { z } from 'zod'
import { projectSchema } from './schema'

export const maxPublishBytes = 32 * 1024
export const maxPublicRecords = 500
export const dayMs = 86_400_000
export const publicId = /^[a-f0-9]{32}$/
export const managementToken = /^[a-f0-9]{64}$/
const expiresIn = z.number().int().min(1).max(30).default(7)

export const publicDefinition = projectSchema
  .refine(
    (project) =>
      project.resources.every((resource) => resource.count <= maxPublicRecords),
    'Public resources are limited to 500 records each.',
  )
  .refine(
    (project) =>
      project.resources.reduce(
        (total, resource) => total + resource.count * resource.fields.length,
        0,
      ) <= 12000,
    'Public mocks are limited to 12,000 generated fields in total.',
  )
export const publicationRequest = z.strictObject({
  confirmed: z.literal(true),
  days: expiresIn,
  definition: publicDefinition,
})
export const storedPublication = z.strictObject({
  definition: publicDefinition,
  expiresAt: z.number().int().positive(),
  tokenHash: z.string().regex(managementToken),
})
export type StoredPublication = z.infer<typeof storedPublication>
export interface PublishedMock {
  slug: string
  id: string
  token: string
  expiresAt: number
  resources: string[]
}
export function expiry(days: number, now = Date.now()) {
  return now + expiresIn.parse(days) * dayMs
}
export function expired(expiresAt: number, now = Date.now()) {
  return expiresAt <= now
}
export function withinPublishLimit(bytes: number) {
  return Number.isSafeInteger(bytes) && bytes >= 0 && bytes <= maxPublishBytes
}
const encoder = new TextEncoder()
function hex(bytes: ArrayBuffer | Uint8Array) {
  return Array.from(new Uint8Array(bytes), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
}
export function secret(bytes: number) {
  return hex(crypto.getRandomValues(new Uint8Array(bytes)))
}
export async function tokenHash(token: string) {
  return hex(await crypto.subtle.digest('SHA-256', encoder.encode(token)))
}
export async function matchesToken(token: string, expected: string) {
  if (!managementToken.test(token) || !managementToken.test(expected))
    return false
  const digest = await tokenHash(token)
  let difference = 0
  for (let index = 0; index < expected.length; index++)
    difference |= expected.charCodeAt(index) ^ digest.charCodeAt(index)
  return difference === 0
}
export async function rateKey(secret: string, ip: string, day: number) {
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  return hex(
    await crypto.subtle.sign('HMAC', key, encoder.encode(day + '\n' + ip)),
  )
}
