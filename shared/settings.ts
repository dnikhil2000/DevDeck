import { projectSchema, segment } from './mock/schema'
import { playgroundSchema } from './playground'
import { toolRecordSchema } from './toolbox'
import { z } from 'zod'

export const themeSchema = z.enum(['light', 'dark', 'system'])

const proxyUrlSchema = z
  .string()
  .max(2048)
  .refine((value) => {
    if (!value) return true
    try {
      const url = new URL(value)
      return (
        ['https:', 'http:'].includes(url.protocol) &&
        !url.username &&
        !url.password &&
        !url.hash
      )
    } catch {
      return false
    }
  }, 'Enter an HTTP or HTTPS URL without credentials or a fragment.')

export const settingsSchema = z.strictObject({
  theme: themeSchema,
  fontSize: z.number().int().min(12).max(24),
  tabSize: z.number().int().min(2).max(8),
  wordWrap: z.boolean(),
  proxyUrl: proxyUrlSchema,
})

export type Settings = z.infer<typeof settingsSchema>
export const defaultSettings: Settings = {
  theme: 'system',
  fontSize: 14,
  tabSize: 2,
  wordWrap: true,
  proxyUrl: '',
}

export const backupSchema = z.strictObject({
  format: z.literal('devdeck'),
  version: z.literal(1),
  settings: settingsSchema,
  tools: z.array(toolRecordSchema).max(10).optional(),
  playground: playgroundSchema.optional(),
  mocks: z
    .array(
      z.object({
        definition: projectSchema,
        rows: z
          .record(
            segment,
            z.array(
              z
                .object({ id: z.number().int().positive() })
                .catchall(
                  z.union([z.string(), z.number(), z.boolean(), z.null()]),
                ),
            ),
          )
          .optional(),
      }),
    )
    .optional(),
})
