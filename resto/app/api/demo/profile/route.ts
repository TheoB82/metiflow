import { NextResponse, type NextRequest } from 'next/server'
import { adminEmail } from '@/lib/admin'
import { DEMO_COOKIE } from '@/lib/demoAccess'
import { db, isLive } from '@/lib/demoProfiles'
import { readProfileToken } from '@/lib/demoToken'

// GET /api/demo/profile — the demo app (lib/main_demo.dart, ?demo=…) asks
// for the profile of the demo its visitor signed in to. 404 for a built-in
// login (the app then shows its own demo), 403 once the demo is switched
// off or past its date (except for the admin previewing it). Counts the
// prospect's openings, not the admin's.
export async function GET(request: NextRequest) {
  const token = await readProfileToken(request.cookies.get(DEMO_COOKIE)?.value)
  if (!token) return NextResponse.json({ error: 'No demo' }, { status: 404 })

  const supabase = db()
  const { data: row } = await supabase
    .from('demo_profiles')
    .select('id, name, profile, expires_at, disabled')
    .eq('id', token.id)
    .maybeSingle()
  if (!row) return NextResponse.json({ error: 'No demo' }, { status: 404 })
  const admin = await adminEmail()
  if (!isLive(row) && !admin) {
    return NextResponse.json({ error: 'This demo has ended' }, { status: 403 })
  }

  if (!admin) await supabase.rpc('demo_profile_opened', { p_id: row.id })
  return NextResponse.json(
    { name: row.name, profile: { ...row.profile, name: row.profile?.name ?? row.name } },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}
