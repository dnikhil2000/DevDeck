import type { ToolJob, ToolResult } from './types'

export async function runTool({
  slug,
  state,
  file,
  secret,
}: ToolJob): Promise<ToolResult> {
  const { input, mode } = state
  switch (slug) {
    case 'json-formatter':
      return (await import('./json')).runJson(state)
    case 'regex-tester':
      return (await import('./regex')).runRegex(state)
    case 'base64': {
      const { encodeBase64, decodeBase64 } = await import('./encoding')
      if (mode === 'Encode file') {
        if (!file) throw new Error('Choose a file to encode.')
        return { text: encodeBase64(new Uint8Array(file), state.urlSafe) }
      }
      if (mode === 'Encode text')
        return {
          text: encodeBase64(new TextEncoder().encode(input), state.urlSafe),
        }
      const decoded = decodeBase64(input, state.urlSafe)
      if (mode === 'Decode to file')
        return { text: `${decoded.byteLength} bytes decoded.`, decoded }
      try {
        return {
          text: new TextDecoder('utf-8', { fatal: true }).decode(decoded),
        }
      } catch {
        throw new Error(
          'These bytes are not UTF-8 text. Choose Decode to file.',
        )
      }
    }
    case 'jwt-decoder': {
      const { SignJWT, decodeJwt, decodeProtectedHeader, compactVerify } =
        await import('jose')
      if (mode === 'Encode with HS256') {
        if (!secret) throw new Error('Enter the HS256 signing secret.')
        let claims: unknown
        try {
          claims = await (await import('./json')).parseJson(input)
        } catch (failure) {
          throw new Error(
            'Enter valid JSON for the JWT claims. ' +
              (failure instanceof Error ? failure.message : ''),
            { cause: failure },
          )
        }
        if (!claims || typeof claims !== 'object' || Array.isArray(claims))
          throw new Error('JWT claims must be a JSON object.')
        return {
          text: await new SignJWT(claims as Record<string, unknown>)
            .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
            .sign(new TextEncoder().encode(secret)),
        }
      }
      const token = input.trim()
      const header = decodeProtectedHeader(token)
      const payload = decodeJwt(token)
      const toDate = (time: number | undefined) =>
        typeof time === 'number' &&
        Number.isFinite(new Date(time * 1000).getTime())
          ? new Date(time * 1000).toISOString()
          : undefined
      let signature: string | undefined
      if (mode === 'Verify with HS256') {
        if (!secret) throw new Error('Enter the HS256 signing secret.')
        if (header.alg !== 'HS256')
          throw new Error('The token does not use HS256.')
        try {
          await compactVerify(token, new TextEncoder().encode(secret), {
            algorithms: ['HS256'],
          })
          signature = 'Valid HS256 signature'
        } catch {
          signature = 'Invalid HS256 signature'
        }
      }
      return {
        text: JSON.stringify(
          {
            header,
            payload,
            expiresAt: toDate(payload.exp),
            issuedAt: toDate(payload.iat),
            signature,
          },
          null,
          2,
        ),
        expired:
          typeof payload.exp === 'number' && payload.exp <= Date.now() / 1000,
      }
    }
    case 'cron-explainer':
      return {
        text: (await import('./time')).explainCron(input, state.zones || 'UTC'),
      }
    case 'timestamp-converter':
      return { text: (await import('./time')).convertTimestamp(state) }
    case 'url-encoder':
      return {
        text:
          mode === 'Decode'
            ? decodeURIComponent(input)
            : encodeURIComponent(input),
      }
    case 'uuid-generator': {
      const count = Number(input)
      if (!Number.isInteger(count) || count < 1 || count > 1000)
        throw new Error('Enter a whole number between 1 and 1,000.')
      return {
        text: Array.from({ length: count }, () => crypto.randomUUID()).join(
          '\n',
        ),
      }
    }
    case 'hash-generator':
      return { text: await (await import('./encoding')).hashText(input, mode) }
    case 'text-diff': {
      const { createTwoFilesPatch } = await import('diff')
      const patch = createTwoFilesPatch(
        'Original',
        'Modified',
        input,
        state.secondary,
        undefined,
        undefined,
        { timeout: 2000 },
      )
      if (patch === undefined)
        throw new Error(
          'The comparison exceeded two seconds. Try comparing smaller sections.',
        )
      return { text: patch }
    }
  }
}
