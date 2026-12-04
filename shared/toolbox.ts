import { z } from 'zod'
export const toolStateSchema = z.strictObject({
  input: z.string(),
  secondary: z.string(),
  mode: z.string(),
  pattern: z.string(),
  flags: z.string(),
  replacement: z.string(),
  urlSafe: z.boolean(),
  zones: z.string(),
  savedPatterns: z
    .array(z.strictObject({ pattern: z.string(), flags: z.string() }))
    .max(50),
})
export const toolRecordSchema = z.strictObject({
  id: z.enum([
    'json-formatter',
    'jwt-decoder',
    'base64',
    'regex-tester',
    'cron-explainer',
    'timestamp-converter',
    'url-encoder',
    'uuid-generator',
    'hash-generator',
    'text-diff',
  ]),
  value: toolStateSchema,
})
