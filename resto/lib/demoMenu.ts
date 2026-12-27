// The demo builder's menu, as text the admin can paste and edit, or as a
// spreadsheet saved as CSV. Both become the profile's sections
// (kitchenflow lib/core/demo/demo_profile.dart reads them).
//
// Text format, one line each:
//   # Small Plates | starter | kitchen          a section: name | course | station | days
//   Miso Aubergine | 8.95 | maple & peanut dressing | GF VG | peanuts
//                                               a dish: name | price | description | tags | allergens
//   + Filling: Chicken, Prawn, Veg              a required choice on the dish above
//   + Size: 4 pieces, 8 pieces +7.50            …with a price on a choice
//   + Extras (any): Egg +1.00, Chilli oil       any number of choices
//
// Courses: drink, starter, main, side, dessert. Tags: GF (gluten free),
// V (vegetarian), VG (vegan), DF (dairy free), H (halal), R (raw fish).
// Days, for a menu that changes by weekday: "days: Mon Wed Fri".
//
// CSV: a header row with section, course, station, name, price,
// description, tags, allergens (any order; only name and price needed).

export type DemoChoice = { name: string; price: number }
export type DemoOption = { name: string; multi?: boolean; choices: DemoChoice[] }
export type DemoItem = {
  name: string
  price: number
  description?: string
  tags?: string[]
  allergens?: string[]
  options?: DemoOption[]
}
export type DemoSection = {
  name: string
  course: string
  station: string
  weekdays?: number[]
  items: DemoItem[]
}

export const COURSES = ['drink', 'starter', 'main', 'side', 'dessert']
const TAGS = ['GF', 'V', 'VG', 'DF', 'H', 'R']
const DAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']

function pence(text: string): number | null {
  const t = text.replace(/[£€$\s]/g, '').replace(',', '.')
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null
  return Math.round(parseFloat(t) * 100)
}

const money = (p: number) => (p / 100).toFixed(2)

// Fields joined with " | ", empty ones at the end left off.
function row(fields: string[]): string {
  const f = fields.map(x => x.trim())
  while (f.length > 2 && !f[f.length - 1]) f.pop()
  return f.join(' | ')
}

// A course from what people write ("Mains", "Drinks", "Dessert").
function course(text: string | undefined, sectionName: string): string {
  const t = (text || sectionName).toLowerCase()
  if (COURSES.includes(t)) return t
  if (/drink|beer|wine|cocktail|coffee|tea|soft|bar|sake|spirit/.test(t)) return 'drink'
  if (/start|small|appet|tapas|mezze|meze|snack|bao|sushi|nigiri|sashimi/.test(t)) return 'starter'
  if (/side|fries|extra/.test(t)) return 'side'
  if (/dessert|sweet|cake|ice/.test(t)) return 'dessert'
  return 'main'
}

function stationOf(text: string | undefined, c: string): string {
  const t = (text ?? '').trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '')
  return t || (c === 'drink' ? 'bar' : 'kitchen')
}

function days(text: string | undefined): number[] | undefined {
  const m = text?.match(/days?\s*:\s*(.+)/i)
  if (!m) return undefined
  const out = m[1].toLowerCase().split(/[\s,]+/)
    .map(d => DAYS.indexOf(d.slice(0, 3)) + 1).filter(d => d > 0)
  return out.length ? out : undefined
}

function tags(text: string | undefined): string[] {
  return (text ?? '').toUpperCase().split(/[\s,/]+/).filter(t => TAGS.includes(t))
}

function allergens(text: string | undefined): string[] {
  return (text ?? '').split(',').map(a => a.trim().toLowerCase()).filter(Boolean)
}

function option(line: string): DemoOption | null {
  const m = line.match(/^\+\s*([^:]+):\s*(.+)$/)
  if (!m) return null
  let name = m[1].trim()
  const multi = /\(any\)/i.test(name)
  name = name.replace(/\(any\)/i, '').trim()
  const choices = m[2].split(',').map(c => c.trim()).filter(Boolean).map(c => {
    const pm = c.match(/^(.*?)\s*\+\s*([£€$]?\s*\d+(?:[.,]\d{1,2})?)$/)
    return pm
      ? { name: pm[1].trim(), price: pence(pm[2]) ?? 0 }
      : { name: c, price: 0 }
  })
  return choices.length ? { name, ...(multi ? { multi } : {}), choices } : null
}

export function parseMenuText(text: string): { sections: DemoSection[]; warnings: string[] } {
  const sections: DemoSection[] = []
  const warnings: string[] = []
  let section: DemoSection | null = null
  let item: DemoItem | null = null
  text.split(/\r?\n/).forEach((raw, i) => {
    const line = raw.trim()
    if (!line || line.startsWith('//')) return
    if (line.startsWith('#')) {
      const f = line.replace(/^#+/, '').split('|').map(s => s.trim())
      const c = course(f[1], f[0])
      section = { name: f[0] || 'Menu', course: c, station: stationOf(f[2], c), items: [] }
      const d = days(f.slice(1).join(' '))
      if (d) section.weekdays = d
      sections.push(section)
      item = null
      return
    }
    if (line.startsWith('+')) {
      const o = option(line)
      if (!item || !o) warnings.push(`Line ${i + 1}: a choice needs a dish above it`)
      else (item.options ??= []).push(o)
      return
    }
    const f = line.split('|').map(s => s.trim())
    const price = pence(f[1] ?? '')
    if (!f[0] || price === null) {
      warnings.push(`Line ${i + 1}: "${line.slice(0, 40)}" needs a name | price`)
      item = null
      return
    }
    if (!section) {
      section = { name: 'Menu', course: 'main', station: 'kitchen', items: [] }
      sections.push(section)
    }
    item = { name: f[0], price }
    if (f[2]) item.description = f[2]
    const t = tags(f[3])
    if (t.length) item.tags = t
    const a = allergens(f[4])
    if (a.length) item.allergens = a
    ;(section as DemoSection).items.push(item)
  })
  return { sections: sections.filter(s => s.items.length), warnings }
}

export function menuToText(sections: DemoSection[]): string {
  const dayText = (d?: number[]) =>
    d?.length ? ` | days: ${d.map(n => DAYS[n - 1][0].toUpperCase() + DAYS[n - 1].slice(1)).join(' ')}` : ''
  return sections.map(s => [
    `# ${s.name} | ${s.course} | ${s.station}${dayText(s.weekdays)}`,
    ...s.items.flatMap(it => [
      row([it.name, money(it.price), it.description ?? '', (it.tags ?? []).join(' '),
        (it.allergens ?? []).join(', ')]),
      ...(it.options ?? []).map(o =>
        `+ ${o.name}${o.multi ? ' (any)' : ''}: ${o.choices
          // A choice may be a plain name in a profile written by hand.
          .map(c => typeof c === 'string' ? c
            : c.price ? `${c.name} +${money(c.price)}` : c.name).join(', ')}`),
    ]),
  ].join('\n')).join('\n\n')
}

// CSV with quotes ("a, b" and "" for a quote).
function csvRows(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++ }
      else if (ch === '"') quoted = false
      else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',' || ch === ';' || ch === '\t') { row.push(cell); cell = '' }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++
      row.push(cell); rows.push(row); row = []; cell = ''
    } else cell += ch
  }
  if (cell || row.length) { row.push(cell); rows.push(row) }
  return rows.filter(r => r.some(c => c.trim()))
}

// A spreadsheet (saved as CSV) as menu text, ready to check and edit.
export function csvToMenuText(csv: string): { text: string; warnings: string[] } {
  const rows = csvRows(csv)
  if (rows.length < 2) return { text: '', warnings: ['The file has no rows under its header'] }
  const head = rows[0].map(h => h.trim().toLowerCase())
  const col = (...names: string[]) => head.findIndex(h => names.includes(h))
  const c = {
    section: col('section', 'category'), course: col('course', 'type'),
    station: col('station', 'printer'), name: col('name', 'dish', 'item'),
    price: col('price'), description: col('description', 'desc'),
    tags: col('tags', 'dietary'), allergens: col('allergens'),
  }
  if (c.name < 0 || c.price < 0) {
    return { text: '', warnings: ['The header row needs at least "name" and "price" columns'] }
  }
  const lines: string[] = []
  const warnings: string[] = []
  let current = ''
  rows.slice(1).forEach((r, i) => {
    const get = (k: number) => (k >= 0 ? (r[k] ?? '').trim() : '')
    const sec = get(c.section) || 'Menu'
    if (sec !== current) {
      current = sec
      lines.push('', `# ${sec}${get(c.course) ? ` | ${get(c.course)}` : ''}${get(c.station) ? ` | ${get(c.station)}` : ''}`)
    }
    const price = pence(get(c.price))
    if (!get(c.name) || price === null) {
      warnings.push(`Row ${i + 2}: needs a name and a price`)
      return
    }
    lines.push(row([get(c.name), money(price), get(c.description), get(c.tags), get(c.allergens)]))
  })
  return { text: lines.join('\n').trim(), warnings }
}
