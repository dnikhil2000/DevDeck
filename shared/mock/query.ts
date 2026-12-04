import type { Dataset, Resource, Row, Value } from './schema'

export function relations(
  row: Row,
  resource: Resource,
  resources: Resource[],
  data: Dataset,
  query: URLSearchParams,
) {
  const expanded: Record<string, unknown> = { ...row }
  for (const name of (query.get('_expand') ?? '').split(',')) {
    const fields = resource.fields.filter(
      (f) => f.type === 'reference' && (f.target === name || f.name === name),
    )
    for (const f of fields)
      expanded[
        fields.length === 1 && name !== f.name ? name : f.name + '_expanded'
      ] = (data[f.target] ?? []).find((r) => r.id === row[f.name]) ?? null
  }
  for (const name of (query.get('_embed') ?? '').split(',')) {
    const fields =
      resources
        .find((r) => r.name === name)
        ?.fields.filter(
          (f) => f.type === 'reference' && f.target === resource.name,
        ) ?? []
    if (fields.length)
      expanded[name] = (data[name] ?? []).filter((child) =>
        fields.some((f) => child[f.name] === row.id),
      )
  }
  return expanded
}
function compare(
  left: Value | undefined,
  right: string | Value | undefined,
): number {
  if (
    typeof left === 'number' &&
    right !== null &&
    right !== undefined &&
    right !== '' &&
    Number.isFinite(Number(right))
  )
    return left - Number(right)
  return String(left ?? '').localeCompare(String(right ?? ''), 'en')
}
export function queryRows(
  resource: Resource,
  resources: Resource[],
  data: Dataset,
  url: URL,
) {
  const query = url.searchParams
  const names = new Set(resource.fields.map((f) => f.name))
  const filters = [...query].flatMap(([key, value]) => {
    if (names.has(key) && key !== 'q' && !key.startsWith('_'))
      return [{ key, operation: 'eq', value }]
    const suffix = /(.*)_(like|gte|lte)$/.exec(key)
    return suffix && names.has(suffix[1]!)
      ? [{ key: suffix[1]!, operation: suffix[2]!, value }]
      : []
  })
  const search = (query.get('q') ?? '').toLowerCase()
  let rows = (data[resource.name] ?? []).filter(
    (row) =>
      (!search ||
        Object.values(row).some((value) =>
          String(value ?? '')
            .toLowerCase()
            .includes(search),
        )) &&
      filters.every(({ key, operation, value }) => {
        const actual = row[key]
        if (operation === 'like')
          return String(actual ?? '')
            .toLowerCase()
            .includes(value.toLowerCase())
        if (actual === null && (operation === 'gte' || operation === 'lte'))
          return false
        if (operation === 'gte') return compare(actual, value) >= 0
        if (operation === 'lte') return compare(actual, value) <= 0
        return String(actual) === value
      }),
  )
  const sort = query.get('_sort')
  if (sort && names.has(sort))
    rows = rows.toSorted(
      (a, b) =>
        compare(a[sort], b[sort]) * (query.get('_order') === 'desc' ? -1 : 1),
    )
  const total = rows.length
  const headers: Record<string, string> = { 'X-Total-Count': String(total) }
  if (query.has('_page') || query.has('_limit')) {
    const int = (name: string, fallback: number, max: number) => {
      const n = Number(query.get(name))
      return Number.isInteger(n) && n > 0 ? Math.min(n, max) : fallback
    }
    const limit = int('_limit', 10, 1000)
    const page = int('_page', 1, Number.MAX_SAFE_INTEGER)
    const last = Math.max(1, Math.ceil(total / limit))
    const link = (number: number, rel: string) => {
      const target = new URL(url)
      target.searchParams.set('_page', String(number))
      target.searchParams.set('_limit', String(limit))
      return '<' + target.href + '>; rel="' + rel + '"'
    }
    headers.Link = [
      link(1, 'first'),
      ...(page > 1 ? [link(Math.min(last, page - 1), 'prev')] : []),
      ...(page < last ? [link(page + 1, 'next')] : []),
      link(last, 'last'),
    ].join(', ')
    rows = rows.slice((page - 1) * limit, page * limit)
  }
  return {
    headers,
    rows: rows.map((row) => relations(row, resource, resources, data, query)),
  }
}
