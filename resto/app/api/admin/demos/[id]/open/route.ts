import { NextResponse } from 'next/server'
import { adminEmail } from '@/lib/admin'
import { DEMO_COOKIE } from '@/lib/demoAccess'
import { db, demoStart } from '@/lib/demoProfiles'
import { profileToken } from '@/lib/demoToken'

// GET /api/admin/demos/<id>/open — the admin opens a demo as its prospect
// will see it (a demo cookie for a day), even one switched off.
export async function GET(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await adminEmail())) return NextResponse.redirect(new URL('/login', request.url))
  const { id } = await ctx.params
  const { data: row } = await db()
    .from('demo_profiles').select('id, slug').eq('id', id).maybeSingle()
  if (!row) return NextResponse.redirect(new URL('/admin/demos', request.url))

  const response = NextResponse.redirect(new URL(demoStart(row.slug), request.url))
  response.cookies.set(DEMO_COOKIE, await profileToken(row.id, new Date(Date.now() + 86_400_000)), {
    httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: 86_400,
  })
  return response
}
