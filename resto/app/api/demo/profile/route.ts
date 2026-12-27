import { NextResponse, type NextRequest } from 'next/server'
import { adminEmail } from '@/lib/admin'
import { DEMO_COOKIE } from '@/lib/demoAccess'
import { db, isLive } from '@/lib/demoProfiles'
import { readProfileToken } from '@/lib/demoToken'
import { readVenueSnapshot } from '@/lib/venueSnapshot'

// GET /api/demo/profile — the demo app (lib/main_demo.dart, ?demo=…) asks
// for the profile of the demo its visitor signed in to. 404 for a built-in
// login (the app then shows its own demo), 403 once the demo is switched
// off or past its date (except for the admin previewing it). Counts the
// prospect's openings, not the admin's: each is a visit
// (public.demo_visits), whose id the app reports its time on screen against
// (/api/demo/visit). A demo linked to one of the
// admin's venues also gets that venue as it is now (`venue`): about ten
// bounded reads per opening, nothing after.
export async function GET(request: NextRequest) {
  const token = await readProfileToken(request.cookies.get(DEMO_COOKIE)?.value)
  if (!token) return NextResponse.json({ error: 'No demo' }, { status: 404 })

  const supabase = db()
  const { data: row } = await supabase
    .from('demo_profiles')
    .select('id, name, builtin, source_venue_id, profile, expires_at, disabled')
    .eq('id', token.id)
    .maybeSingle()
  if (!row) return NextResponse.json({ error: 'No demo' }, { status: 404 })
  const admin = await adminEmail()
  if (!isLive(row) && !admin) {
    return NextResponse.json({ error: 'This demo has ended' }, { status: 403 })
  }

  let venue = null
  if (row.source_venue_id) {
    try {
      venue = await readVenueSnapshot(supabase, row.source_venue_id)
    } catch (e) {
      // The demo then shows its own profile, if it has a menu.
      console.error('demo venue snapshot', row.source_venue_id, e)
    }
  }

  let visit: string | null = null
  if (!admin) {
    const { data } = await supabase.rpc('demo_visit_start', {
      p_demo: row.id, p_device: deviceKind(request.headers.get('user-agent') ?? ''),
    })
    visit = typeof data === 'string' ? data : null
  }
  return NextResponse.json(
    {
      name: row.name,
      builtin: row.builtin,
      profile: { ...row.profile, name: row.profile?.name ?? row.name },
      venue,
      visit,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  )
}

// Phone, tablet or computer, from the browser's own description: all a
// visit keeps about the device.
function deviceKind(ua: string): 'phone' | 'tablet' | 'computer' {
  if (/iPad|Tablet|Android(?!.*Mobile)/i.test(ua)) return 'tablet'
  if (/Mobi|iPhone|Android/i.test(ua)) return 'phone'
  return 'computer'
}
