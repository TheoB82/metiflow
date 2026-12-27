import { readProfileToken } from '@/lib/demoToken'

// The shareable KitchenFlow demo (public/app-demo): shared logins, checked
// here — not Supabase accounts, so they can't sign in to the real dashboard
// or create venues. Change the general one with DEMO_EMAIL / DEMO_PASSWORD.
// The logins made in the demo builder (Admin › Demos) live in Supabase
// instead (lib/demoProfiles.ts); their cookie is a signed token (demoToken).
export const DEMO_COOKIE = 'metiflow_demo'
export const DEMO_EMAIL = (process.env.DEMO_EMAIL ?? 'demo@metiflow.com').toLowerCase()
const DEMO_PASSWORD = process.env.DEMO_PASSWORD ?? 'Demo123'

// A login and the page it opens. A login made for one prospect keeps only
// tokenSha256 here (the repo is public): the SHA-256 of its cookie value,
// which is itself made from the password (see cookieValue), so the password
// can't be read back from this file and the cookie can't be forged from it.
type DemoLogin = {
  email: string
  start: string
} & ({ password: string } | { tokenSha256: string })

const LOGINS: DemoLogin[] = [
  { email: DEMO_EMAIL, password: DEMO_PASSWORD, start: '/app-demo/index.html' },
  // Yummy Mommy (delivery-only chain, Greece): their stores, December menu
  // and Meal Pass (main_demo.dart, ?venue=yummy-mommy).
  {
    email: 'yummymommy@metiflow.com',
    tokenSha256: '5a33dd2580af9ba957e5de9e8c5d30d6e98577bd25ae1a350315ff505e25f9e1',
    start: '/app-demo/index.html?venue=yummy-mommy',
  },
]

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  return Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('')
}

// The cookie's value: changes whenever the login does, so changing a
// password signs its visitors out of the demo.
function cookieValue(email: string, password: string): Promise<string> {
  return sha256Hex(`metiflow-demo:${email}:${password}`)
}

async function expectedTokenSha(login: DemoLogin): Promise<string> {
  return 'tokenSha256' in login
    ? login.tokenSha256
    : sha256Hex(await cookieValue(login.email, login.password))
}

// The login these credentials match, with the cookie to set; null if none.
export async function demoLogin(email: string, password: string) {
  const e = email.trim().toLowerCase()
  const login = LOGINS.find(l => l.email === e)
  if (!login) return null
  const token = await cookieValue(login.email, password)
  if (await sha256Hex(token) !== await expectedTokenSha(login)) return null
  return { token, start: login.start }
}

// Whether a demo cookie belongs to one of the logins, built-in or made in
// the demo builder.
export async function isDemoCookie(value: string | undefined): Promise<boolean> {
  if (!value) return false
  if (await readProfileToken(value)) return true
  const sha = await sha256Hex(value)
  for (const login of LOGINS) {
    if (sha === await expectedTokenSha(login)) return true
  }
  return false
}
