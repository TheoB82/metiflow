// The cookie of a demo made in the demo builder: "p.<profile id>.<expiry,
// unix seconds>.<HMAC>". Signed with a server secret, so proxy.ts can let
// its visitor through on every file of the demo without a database read;
// whether the demo is still on is checked when it opens (/api/demo/profile).
// The secret: DEMO_COOKIE_SECRET, else derived from the Supabase server key
// (rotating that key signs every demo visitor out, which is fine).

function secret(): string {
  const s = process.env.DEMO_COOKIE_SECRET ??
    process.env.SUPABASE_SECRET_KEY ??
    process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!s) throw new Error('No secret for demo cookies')
  return `metiflow-demo-cookie:${s}`
}

async function hmac(text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret()),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text))
  return Array.from(new Uint8Array(sig), b => b.toString(16).padStart(2, '0')).join('')
}

function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

export async function profileToken(id: string, expiresAt: Date): Promise<string> {
  const exp = Math.floor(expiresAt.getTime() / 1000)
  const body = `p.${id}.${exp}`
  return `${body}.${await hmac(body)}`
}

// The profile a cookie opens, if it's genuine and not past its date.
export async function readProfileToken(value: string | undefined):
    Promise<{ id: string; exp: number } | null> {
  if (!value?.startsWith('p.')) return null
  const parts = value.split('.')
  if (parts.length !== 4) return null
  const [, id, expText, sig] = parts
  const exp = Number(expText)
  if (!/^[0-9a-f-]{36}$/.test(id) || !Number.isFinite(exp)) return null
  if (exp * 1000 < Date.now()) return null
  try {
    if (!sameText(sig, await hmac(`p.${id}.${exp}`))) return null
  } catch {
    return null // no secret configured: no builder demos, the rest still works
  }
  return { id, exp }
}
