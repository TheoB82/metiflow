import { NextResponse } from 'next/server'
import { DEMO_COOKIE, demoLogin } from '@/lib/demoAccess'

// Signs a visitor in to the app demo (see lib/demoAccess.ts) and says which
// page their login opens.
export async function POST(request: Request) {
  const { email, password } = await request.json().catch(() => ({}))
  const login = typeof email === 'string' && typeof password === 'string'
    ? await demoLogin(email, password)
    : null
  if (!login) {
    return NextResponse.json({ error: 'Wrong email or password' }, { status: 401 })
  }
  const response = NextResponse.json({ ok: true, start: login.start })
  response.cookies.set(DEMO_COOKIE, login.token, {
    httpOnly: true,
    secure: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 30,
  })
  return response
}
