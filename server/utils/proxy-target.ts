import ipaddr from 'ipaddr.js'

export function publicAddress(address: string) {
  try {
    const parsed = ipaddr.process(address)
    if (parsed.range() !== 'unicast') return false
    if (parsed.kind() === 'ipv4') return true
    const ipv6 = parsed as ipaddr.IPv6
    return (
      ipv6.match(ipaddr.IPv6.parse('2000::'), 3) &&
      !ipv6.match(ipaddr.IPv6.parse('2001::'), 23) &&
      !ipv6.match(ipaddr.IPv6.parse('2002::'), 16) &&
      !ipv6.match(ipaddr.IPv6.parse('3fff::'), 20)
    )
  } catch {
    return false
  }
}

export function outboundUrl(input: string, ownHost: string) {
  const url = new URL(input)
  const hostname = url.hostname
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '')
    .toLowerCase()
  if (
    !['https:', 'http:'].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    hostname === ownHost.toLowerCase().replace(/\.$/, '') ||
    (!hostname.includes('.') && !hostname.includes(':')) ||
    /(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid)$/.test(hostname)
  ) {
    throw new Error('Target is not allowed.')
  }
  url.hash = ''
  return { url, hostname }
}

const forbidden =
  /^(?:host|connection|content-length|transfer-encoding|expect|upgrade|keep-alive|te|trailer|cookie|forwarded|via|referer|accept-encoding|proxy-.*|sec-.*|x-forwarded-.*|x-real-ip|cf-.*)$/i

export function outboundHeaders(headers: [string, string][]) {
  const safe = new Headers()
  for (const [key, value] of headers) {
    if (!forbidden.test(key)) safe.append(key, value)
  }
  safe.set('accept-encoding', 'identity')
  return Object.fromEntries(safe)
}
