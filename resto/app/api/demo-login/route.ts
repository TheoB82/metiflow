import { NextResponse } from 'next/server'
import { DEMO_COOKIE, demoLogin } from '@/lib/demoAccess'
import { checkPassword, db, demoStart, isLive } from '@/lib/demoProfiles'
import { profileToken } from '@/lib/demoToken'

const COOKIE_DAYS = 30

// Signs a visitor in to the app demo and says which page their login opens:
// a built-in login (lib/demoAccess.ts), else one made in the demo builder
// (public.demo_profiles). Each try at a builder demo's login is recorded
// (public.demo_signins: worked, wrong password or ended), so the admin sees
// whether a prospect tried.
export async function POST(request: Request) {
  const { email, password } = await request.json().catch(() => ({}))
  if (typeof email !== 'string' || typeof password !== 'string') {
    return NextResponse.json({ error: 'Wrong email or password' }, { status: 401 })
  }

  let token: string
  let start: string
  let maxAge = 60 * 60 * 24 * COOKIE_DAYS
  const builtIn = await demoLogin(email, password)
  if (builtIn) {
    token = builtIn.token
    start = builtIn.start
  } else {
    const supabase = db()
    const { data: row } = await supabase
      .from('demo_profiles')
      .select('id, slug, password_salt, password_hash, expires_at, disabled')
      .eq('login_email', email.trim().toLowerCase())
      .maybeSingle()
    if (!row) {
      return NextResponse.json({ error: 'Wrong email or password' }, { status: 401 })
    }
    const signIn = (result: 'ok' | 'wrong_password' | 'ended') =>
      supabase.from('demo_signins').insert({ demo_id: row.id, result })
        .then(({ error }) => { if (error) console.error('demo_signins', error.message) })
    if (!(await checkPassword(password, row.password_salt, row.password_hash))) {
      await signIn('wrong_password')
      return NextResponse.json({ error: 'Wrong email or password' }, { status: 401 })
    }
    if (!isLive(row)) {
      await signIn('ended')
      return NextResponse.json({ error: 'This demo has ended' }, { status: 403 })
    }
    await signIn('ok')
    // The cookie ends with the demo, or in 30 days, whichever is first.
    const cap = Date.now() + maxAge * 1000
    const until = row.expires_at ? Math.min(new Date(row.expires_at).getTime(), cap) : cap
    maxAge = Math.max(60, Math.floor((until - Date.now()) / 1000))
    token = await profileToken(row.id, new Date(until))
    start = demoStart(row.slug)
  }

  const response = NextResponse.json({ ok: true, start })
  response.cookies.set(DEMO_COOKIE, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge,
  })
  return response
}
