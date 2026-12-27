import { NextResponse } from 'next/server'
import { adminEmail } from '@/lib/admin'

// GET /api/admin/me — whether the signed-in account is an admin, for the
// dashboard's link to Admin › Demos.
export async function GET() {
  return NextResponse.json({ admin: !!(await adminEmail()) },
    { headers: { 'Cache-Control': 'no-store' } })
}
