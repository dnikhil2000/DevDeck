import { getDatabase } from '~/utils/database'
import { projectSchema, type Dataset, type Row } from '~~/shared/mock/schema'
import { queryRows, relations } from '~~/shared/mock/query'
import { rowIssue } from '~~/shared/mock/records'

const route = /^\/mock\/([a-z][a-z0-9-]*)\/([a-z][a-z0-9-]*)(?:\/(\d+))?\/?$/
let start: Promise<void> | undefined
export function isMockUrl(url: string) {
  const target = new URL(url, location.origin)
  return target.origin === location.origin && route.test(target.pathname)
}
export function startMock() {
  if (!start)
    start = initialize().catch((error) => {
      start = undefined
      throw error
    })
  return start
}
async function initialize() {
  if (!navigator.serviceWorker)
    throw new Error(
      'Local endpoints require Service Workers on HTTPS or localhost.',
    )
  const [{ setupWorker }, { http, HttpResponse }] = await Promise.all([
    import('msw/browser'),
    import('msw'),
  ])
  const worker = setupWorker(
    http.all(
      new RegExp(
        '^' + location.origin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '/mock/',
      ),
      async ({ request }) => {
        const url = new URL(request.url)
        const match = route.exec(url.pathname)
        if (!match || request.mode === 'navigate') return
        const [, slug, name, identifier] = match
        const db = getDatabase()
        const saved = await db.mockProjects.get(slug!)
        const project = projectSchema.safeParse(saved?.value)
        if (!project.success)
          return HttpResponse.json(
            { error: 'Mock project not found' },
            { status: 404 },
          )
        const resource = project.data.resources.find(
          (resource) => resource.name === name,
        )
        if (!resource)
          return HttpResponse.json(
            { error: 'Resource not found' },
            { status: 404 },
          )
        const simulation =
          project.data.overrides[
            request.method + ' ' + name + (identifier ? '/:id' : '')
          ] ?? project.data.simulation
        if (simulation.offline) return HttpResponse.error()
        const delay =
          simulation.min + Math.random() * (simulation.max - simulation.min)
        if (delay) await new Promise((resolve) => setTimeout(resolve, delay))
        if (Math.random() * 100 < simulation.errorRate)
          return new HttpResponse(simulation.body, {
            status: simulation.status,
            headers: { 'content-type': 'application/json' },
          })
        const id = identifier ? Number(identifier) : undefined
        const method = request.method
        if (method === 'GET') {
          const data = (await db.mockData.get(slug!))?.rows ?? {}
          if (id === undefined) {
            const { rows, headers } = queryRows(
              resource,
              project.data.resources,
              data,
              url,
            )
            return HttpResponse.json(rows, { headers })
          }
          const row = (data[resource.name] ?? []).find((row) => row.id === id)
          return row
            ? HttpResponse.json(
                relations(
                  row,
                  resource,
                  project.data.resources,
                  data,
                  url.searchParams,
                ),
              )
            : HttpResponse.json({ error: 'Record not found' }, { status: 404 })
        }
        if (!(
          (method === 'POST' && id === undefined) ||
          (['PUT', 'PATCH', 'DELETE'].includes(method) && id !== undefined)
        ))
          return HttpResponse.json(
            { error: 'Method not allowed' },
            { status: 405 },
          )
        let input: unknown
        if (method !== 'DELETE') {
          try {
            input = await request.json()
          } catch {
            return HttpResponse.json(
              { error: 'Expected JSON' },
              { status: 422 },
            )
          }
          if (!input || typeof input !== 'object' || Array.isArray(input))
            return HttpResponse.json(
              { error: 'Expected a JSON object' },
              { status: 422 },
            )
        }
        return db.transaction('rw', db.mockData, async () => {
          const persisted = await db.mockData.get(slug!)
          const data: Dataset = persisted?.rows ?? {}
          const rows = data[resource.name] ?? (data[resource.name] = [])
          const current =
            id === undefined ? undefined : rows.find((row) => row.id === id)
          if (id !== undefined && !current)
            return HttpResponse.json(
              { error: 'Record not found' },
              { status: 404 },
            )
          if (method === 'DELETE') {
            const referenced = project.data.resources.some((r) =>
              r.fields.some(
                (f) =>
                  f.type === 'reference' &&
                  f.target === name &&
                  (data[r.name] ?? []).some((row) => row[f.name] === id),
              ),
            )
            if (referenced)
              return HttpResponse.json(
                { error: 'Other records reference this id' },
                { status: 422 },
              )
            data[resource.name] = rows.filter((row) => row.id !== id)
            await db.mockData.put({ slug: slug!, rows: data })
            return new HttpResponse(null, { status: 204 })
          }
          const recordId = id ?? Math.max(0, ...rows.map((row) => row.id)) + 1
          const row = {
            ...(method === 'PATCH' ? current : {}),
            ...(input as Record<string, unknown>),
            id: recordId,
          } as Row
          const issue = rowIssue(row, resource, data, recordId)
          if (issue) return HttpResponse.json({ error: issue }, { status: 422 })
          if (current) rows[rows.indexOf(current)] = row
          else rows.push(row)
          await db.mockData.put({ slug: slug!, rows: data })
          return HttpResponse.json(row, { status: current ? 200 : 201 })
        })
      },
    ),
  )
  const script = import.meta.dev ? '/mock-runtime.js' : '/sw.js'
  await worker.start({
    serviceWorker: { url: script, options: { scope: '/' } },
    quiet: true,
  })
}
