import type { Dataset, Resource, Row } from './schema'
const numeric = ['id', 'number', 'reference']
export function rowIssue(
  input: unknown,
  resource: Resource,
  data: Dataset,
  id: number,
) {
  if (!input || typeof input !== 'object' || Array.isArray(input))
    return 'Expected a JSON object.'
  const row = input as Row
  for (const key of Object.keys(row))
    if (!resource.fields.some((f) => f.name === key))
      return 'Unknown field: ' + key
  for (const f of resource.fields) {
    const v = row[f.name]
    if (v === null && f.nullable > 0) continue
    if (
      numeric.includes(f.type)
        ? typeof v !== 'number' || !Number.isFinite(v)
        : f.type === 'boolean'
          ? typeof v !== 'boolean'
          : typeof v !== 'string'
    )
      return 'Invalid ' + f.name
    if (
      f.type === 'number' &&
      typeof v === 'number' &&
      (v < f.min ||
        v > f.max ||
        Math.abs(v * 10 ** f.decimals - Math.round(v * 10 ** f.decimals)) >
          1e-5)
    )
      return 'Invalid number range or precision: ' + f.name
    if (
      f.type === 'reference' &&
      !(data[f.target] ?? []).some((row) => row.id === v)
    )
      return 'Missing reference: ' + f.name
    if (f.type === 'enum' && !f.values.includes(String(v)))
      return 'Invalid enum: ' + f.name
    if (f.type === 'date' || f.type === 'datetime') {
      const date = String(v)
      if (
        !(
          f.type === 'date' ? /^\d{4}-\d{2}-\d{2}$/ : /^\d{4}-\d{2}-\d{2}T.*Z$/
        ).test(date) ||
        !Number.isFinite(Date.parse(date)) ||
        date.slice(0, 10) < f.from ||
        date.slice(0, 10) > f.to
      )
        return 'Invalid date: ' + f.name
    }
    if (
      f.type === 'uuid' &&
      !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(String(v))
    )
      return 'Invalid UUID: ' + f.name
    if (f.type === 'email' && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(String(v)))
      return 'Invalid email: ' + f.name
    if (
      ['url', 'imageUrl'].includes(f.type) &&
      !/^https?:\/\/[^\s]+$/.test(String(v))
    )
      return 'Invalid URL: ' + f.name
    if (
      f.unique &&
      (data[resource.name] ?? []).some(
        (row) => row.id !== id && row[f.name] === v,
      )
    )
      return 'Duplicate value: ' + f.name
  }
}
