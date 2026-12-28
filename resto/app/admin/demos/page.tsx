'use client'
import { useEffect, useMemo, useState } from 'react'
import { useRouter } from 'next/navigation'
import { createClient } from '@/lib/supabase'
import { Logo } from '@/components/Logo'
import { COURSES, csvToMenuText, menuToText, parseMenuText, type DemoSection } from '@/lib/demoMenu'

// Admin › Demos: browser demos for prospects (DESIGN_DEMO_BUILDER.md). Each
// has its own login. A demo is either one of the venues built in the super
// admin account (it shows that venue as it is, and follows edits to it) or
// a menu typed here. API: /api/admin/demos.

type Profile = {
  name?: string
  country?: string
  currency?: string
  vatBps?: number
  locale?: string
  service?: string
  stores?: { name: string; address?: string }[]
  platforms?: string[]
  areas?: { name: string; tables: number }[]
  openDays?: number[]
  hours?: { from?: string; until?: string }
  ordersPerDay?: number
  sections?: DemoSection[]
}

type Demo = {
  id: string
  slug: string
  name: string
  login_email: string
  profile: Profile
  password_text: string | null
  builtin: string | null
  source_venue_id: string | null
  expires_at: string | null
  disabled: boolean
  created_at: string
  last_opened_at: string | null
  open_count: number
}

// own: false — a venue in another account that a demo is linked to.
type Venue = { id: string; name: string; currency: string | null; enable_table_service: boolean | null; own?: boolean }

// Per demo (public.demo_activity()): did the prospect sign in, and how long
// did they stay.
type Activity = {
  demo_id: string
  visits: number
  seconds: number
  last_started: string | null
  last_seconds: number | null
  last_device: string | null
  signins_ok: number
  signins_failed: number
  last_failed: string | null
}

// 0 → "under a minute", 4380 → "1 h 13 min".
function duration(seconds: number): string {
  const m = Math.round(seconds / 60)
  if (m < 1) return 'under a minute'
  if (m < 60) return `${m} min`
  return `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`
}

const COUNTRIES = [
  { code: 'GB', label: 'United Kingdom', currency: 'GBP', vat: 20, locale: 'en' },
  { code: 'GR', label: 'Greece', currency: 'EUR', vat: 24, locale: 'el' },
  { code: 'DE', label: 'Germany', currency: 'EUR', vat: 19, locale: 'de' },
  { code: 'OTHER', label: 'Other', currency: 'EUR', vat: 20, locale: 'en' },
]
const DAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const in30Days = () => new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10)

// The editor's form: profile fields as the admin types them.
type Form = {
  id?: string
  // One of the super admin account's venues ('' = the menu typed here).
  venueId: string
  name: string
  country: string
  currency: string
  vat: string
  locale: string
  service: string
  stores: string
  areas: string
  platforms: string[]
  openDays: number[]
  from: string
  until: string
  ordersPerDay: string
  menu: string
  expires: string
}

function formFrom(d: Partial<Demo> | null, copy = false): Form {
  const p: Profile = d?.profile ?? {}
  const c = COUNTRIES.find(x => x.code === p.country) ?? COUNTRIES[0]
  return {
    id: copy ? undefined : d?.id,
    venueId: d?.source_venue_id ?? '',
    name: copy ? `${d?.name ?? ''} (copy)` : d?.name ?? '',
    country: c.code,
    currency: p.currency ?? c.currency,
    vat: String((p.vatBps ?? c.vat * 100) / 100),
    locale: p.locale ?? c.locale,
    service: p.service ?? 'tables',
    stores: (p.stores ?? []).map(s => s.address ? `${s.name} | ${s.address}` : s.name).join('\n'),
    areas: (p.areas ?? [{ name: 'Restaurant', tables: 12 }]).map(a => `${a.name} | ${a.tables}`).join('\n'),
    platforms: p.platforms ?? [],
    openDays: p.openDays ?? [1, 2, 3, 4, 5, 6, 7],
    from: p.hours?.from ?? '12:00',
    until: p.hours?.until ?? '22:00',
    ordersPerDay: String(p.ordersPerDay ?? 40),
    menu: menuToText(p.sections ?? []),
    expires: copy || !d?.expires_at ? in30Days() : d.expires_at.slice(0, 10),
  }
}

function profileFrom(f: Form, sections: DemoSection[]): Profile {
  const lines = (t: string) => t.split('\n').map(l => l.trim()).filter(Boolean)
  return {
    name: f.name.trim(),
    country: f.country,
    currency: f.currency.trim().toUpperCase(),
    vatBps: Math.round(parseFloat(f.vat || '0') * 100),
    locale: f.locale,
    service: f.service,
    stores: lines(f.stores).map(l => {
      const [name, ...rest] = l.split('|').map(s => s.trim())
      return rest.length ? { name, address: rest.join(', ') } : { name }
    }),
    platforms: f.country === 'GR' ? f.platforms : [],
    areas: f.service === 'tables'
      ? lines(f.areas).map(l => {
          const [name, n] = l.split('|').map(s => s.trim())
          return { name, tables: Math.max(1, parseInt(n ?? '', 10) || 8) }
        })
      : [],
    openDays: f.openDays.slice().sort(),
    hours: { from: f.from, until: f.until },
    ordersPerDay: parseInt(f.ordersPerDay, 10) || 40,
    sections,
  }
}

const fmt = (iso: string | null) => iso
  ? new Date(iso).toLocaleString('en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })
  : '—'

const small = { fontSize: '0.8125rem', color: 'var(--text-2)' } as const
const link = { background: 'none', border: 'none', color: 'var(--brand)', cursor: 'pointer', padding: 0, fontSize: '0.8125rem', fontWeight: 600 } as const

export default function AdminDemosPage() {
  const router = useRouter()
  const [demos, setDemos] = useState<Demo[]>([])
  const [venues, setVenues] = useState<Venue[]>([])
  const [activity, setActivity] = useState<Record<string, Activity>>({})
  const [general, setGeneral] = useState<{ email: string; password: string } | null>(null)
  // A login copied to the clipboard, for a moment's "Copied".
  const [copied, setCopied] = useState('')
  const [loading, setLoading] = useState(true)
  const [form, setForm] = useState<Form | null>(null)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  // What to send a prospect: the sign-in page, email and password.
  function copyLogin(key: string, email: string, password: string | null) {
    navigator.clipboard.writeText(
      `${window.location.origin}/demo\nEmail: ${email}${password ? `\nPassword: ${password}` : ''}`)
    setCopied(key)
    setTimeout(() => setCopied(c => (c === key ? '' : c)), 1500)
  }

  // A new or reset password, just made.
  const [shown, setShown] = useState<{ demo: Demo; password: string } | null>(null)

  // Bumped to reload the list after a change.
  const [version, setVersion] = useState(0)
  const load = () => setVersion(v => v + 1)

  useEffect(() => {
    async function fetchDemos() {
      const res = await fetch('/api/admin/demos', { cache: 'no-store' })
      if (res.status === 401) { router.push('/login'); return }
      const json = await res.json()
      setDemos(json.demos ?? [])
      setVenues(json.venues ?? [])
      setActivity(Object.fromEntries(((json.activity ?? []) as Activity[]).map(a => [a.demo_id, a])))
      setGeneral(json.general ?? null)
      setLoading(false)
    }
    fetchDemos()
  }, [router, version])

  const parsed = useMemo(() => form ? parseMenuText(form.menu) : null, [form])
  const dishCount = parsed?.sections.reduce((n, s) => n + s.items.length, 0) ?? 0

  async function save() {
    if (!form || !parsed) return
    if (!form.name.trim()) { setError('Give the demo a name'); return }
    if (!form.venueId && !dishCount) { setError('The menu needs at least one dish'); return }
    setSaving(true); setError('')
    const body = {
      name: form.name.trim(),
      // A linked demo takes everything but how busy it is from the venue.
      profile: form.venueId
        ? { name: form.name.trim(), ordersPerDay: parseInt(form.ordersPerDay, 10) || 40,
            openDays: form.openDays.slice().sort(), hours: { from: form.from, until: form.until } }
        : profileFrom(form, parsed.sections),
      source_venue_id: form.venueId || null,
      expires_at: form.expires ? new Date(`${form.expires}T23:59:59`).toISOString() : null,
    }
    const res = await fetch(form.id ? `/api/admin/demos/${form.id}` : '/api/admin/demos', {
      method: form.id ? 'PATCH' : 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const json = await res.json().catch(() => ({}))
    setSaving(false)
    if (!res.ok) { setError(json.error ?? 'Could not save'); return }
    if (json.password) setShown({ demo: json.demo, password: json.password })
    setForm(null)
    load()
  }

  async function patch(d: Demo, change: Record<string, unknown>) {
    const res = await fetch(`/api/admin/demos/${d.id}`, {
      method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(change),
    })
    const json = await res.json().catch(() => ({}))
    if (json.password) setShown({ demo: json.demo, password: json.password })
    load()
  }

  async function remove(d: Demo) {
    if (!confirm(`Delete the demo for ${d.name}? Its login stops working.`)) return
    await fetch(`/api/admin/demos/${d.id}`, { method: 'DELETE' })
    load()
  }

  async function importCsv(file: File) {
    if (!form) return
    const { text, warnings } = csvToMenuText(await file.text())
    if (text) setForm({ ...form, menu: form.menu.trim() ? `${form.menu.trim()}\n\n${text}` : text })
    setError(warnings.slice(0, 3).join(' · '))
  }

  const venueName = (id: string | null) => venues.find(v => v.id === id)?.name
  // A demo made from one of the venues: its name, the venue's.
  const fromVenue = (v: Venue) => {
    setError('')
    setForm({ ...formFrom(null), venueId: v.id, name: v.name })
  }

  const status = (d: Demo) =>
    d.disabled ? ['Off', '#fee2e2', '#b91c1c']
      : d.expires_at && new Date(d.expires_at) < new Date() ? ['Ended', '#f3f4f6', '#6b7280']
        : ['Live', '#dcfce7', '#15803d']

  if (loading) return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ color: 'var(--text-3)' }}>Loading…</div>
    </div>
  )

  return (
    <div style={{ minHeight: '100vh', background: 'var(--surface-2)' }}>
      <header style={{
        background: 'var(--surface)', borderBottom: '1px solid var(--border)',
        padding: '0 1.5rem', display: 'flex', alignItems: 'center', gap: '1rem', height: 60,
      }}>
        <Logo size={32} compact />
        <span style={{ color: 'var(--text-3)', fontSize: '0.875rem' }}>›</span>
        <span style={{ fontSize: '0.875rem', fontWeight: 600 }}>Demos</span>
        <div style={{ flex: 1 }} />
        <span style={{
          fontSize: '0.75rem', fontWeight: 600, padding: '2px 10px', borderRadius: 99,
          background: '#fef3c7', color: '#b45309',
        }}>Admin</span>
        <button onClick={async () => { await createClient().auth.signOut(); window.location.href = '/login' }}
          style={{ fontSize: '0.875rem', color: 'var(--text-2)', background: 'none', border: '1px solid var(--border)', borderRadius: 6, padding: '0.375rem 0.75rem', cursor: 'pointer' }}>
          Sign out
        </button>
      </header>

      <main style={{ maxWidth: 1040, margin: '0 auto', padding: '2rem 1.5rem' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: '1rem' }}>
          <div>
            <h1 style={{ fontSize: '1.25rem', fontWeight: 700 }}>Demos</h1>
            <p style={small}>A browser demo of the app for a prospect, with its own login.</p>
          </div>
          <button className="btn-primary" style={{ width: 'auto', padding: '0.5rem 1rem' }}
            onClick={() => { setError(''); setForm(formFrom(null)) }}>
            New demo
          </button>
        </div>

        {shown && (
          <div className="card" style={{ marginBottom: '1rem', borderColor: 'var(--brand)' }}>
            <div style={{ fontWeight: 700, marginBottom: 6 }}>Login for {shown.demo.name}</div>
            <div style={small}>Send these to the prospect. The password stays on this page too.</div>
            <pre style={{ background: 'var(--surface-2)', padding: '0.75rem', borderRadius: 8, marginTop: 8, fontSize: '0.875rem', whiteSpace: 'pre-wrap' }}>
{`${window.location.origin}/demo
Email: ${shown.demo.login_email}
Password: ${shown.password}`}
            </pre>
            <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
              <button style={link} onClick={() => navigator.clipboard.writeText(
                `${window.location.origin}/demo\nEmail: ${shown.demo.login_email}\nPassword: ${shown.password}`)}>
                Copy
              </button>
              <button style={link} onClick={() => setShown(null)}>Done</button>
            </div>
          </div>
        )}

        {venues.length > 0 && (
          <div className="card" style={{ marginBottom: '1rem' }}>
            <div style={{ fontWeight: 700 }}>Your venues</div>
            <div style={{ ...small, marginBottom: 10 }}>
              The venues in the super admin account. A demo made from one shows its menu, options,
              stations and floor plan as they are, and follows your edits to it (the next time the
              demo is opened). Sales, orders and bookings in the demo are made up.
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              {venues.filter(v => v.own !== false).map(v => {
                const linked = demos.filter(d => d.source_venue_id === v.id).length
                return (
                  <div key={v.id} style={{
                    border: '1px solid var(--border)', borderRadius: 8, padding: '0.5rem 0.75rem',
                    display: 'flex', alignItems: 'center', gap: 10,
                  }}>
                    <div>
                      <div style={{ fontWeight: 600, fontSize: '0.875rem' }}>{v.name}</div>
                      <div style={small}>{v.currency ?? '—'}{linked ? ` · ${linked} demo${linked > 1 ? 's' : ''}` : ''}</div>
                    </div>
                    <button style={link} onClick={() => fromVenue(v)}>Make demo</button>
                  </div>
                )
              })}
            </div>
          </div>
        )}

        {demos.length === 0 ? (
          <div className="card" style={{ textAlign: 'center', padding: '3rem', color: 'var(--text-3)' }}>
            No demos yet.
          </div>
        ) : (
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '0.875rem' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--text-3)', fontSize: '0.75rem' }}>
                  {['Demo', 'Login and password', 'Ends', 'Visits', 'Status', ''].map(h =>
                    <th key={h} style={{ padding: '0.75rem 1rem', fontWeight: 600 }}>{h}</th>)}
                </tr>
              </thead>
              <tbody>
                {general && (
                  <tr style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <div style={{ fontWeight: 700 }}>General demo</div>
                      <div style={small}>Taverna Aegean · built in</div>
                    </td>
                    <td style={{ padding: '0.75rem 1rem', ...small }}>
                      <div>{general.email}</div>
                      <div style={{ fontFamily: 'ui-monospace, monospace', color: 'var(--text)' }}>{general.password}</div>
                      <button style={link} onClick={() => copyLogin('general', general.email, general.password)}>
                        {copied === 'general' ? 'Copied' : 'Copy login'}
                      </button>
                    </td>
                    <td style={{ padding: '0.75rem 1rem', ...small }}>Never</td>
                    <td style={{ padding: '0.75rem 1rem', ...small }}>—</td>
                    <td style={{ padding: '0.75rem 1rem' }}>
                      <span style={{ fontSize: '0.75rem', fontWeight: 600, padding: '2px 8px', borderRadius: 99, background: '#dcfce7', color: '#15803d' }}>Live</span>
                    </td>
                    <td style={{ padding: '0.75rem 1rem', ...small }}>
                      <a style={link} href="/app-demo/index.html" target="_blank" rel="noreferrer">Open</a>
                    </td>
                  </tr>
                )}
                {demos.map(d => {
                  const [label, bg, fg] = status(d)
                  const dishes = (d.profile.sections ?? []).reduce((n, s) => n + s.items.length, 0)
                  return (
                    <tr key={d.id} style={{ borderTop: '1px solid var(--border)' }}>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <div style={{ fontWeight: 700 }}>{d.name}</div>
                        <div style={small}>
                          {d.source_venue_id
                            ? `${venues.find(v => v.id === d.source_venue_id)?.own === false ? 'Venue' : 'Your venue'} ${venueName(d.source_venue_id) ?? d.source_venue_id}${venues.find(v => v.id === d.source_venue_id)?.own === false ? ' (its own account)' : ''} · as it is now`
                            : <>{d.profile.country ?? '—'} · {d.builtin ? 'built in' : `${dishes} dishes`} · {d.profile.stores?.length ?? 1} store{(d.profile.stores?.length ?? 1) > 1 ? 's' : ''}</>}
                        </div>
                      </td>
                      <td style={{ padding: '0.75rem 1rem', ...small }}>
                        <div>{d.login_email}</div>
                        <div style={{ fontFamily: 'ui-monospace, monospace', color: 'var(--text)' }}>
                          {d.password_text ?? 'not recorded: use New password'}
                        </div>
                        <button style={link} onClick={() => copyLogin(d.id, d.login_email, d.password_text)}>
                          {copied === d.id ? 'Copied' : 'Copy login'}
                        </button>
                      </td>
                      <td style={{ padding: '0.75rem 1rem', ...small }}>{d.expires_at ? fmt(d.expires_at).slice(0, 6) : 'Never'}</td>
                      <td style={{ padding: '0.75rem 1rem', ...small }}>
                        <Visits a={activity[d.id]} />
                      </td>
                      <td style={{ padding: '0.75rem 1rem' }}>
                        <span style={{ fontSize: '0.75rem', fontWeight: 600, padding: '2px 8px', borderRadius: 99, background: bg, color: fg }}>{label}</span>
                      </td>
                      <td style={{ padding: '0.75rem 1rem', whiteSpace: 'nowrap' }}>
                        <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                          <a style={link} href={`/api/admin/demos/${d.id}/open`} target="_blank" rel="noreferrer">Open</a>
                          {!d.builtin && <>
                            <button style={link} onClick={() => { setError(''); setForm(formFrom(d)) }}>Edit</button>
                            <button style={link} onClick={() => { setError(''); setForm(formFrom(d, true)) }}>Copy</button>
                          </>}
                          <button style={link} onClick={() => patch(d, { resetPassword: true })}>New password</button>
                          <button style={link} onClick={() => patch(d, { disabled: !d.disabled })}>{d.disabled ? 'Turn on' : 'Turn off'}</button>
                          <button style={{ ...link, color: '#b91c1c' }} onClick={() => remove(d)}>Delete</button>
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </main>

      {form && (
        <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.35)', display: 'flex', justifyContent: 'flex-end', zIndex: 50 }}
          onClick={e => { if (e.target === e.currentTarget) setForm(null) }}>
          <div style={{ width: 'min(760px, 100%)', height: '100%', overflowY: 'auto', background: 'var(--surface)', padding: '1.5rem' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '1rem' }}>
              <h2 style={{ fontSize: '1.125rem', fontWeight: 700 }}>{form.id ? `Edit ${form.name}` : 'New demo'}</h2>
              <button onClick={() => setForm(null)} style={{ background: 'none', border: 'none', fontSize: '1.5rem', cursor: 'pointer', color: 'var(--text-3)' }}>×</button>
            </div>
            {error && <div className="error-box" style={{ marginBottom: '1rem' }}>{error}</div>}

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '0.875rem' }}>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Built from</label>
                <select value={form.venueId} onChange={e => {
                  const v = venues.find(x => x.id === e.target.value)
                  setForm({ ...form, venueId: e.target.value, name: v && !form.name.trim() ? v.name : form.name })
                }}>
                  {venues.map(v => <option key={v.id} value={v.id}>{v.own === false ? `${v.name}, its own account` : `Your venue: ${v.name}`} (stays in step with it)</option>)}
                  <option value="">A menu typed here</option>
                </select>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Business name</label>
                <input value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} placeholder="Oka Tapasu" />
              </div>
              {form.venueId ? (<>
                <div className="field">
                  <label>Demo ends</label>
                  <input type="date" value={form.expires} onChange={e => setForm({ ...form, expires: e.target.value })} />
                </div>
                <div className="field">
                  <label>About how many orders a day (made up)</label>
                  <input value={form.ordersPerDay} inputMode="numeric" onChange={e => setForm({ ...form, ordersPerDay: e.target.value })} />
                </div>
                <div style={{ ...small, gridColumn: '1 / -1', lineHeight: 1.6 }}>
                  The menu, option groups, stations, courses, floor plan, opening hours, currency, VAT and
                  settings come from {venueName(form.venueId) ?? 'the venue'} each time the demo opens:
                  change them in the app and the demo follows. Staff, customers, orders and stock are never
                  shown; the demo makes up two weeks of sales and a service in progress.
                </div>
              </>) : (<>
              <div className="field">
                <label>Country</label>
                <select value={form.country} onChange={e => {
                  const c = COUNTRIES.find(x => x.code === e.target.value)!
                  setForm({ ...form, country: c.code, currency: c.currency, vat: String(c.vat), locale: c.locale })
                }}>
                  {COUNTRIES.map(c => <option key={c.code} value={c.code}>{c.label}</option>)}
                </select>
              </div>
              <div className="field">
                <label>Language</label>
                <select value={form.locale} onChange={e => setForm({ ...form, locale: e.target.value })}>
                  <option value="en">English</option><option value="el">Greek</option><option value="de">German</option>
                </select>
              </div>
              <div className="field">
                <label>Currency</label>
                <input value={form.currency} onChange={e => setForm({ ...form, currency: e.target.value })} />
              </div>
              <div className="field">
                <label>VAT %</label>
                <input value={form.vat} inputMode="decimal" onChange={e => setForm({ ...form, vat: e.target.value })} />
              </div>
              <div className="field">
                <label>Service</label>
                <select value={form.service} onChange={e => setForm({ ...form, service: e.target.value })}>
                  <option value="tables">Table service and counter</option>
                  <option value="counter">Counter only</option>
                  <option value="delivery">Delivery and collection</option>
                </select>
              </div>
              <div className="field">
                <label>Demo ends</label>
                <input type="date" value={form.expires} onChange={e => setForm({ ...form, expires: e.target.value })} />
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Stores — one per line: name | address (empty = one store, the business name)</label>
                <textarea rows={2} value={form.stores} onChange={e => setForm({ ...form, stores: e.target.value })}
                  placeholder="Oka Tapasu | 4 The Greenmarket, Carlisle" />
              </div>
              {form.service === 'tables' && (
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Table areas — one per line: area | number of tables</label>
                  <textarea rows={2} value={form.areas} onChange={e => setForm({ ...form, areas: e.target.value })}
                    placeholder={'Restaurant | 12\nTerrace | 6'} />
                </div>
              )}
              {form.country === 'GR' && (
                <div className="field" style={{ gridColumn: '1 / -1' }}>
                  <label>Sells on</label>
                  <div style={{ display: 'flex', gap: 16 }}>
                    {['efood', 'wolt'].map(p => (
                      <label key={p} style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 400 }}>
                        <input type="checkbox" style={{ width: 'auto' }} checked={form.platforms.includes(p)}
                          onChange={e => setForm({ ...form, platforms: e.target.checked ? [...form.platforms, p] : form.platforms.filter(x => x !== p) })} />
                        {p === 'wolt' ? 'Wolt' : 'efood'}
                      </label>
                    ))}
                  </div>
                </div>
              )}
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <label>Open days and hours (for the made-up sales history)</label>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
                  {DAY_NAMES.map((d, i) => (
                    <label key={d} style={{ display: 'flex', gap: 4, alignItems: 'center', fontWeight: 400 }}>
                      <input type="checkbox" style={{ width: 'auto' }} checked={form.openDays.includes(i + 1)}
                        onChange={e => setForm({ ...form, openDays: e.target.checked ? [...form.openDays, i + 1] : form.openDays.filter(x => x !== i + 1) })} />
                      {d}
                    </label>
                  ))}
                  <input type="time" value={form.from} style={{ width: 'auto' }} onChange={e => setForm({ ...form, from: e.target.value })} />
                  <span>to</span>
                  <input type="time" value={form.until} style={{ width: 'auto' }} onChange={e => setForm({ ...form, until: e.target.value })} />
                  <span style={small}>about</span>
                  <input value={form.ordersPerDay} inputMode="numeric" style={{ width: 70 }} onChange={e => setForm({ ...form, ordersPerDay: e.target.value })} />
                  <span style={small}>orders a day</span>
                </div>
              </div>
              <div className="field" style={{ gridColumn: '1 / -1' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                  <label>Menu</label>
                  <label style={{ ...link, cursor: 'pointer' }}>
                    Import a spreadsheet (CSV)
                    <input type="file" accept=".csv,text/csv,.txt" style={{ display: 'none' }}
                      onChange={e => { const f = e.target.files?.[0]; if (f) importCsv(f); e.target.value = '' }} />
                  </label>
                </div>
                <textarea rows={18} value={form.menu} spellCheck={false}
                  style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.8125rem' }}
                  onChange={e => setForm({ ...form, menu: e.target.value })}
                  placeholder={'# Small Plates | starter | kitchen\nMiso Aubergine | 8.95 | maple & peanut dressing | GF VG\nOKA Gyoza (4 pcs) | 9.25\n+ Filling: Chicken, Prawn, Veg\n\n# Drinks | drink | bar\nAsahi | 5.50'} />
                <div style={{ ...small, marginTop: 6 }}>
                  {parsed?.sections.length ?? 0} sections, {dishCount} dishes
                  {parsed?.warnings.length ? ` · ${parsed.warnings.length} line(s) skipped: ${parsed.warnings[0]}` : ''}
                </div>
                <details style={{ ...small, marginTop: 6 }}>
                  <summary style={{ cursor: 'pointer' }}>How to write the menu</summary>
                  <p style={{ marginTop: 6, lineHeight: 1.6 }}>
                    <code># Section | course | station</code> starts a section. Courses: {COURSES.join(', ')}.
                    The station is the kitchen screen it goes to (kitchen, bar, sushi…).
                    Add <code>| days: Mon Wed Fri</code> for a section that changes by weekday.<br />
                    <code>Dish | 8.95 | description | GF V VG DF H R | milk, nuts</code> is a dish (tags and allergens optional).<br />
                    <code>+ Size: 4 pieces, 8 pieces +7.50</code> adds a choice to the dish above;
                    <code>+ Extras (any): Egg +1.00, Chilli oil</code> lets guests pick any.<br />
                    A spreadsheet needs the columns section, course, station, name, price, description, tags, allergens (only name and price required).
                  </p>
                </details>
              </div>
              </>)}
            </div>

            <div style={{ display: 'flex', gap: 12, marginTop: '1.25rem' }}>
              <button className="btn-primary" style={{ width: 'auto', padding: '0.625rem 1.25rem' }} disabled={saving} onClick={save}>
                {saving ? 'Saving…' : form.id ? 'Save' : 'Create demo and login'}
              </button>
              <button className="btn-outline" style={{ width: 'auto', padding: '0.625rem 1.25rem' }} onClick={() => setForm(null)}>Cancel</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

// What the prospect did: visits and time on screen, the last visit, and
// sign-in attempts that failed (a wrong password, or after the demo ended).
function Visits({ a }: { a: Activity | undefined }) {
  if (!a || (!a.visits && !a.signins_failed)) return <span>Not opened yet</span>
  return (
    <div style={{ lineHeight: 1.5 }}>
      {a.visits > 0 && <>
        <div style={{ color: 'var(--text)' }}>
          {a.visits} visit{a.visits > 1 ? 's' : ''} · {duration(a.seconds)} in all
        </div>
        <div>
          Last {fmt(a.last_started)}, {duration(a.last_seconds ?? 0)}
          {a.last_device ? ` on a ${a.last_device}` : ''}
        </div>
      </>}
      {a.signins_failed > 0 && (
        <div style={{ color: '#b45309' }}>
          {a.signins_failed} failed sign-in{a.signins_failed > 1 ? 's' : ''}, last {fmt(a.last_failed)}
        </div>
      )}
    </div>
  )
}
