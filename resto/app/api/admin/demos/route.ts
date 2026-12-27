import { NextResponse } from 'next/server'
import { adminEmail } from '@/lib/admin'
import {
  DEMO_COLUMNS, DEMO_LOGIN_DOMAIN, db, hashPassword, newPassword, slugify,
} from '@/lib/demoProfiles'

// The demo builder's list and "new demo" (Admin › Demos). Admin only.

export async function GET() {
  if (!(await adminEmail())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { data, error } = await db()
    .from('demo_profiles')
    .select(DEMO_COLUMNS)
    .order('created_at', { ascending: false })
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ demos: data, loginDomain: DEMO_LOGIN_DOMAIN },
    { headers: { 'Cache-Control': 'no-store' } })
}

// { name, profile, expires_at? } → the demo and its password, shown once.
export async function POST(request: Request) {
  if (!(await adminEmail())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const body = await request.json().catch(() => null)
  const name = typeof body?.name === 'string' ? body.name.trim() : ''
  if (!name || typeof body?.profile !== 'object' || body.profile === null) {
    return NextResponse.json({ error: 'A name and a profile are needed' }, { status: 400 })
  }
  const supabase = db()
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
      profile: { ...body.profile, name: body.profile.name ?? name },
      expires_at: typeof body.expires_at === 'string' && body.expires_at
        ? body.expires_at : null,
    })
    .select(DEMO_COLUMNS)
    .single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ demo: data, password })
}
