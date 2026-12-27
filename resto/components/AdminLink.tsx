'use client'
import { useEffect, useState } from 'react'

// "Demos" in the dashboard's header, for admin accounts only (lib/admin.ts):
// the way to Admin › Demos, its logins and passwords.
export function AdminLink() {
  const [admin, setAdmin] = useState(false)
  useEffect(() => {
    let live = true
    fetch('/api/admin/me', { cache: 'no-store' })
      .then(r => r.json())
      .then(j => { if (live) setAdmin(j.admin === true) })
      .catch(() => {})
    return () => { live = false }
  }, [])
  if (!admin) return null
  return (
    <a href="/admin/demos" style={{
      fontSize: '0.875rem', fontWeight: 600, color: '#b45309', background: '#fef3c7',
      borderRadius: 99, padding: '0.25rem 0.75rem', textDecoration: 'none',
    }}>Demos</a>
  )
}
