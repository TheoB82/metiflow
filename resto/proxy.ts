import { NextResponse, type NextRequest } from 'next/server'
import { createServerClient } from '@supabase/ssr'
import { DEMO_COOKIE, isDemoCookie } from '@/lib/demoAccess'
import { isAdminEmail } from '@/lib/admin'

// The KitchenFlow browser demo (public/app-demo, built from the app's
// lib/main_demo.dart): every file under /app-demo is served only to someone
// signed in with a demo login (/demo, lib/demoAccess.ts) or to the
// admin's own account (lib/admin.ts); anyone else goes to /demo.

export async function proxy(request: NextRequest) {
  const response = NextResponse.next({ request })
  const hasDemoLogin = await isDemoCookie(request.cookies.get(DEMO_COOKIE)?.value)
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() { return request.cookies.getAll() },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options))
        },
      },
    },
  )
  // Verified claims (the token's signature is checked), not just the cookie.
  const email = hasDemoLogin
    ? null
    : (await supabase.auth.getClaims()).data?.claims?.email
  if (hasDemoLogin || isAdminEmail(typeof email === 'string' ? email : null)) {
    // The folder itself goes to its index.html (Next doesn't serve one, and
    // strips the trailing slash): the app finds its files relative to the
    // page's own folder, so it must open as /app-demo/index.html.
    const { pathname } = request.nextUrl
    if (pathname === '/app-demo' || pathname === '/app-demo/') {
      return NextResponse.redirect(new URL('/app-demo/index.html', request.url))
    }
    return response
  }

  return NextResponse.redirect(new URL('/demo', request.url))
}

export const config = {
  matcher: ['/app-demo', '/app-demo/:path*'],
}
