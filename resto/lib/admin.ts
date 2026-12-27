import { createServerSupabase } from '@/lib/supabase-server'

// Metiflow's own accounts ("super owner"): the demo builder (Admin › Demos)
// and the app demo without a demo login.
export const ADMIN_EMAILS = ['tbratelis@gmail.com', 'admin@metiflow.com']

export function isAdminEmail(email: string | null | undefined): boolean {
  return !!email && ADMIN_EMAILS.includes(email.toLowerCase())
}

// The signed-in admin's email from verified claims, or null.
export async function adminEmail(): Promise<string | null> {
  const supabase = await createServerSupabase()
  const email = (await supabase.auth.getClaims()).data?.claims?.email
  return typeof email === 'string' && isAdminEmail(email) ? email : null
}
