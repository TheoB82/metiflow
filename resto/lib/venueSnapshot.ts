import type { SupabaseClient } from '@supabase/supabase-js'

// A demo linked to one of the admin's venues (Admin › Demos): that venue's
// own rows, read once each time the demo opens, for the demo app to load
// (kitchenflow lib/core/demo/venue_snapshot.dart). Only what a demo shows:
// the menu, its options, stations, courses and floor plan, and the
// settings listed below. Never staff, customers, orders, stock, QR PINs,
// keys or billing.

const TABLES: Record<string, string> = {
  stations: 'id, venue_id, name, display_label, is_active, sort_order',
  course_categories:
    'id, venue_id, name, course_type, station_id, display_order, colour, icon, vat_rate_percent',
  menus:
    'id, venue_id, name, type, available_days, time_from, time_until, service_period_ids, schedule, pricing, is_active, display_order, created_at, updated_at',
  menu_categories:
    'id, venue_id, name, display_order, colour, icon, is_active, available_from, available_until, course_category_id, period_ids, menu_id, available_days, menu_ids',
  menu_items:
    'id, venue_id, category_id, station_id, name, description, price, course_type, prep_time_minutes, is_active, is_available, image_url, allergen_flags, dietary_flags, display_order, set_menu_slots, serve_to_table, takeaway_vat_rate_bps, created_at, updated_at',
  modifier_groups:
    'id, menu_item_id, venue_id, name, is_required, min_choices, max_choices, allows_quantity, display_order',
  modifier_options:
    'id, group_id, venue_id, name, price_adj_pence, is_available, display_order, source_menu_item_id, allergen_flags, dietary_flags',
  dining_tables:
    'id, venue_id, name, capacity_min, capacity_max, section, x_pos, y_pos, shape, type, rotation, is_active, member_table_ids, display_order, theme, chair_layout, seat_labels, chair_names, original_layout, size_scale',
  table_combo_layouts: 'id, venue_id, combo_key, positions_json, updated_at',
}

// Of venues.settings_json: how the venue works, nothing private (no LAN
// key, hub devices or data-retention policy).
const SETTINGS = [
  'table_service', 'takeaway', 'reservations', 'order_filters', 'seat_selection',
  'quick_service', 'inventory', 'course_completion_mode', 'course_rules',
  'kitchen_mode', 'enable_stock_room', 'show_food_portions_left',
  'show_drinks_stock_left', 'delivery_platforms', 'uk_receipt_offer',
  'uk_service_charge_bps', 'preferred_locale', 'country',
]

const PAGE = 1000
const MAX_ROWS = 5000 // per table: far more than any menu, a guard only

async function allRows(supabase: SupabaseClient, table: string, venueId: string) {
  const out: Record<string, unknown>[] = []
  for (let from = 0; from < MAX_ROWS; from += PAGE) {
    const { data, error } = await supabase
      .from(table).select(TABLES[table]).eq('venue_id', venueId)
      .order('id').range(from, from + PAGE - 1)
    if (error) throw new Error(`${table}: ${error.message}`)
    const rows = (data ?? []) as unknown as Record<string, unknown>[]
    out.push(...rows)
    if (rows.length < PAGE) break
  }
  return out
}

export type VenueSnapshot = {
  venue: Record<string, unknown>
  rows: Record<string, Record<string, unknown>[]>
}

// The venue as it is now, or null when it doesn't exist.
export async function readVenueSnapshot(
  supabase: SupabaseClient, venueId: string,
): Promise<VenueSnapshot | null> {
  const { data: v, error } = await supabase
    .from('venues')
    .select('id, name, address, phone, currency, tax_rate_bps, logo_url, enable_table_service, enable_takeaway, opening_hours, service_periods, settings_json')
    .eq('id', venueId)
    .maybeSingle()
  if (error) throw new Error(`venues: ${error.message}`)
  if (!v) return null

  let all: Record<string, unknown> = {}
  try { all = JSON.parse((v.settings_json as string | null) ?? '{}') ?? {} } catch { /* none */ }
  const settings = Object.fromEntries(SETTINGS.filter(k => k in all).map(k => [k, all[k]]))
  const { settings_json: _omit, ...venue } = v
  void _omit

  const names = Object.keys(TABLES)
  const lists = await Promise.all(names.map(t => allRows(supabase, t, venueId)))
  return {
    venue: { ...venue, settings },
    rows: Object.fromEntries(names.map((t, i) => [t, lists[i]])),
  }
}

// The venues demos can be made from: those of the accounts in
// public.demo_source_accounts (the admin's super admin account).
export async function sourceVenues(supabase: SupabaseClient) {
  const { data: accounts, error } = await supabase
    .from('demo_source_accounts').select('user_id')
  if (error) throw new Error(error.message)
  const owners = (accounts ?? []).map(a => a.user_id as string)
  if (owners.length === 0) return []
  const { data, error: e2 } = await supabase
    .from('venues')
    .select('id, name, currency, enable_table_service, created_at')
    .in('owner_id', owners)
    .order('name')
    .limit(200)
  if (e2) throw new Error(e2.message)
  return (data ?? []) as {
    id: string; name: string; currency: string | null
    enable_table_service: boolean | null; created_at: string
  }[]
}

export async function isSourceVenue(supabase: SupabaseClient, venueId: string) {
  return (await sourceVenues(supabase)).some(v => v.id === venueId)
}
