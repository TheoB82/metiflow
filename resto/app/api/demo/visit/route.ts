import { NextResponse, type NextRequest } from 'next/server'
import { DEMO_COOKIE } from '@/lib/demoAccess'
import { db } from '@/lib/demoProfiles'
import { readProfileToken } from '@/lib/demoToken'

// POST /api/demo/visit { visit, seconds } — the demo app reports time on
// screen for its visit (from /api/demo/profile): every 5 minutes while it's
// visible, and when it's hidden or closed (a beacon). Only for the demo the
// visitor's cookie names; the database caps each report and each visit.
export async function POST(request: NextRequest) {
  const token = await readProfileToken(request.cookies.get(DEMO_COOKIE)?.value)
  if (!token) return new NextResponse(null, { status: 204 })
  // A beacon's body arrives as text.
  let body: { visit?: unknown; seconds?: unknown } = {}
  try { body = JSON.parse(await request.text()) } catch { /* ignored */ }
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
  if (typeof body.visit !== 'string' || !uuid.test(body.visit)
      || typeof body.seconds !== 'number' || !(body.seconds > 0)) {
    return new NextResponse(null, { status: 204 })
  }
  await db().rpc('demo_visit_seen', {
    p_visit: body.visit, p_demo: token.id, p_seconds: Math.round(body.seconds),
  })
  return new NextResponse(null, { status: 204 })
}
