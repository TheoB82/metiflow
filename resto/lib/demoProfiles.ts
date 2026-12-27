import { createAdminSupabase } from '@/lib/supabase-server'

// Demos made in the demo builder (Admin › Demos): server-only helpers for
// public.demo_profiles (kitchenflow/supabase_demo_profiles.sql), which only
// the service role can read.

export type DemoRow = {
  id: string
  slug: string
  name: string
  login_email: string
  profile: Record<string, unknown>
  // Generated, demo-only; shown to admins (supabase_demo_profiles.sql).
  password_text: string | null
  // A demo built into the app ('yummy-mommy') rather than from the profile.
  builtin: string | null
  // A venue the admin built: the demo shows it as it is now
  // (lib/venueSnapshot.ts).
  source_venue_id: string | null
  expires_at: string | null
  disabled: boolean
  created_at: string
  updated_at: string
  last_opened_at: string | null
  open_count: number
}

// Every column but the password hash, for the admin's list.
export const DEMO_COLUMNS =
  'id, slug, name, login_email, password_text, builtin, source_venue_id, profile, expires_at, disabled, created_at, updated_at, last_opened_at, open_count'

// A prospect's login is <slug>@demo.metiflow.com: a name, not a mailbox.
export const DEMO_LOGIN_DOMAIN = 'demo.metiflow.com'

const ITERATIONS = 100_000

const hex = (bytes: ArrayBuffer | Uint8Array) =>
  Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, '0')).join('')

const unhex = (text: string) =>
  new Uint8Array(text.match(/../g)?.map(h => parseInt(h, 16)) ?? [])

async function pbkdf2(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations: ITERATIONS },
    key, 256)
  return hex(bits)
}

export async function hashPassword(password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  return { password_salt: hex(salt), password_hash: await pbkdf2(password, salt) }
}

export async function checkPassword(password: string, salt: string, hash: string) {
  const got = await pbkdf2(password, unhex(salt))
  if (got.length !== hash.length) return false
  let diff = 0
  for (let i = 0; i < got.length; i++) diff |= got.charCodeAt(i) ^ hash.charCodeAt(i)
  return diff === 0
}

// Easy to read out on the phone: no 0/O, 1/l/I.
export function newPassword(): string {
  const letters = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const pick = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)),
    b => letters[b % letters.length]).join('')
  return `${pick(4)}-${pick(4)}-${pick(4)}`
}

export function slugify(name: string): string {
  const s = name.normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 50)
  return s.length >= 2 ? s : `demo-${Math.floor(Math.random() * 1e6)}`
}

export function isLive(row: Pick<DemoRow, 'disabled' | 'expires_at'>): boolean {
  if (row.disabled) return false
  return !row.expires_at || new Date(row.expires_at).getTime() > Date.now()
}

// The page a demo login opens.
export const demoStart = (slug: string) => `/app-demo/index.html?demo=${encodeURIComponent(slug)}`

export function db() {
  return createAdminSupabase()
}
