import { NextResponse } from 'next/server'
import { adminEmail } from '@/lib/admin'
import { DEMO_COLUMNS, db, hashPassword, newPassword } from '@/lib/demoProfiles'
import { isSourceVenue } from '@/lib/venueSnapshot'

// One demo in the demo builder: edit, switch off/on, new password, delete.
// Admin only.

// { name?, profile?, expires_at?, disabled?, resetPassword?, source_venue_id? }
export async function PATCH(request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await adminEmail())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await ctx.params
  const body = await request.json().catch(() => null)
  if (!body) return NextResponse.json({ error: 'Nothing to change' }, { status: 400 })

  const change: Record<string, unknown> = { updated_at: new Date().toISOString() }
  if (typeof body.name === 'string' && body.name.trim()) change.name = body.name.trim()
  if (typeof body.profile === 'object' && body.profile !== null) change.profile = body.profile
  if ('expires_at' in body) change.expires_at = body.expires_at || null
  if (typeof body.disabled === 'boolean') change.disabled = body.disabled
  if ('source_venue_id' in body) {
    const venueId = typeof body.source_venue_id === 'string' && body.source_venue_id
      ? body.source_venue_id : null
    // The venue it's linked to now may be in another account (a
    // standalone demo account): keeping that link is fine.
    const { data: current } = await db()
      .from('demo_profiles').select('source_venue_id').eq('id', id).maybeSingle()
    if (venueId && venueId !== current?.source_venue_id &&
        !(await isSourceVenue(db(), venueId))) {
      return NextResponse.json({ error: 'That venue is not one of the demo venues' }, { status: 400 })
    }
    change.source_venue_id = venueId
  }
  let password: string | undefined
  if (body.resetPassword === true) {
    password = newPassword()
    Object.assign(change, await hashPassword(password), { password_text: password })
  }

  const { data, error } = await db()
    .from('demo_profiles').update(change).eq('id', id).select(DEMO_COLUMNS).single()
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ demo: data, password })
}

export async function DELETE(_request: Request, ctx: { params: Promise<{ id: string }> }) {
  if (!(await adminEmail())) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  const { id } = await ctx.params
  const { error } = await db().from('demo_profiles').delete().eq('id', id)
  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true })
}
