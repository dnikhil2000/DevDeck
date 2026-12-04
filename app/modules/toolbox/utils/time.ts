import { CronExpressionParser } from 'cron-parser'
import cronstrue from 'cronstrue'
import { formatDistance } from 'date-fns'
import type { ToolState } from './types'

export function explainCron(
  expression: string,
  zone = 'UTC',
  now = new Date(),
) {
  const input = expression.trim().replace(/\s+/g, ' ')
  if (![5, 6].includes(input.split(' ').length))
    throw new Error('Enter five or six cron fields.')
  const schedule = CronExpressionParser.parse(input, {
    currentDate: now,
    tz: zone,
  })
  const format = new Intl.DateTimeFormat('en', {
    dateStyle: 'medium',
    timeStyle: 'long',
    timeZone: zone,
  })
  return [
    cronstrue.toString(input),
    '',
    `Next 10 runs in ${zone}`,
    ...schedule.take(10).map((date) => format.format(date.toDate())),
  ].join('\n')
}

export function convertTimestamp(state: ToolState, now = new Date()) {
  const input = state.input.trim()
  if (!input) throw new Error('Enter a timestamp or ISO date.')
  const numeric = /^[-+]?\d+(?:\.\d+)?$/.test(input)
  if (['Seconds', 'Milliseconds'].includes(state.mode) && !numeric)
    throw new Error('Enter a numeric Unix timestamp.')
  const milliseconds =
    state.mode === 'Milliseconds' ||
    (state.mode === 'Auto' && Math.abs(Number(input)) >= 1e11)
  const date =
    numeric && state.mode !== 'ISO date'
      ? new Date(Number(input) * (milliseconds ? 1 : 1000))
      : new Date(input)
  if (Number.isNaN(date.getTime()))
    throw new Error('Enter a valid Unix timestamp or ISO date.')
  const utc = date.toUTCString().replace(/ GMT$/, ' +0000')
  const zones = [
    ...new Set(
      state.zones
        .split(',')
        .map((zone) => zone.trim())
        .filter(Boolean),
    ),
  ]
  if (zones.length > 20) throw new Error('Enter up to 20 time zones.')
  return [
    `Unix seconds   ${date.getTime() / 1000}`,
    `Unix millis    ${date.getTime()}`,
    `ISO 8601       ${date.toISOString()}`,
    `RFC 2822       ${utc}`,
    `Relative       ${formatDistance(date, now, { addSuffix: true })}`,
    '',
    ...zones.map((zone) => {
      const format = new Intl.DateTimeFormat('en', {
        dateStyle: 'medium',
        timeStyle: 'long',
        timeZone: zone,
      })
      return `${zone}   ${format.format(date)}`
    }),
  ].join('\n')
}
