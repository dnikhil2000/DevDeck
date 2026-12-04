import { DurableObject } from 'cloudflare:workers'

const dayMs = 86400000
const minuteMs = 60000
const publishLimit = 5
const readLimit = 60

export class MockRateLimiter extends DurableObject {
  async fetch(request) {
    const kind = new URL(request.url).pathname
    if (kind !== '/publish' && kind !== '/read')
      return new Response(null, { status: 404 })
    const storage = this.ctx.storage
    const now = Date.now()
    const dayEnd = (Math.floor(now / dayMs) + 1) * dayMs
    const interval = kind === '/publish' ? dayMs : minuteMs
    const window = Math.floor(now / interval)
    const limit = kind === '/publish' ? publishLimit : readLimit
    if ((await storage.getAlarm()) === null)
      await storage.setAlarm(dayEnd + minuteMs)
    const allowed = storage.transactionSync(() => {
      const previous = storage.kv.get(kind)
      const count = previous?.window === window ? previous.count : 0
      if (count >= limit) return false
      storage.kv.put(kind, { window, count: count + 1 })
      return true
    })
    return allowed
      ? new Response(null, { status: 204 })
      : new Response(null, {
          status: 429,
          headers: {
            'Retry-After': String(
              Math.ceil(((window + 1) * interval - now) / 1000),
            ),
          },
        })
  }

  async alarm() {
    await this.ctx.storage.deleteAll()
  }
}
