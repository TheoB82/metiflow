import { createAdminSupabase, createServerSupabase } from '@/lib/supabase-server'

// Metiflow's own accounts ("super owner"): the demo builder (Admin › Demos)
// and the app demo without a demo login. These by email, plus the super
// admin account(s) in public.super_admins, by user id, so their email isn't
// in this public code (kitchenflow supabase_demo_profiles.sql).
export const ADMIN_EMAILS = ['tbratelis@gmail.com', 'admin@metiflow.com']

export function isAdminEmail(email: string | null | undefined): boolean {
  return !!email && ADMIN_EMAILS.includes(email.toLowerCase())
}

// The signed-in admin's email from verified claims, or null. A super admin
// account costs one small read; a visitor without a session, none.
export async function adminEmail(): Promise<string | null> {
  const supabase = await createServerSupabase()
  const claims = (await supabase.auth.getClaims()).data?.claims
  const email = typeof claims?.email === 'string' ? claims.email : null
  if (!email || typeof claims?.sub !== 'string') return null
  if (isAdminEmail(email)) return email
  const { data } = await createAdminSupabase()
    .from('super_admins').select('user_id').eq('user_id', claims.sub).maybeSingle()
  return data ? email : null
}
