import { NextResponse } from 'next/server'
import { adminEmail } from '@/lib/admin'
import { GENERAL_DEMO_LOGIN } from '@/lib/demoAccess'
import {
  DEMO_COLUMNS, DEMO_LOGIN_DOMAIN, db, hashPassword, newPassword, slugify,
} from '@/lib/demoProfiles'
import { isSourceVenue, sourceVenues } from '@/lib/venueSnapshot'

// The demo builder's list and "new demo" (Admin › Demos). Admin only.

export async function GET() {
  if (!(await adminEmail())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const supabase = db()
  const { data, error } = await supabase
    .from('demo_profiles')
    .select(DEMO_COLUMNS)
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  // The venues of the super admin account, to make demos from, and any
  // other venue a demo is linked to (a standalone demo account, such as
  // Yummy Mommy's): listed so its demo can be edited, marked own: false.
  const own = await sourceVenues(supabase).catch(() => [])
  const others = [...new Set((data ?? [])
    .map(d => (d as { source_venue_id: string | null }).source_venue_id)
    .filter((v): v is string => !!v && !own.some(o => o.id === v)))]
  const { data: linked } = others.length
    ? await supabase.from('venues')
        .select('id, name, currency, enable_table_service, created_at')
        .in('id', others).limit(50)
    : { data: [] }
  const venues = [...own, ...(linked ?? []).map(v => ({ ...v, own: false }))]
  // Per demo: visits, time on screen, the last visit, sign-in attempts.
  const { data: activity } = await supabase.rpc('demo_activity')
  return NextResponse.json({ demos: data, venues, activity: activity ?? [], general: GENERAL_DEMO_LOGIN, loginDomain: DEMO_LOGIN_DOMAIN },
    { headers: { 'Cache-Control': 'no-store' } })
}

// { name, profile, expires_at?, source_venue_id? } → the demo and its
// password. With source_venue_id the demo is that venue (one of the super
// admin account's), and the profile only sets how busy the day is.
export async function POST(request: Request) {
  if (!(await adminEmail())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name || typeof body?.profile !== 'object' || body.profile === null) {
    return NextResponse.json({ error: 'A name and a profile are needed' }, { status: 400 })
  }
  const supabase = db()
  const venueId = typeof body.source_venue_id === 'string' && body.source_venue_id
    ? body.source_venue_id : null
  if (venueId && !(await isSourceVenue(supabase, venueId))) {
    return NextResponse.json({ error: 'That venue is not one of the demo venues' }, { status: 400 })
  }
  // A free slug: oka-tapasu, oka-tapasu-2, …
  const base = slugify(typeof body.slug === 'string' && body.slug ? body.slug : name)
  const { data: taken } = await supabase
    .from('demo_profiles').select('slug').like('slug', `${base}%`)
  const used = new Set((taken ?? []).map(r => r.slug))
  let slug = base
  for (let n = 2; used.has(slug); n++) slug = `${base}-${n}`

  const password = newPassword()
  const { data, error } = await supabase
    .from('demo_profiles')
    .insert({
      slug,
      name,
      login_email: `${slug}@${DEMO_LOGIN_DOMAIN}`,
      ...(await hashPassword(password)),
      password_text: password,
      source_venue_id: venueId,
      profile: { ...body.profile, name: body.profile.name ?? name },
      expires_at: typeof body.expires_at === 'string' && body.expires_at
        ? body.expires_at : null,
    })
    .select(DEMO_COLUMNS)
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ demo: data, password })
}
