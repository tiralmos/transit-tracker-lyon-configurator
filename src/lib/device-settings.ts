// Turns the settings a display reports (the "settings" of its status page)
// back into the configurator's state, so they can be edited.

import { api, type RouteMap } from "./api"
import { ROW_NAMES_SETTINGS, ROWS_SETTINGS } from "./device"
import type { BikeRow, ConfigState, DisplayRow, TimeSlot, TransitRow } from "./state"

export type DeviceSettings = Record<string, string>

function joinSettings(settings: DeviceSettings, ids: string[]) {
  return ids
    .map((id) => settings[id] ?? "")
    .filter((part) => part !== "")
    .join("\n")
}

function lines(text: string | undefined) {
  return (text ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "")
}

/** "ws://192.168.1.10:3001/" to "http://192.168.1.10:3001" */
function apiBaseFromWebSocket(url: string | undefined): string | null {
  if (!url) return null
  try {
    const parsed = new URL(url)
    if (parsed.protocol !== "ws:" && parsed.protocol !== "wss:") return null
    parsed.protocol = parsed.protocol === "ws:" ? "http:" : "https:"
    return parsed.origin
  } catch {
    return null
  }
}

function slotTime(hhmm: string) {
  return /^\d{4}$/.test(hhmm) ? `${hhmm.slice(0, 2)}:${hhmm.slice(2)}` : null
}

interface ParsedRow {
  kind: "transit" | "bike"
  routeId?: string
  stopId?: string
  offsetSeconds?: number
  stationId?: string
}

function parseRows(text: string) {
  const slots: { start: string | null; end: string | null; rows: ParsedRow[] }[] = [
    { start: null, end: null, rows: [] }
  ]
  for (const line of lines(text)) {
    const [type, value] = line.split(";")
    if (!value) continue
    if (type === "s") {
      const [from, to] = value.split("-")
      const start = slotTime(from ?? "")
      const end = slotTime(to ?? "")
      if (start && end) slots.push({ start, end, rows: [] })
    } else if (type === "b") {
      slots[slots.length - 1].rows.push({ kind: "bike", stationId: value.trim() })
    } else if (type === "t") {
      const [routeId, stopId, offset] = value.split(",").map((part) => part.trim())
      if (routeId && stopId) {
        slots[slots.length - 1].rows.push({
          kind: "transit",
          routeId,
          stopId,
          offsetSeconds: Number(offset) || 0
        })
      }
    }
  }
  return slots
}

function withoutFeed(id: string) {
  return id.replace(/^[^:]*:/, "")
}

/**
 * The display's settings as configurator state. Lines and stops are looked
 * up in the API for their names and colors; what it doesn't know keeps its
 * ID as name. The orientation isn't stored on the display, so it stays.
 */
export async function settingsToConfig(
  settings: DeviceSettings,
  current: ConfigState
): Promise<ConfigState> {
  const names = new Map<string, string>()
  for (const line of lines(joinSettings(settings, ROW_NAMES_SETTINGS))) {
    const separator = line.lastIndexOf(";")
    if (separator > 0) names.set(line.slice(0, separator), line.slice(separator + 1))
  }

  let rowsText = joinSettings(settings, ROWS_SETTINGS)
  // A display updated from the bike-only firmware may still have only these
  if (!rowsText && settings.stations_config) {
    rowsText = settings.stations_config
      .split(";")
      .filter(Boolean)
      .map((id) => `b;${id}`)
      .join("\n")
  }
  const parsed = parseRows(rowsText)

  // Names and colors from the API
  const routeIds = [
    ...new Set(
      parsed.flatMap((slot) => slot.rows).flatMap((row) => (row.routeId ? [row.routeId] : []))
    )
  ]
  const routeMaps = new Map<string, RouteMap>()
  await Promise.all(
    routeIds.map(async (routeId) => {
      try {
        routeMaps.set(routeId, await api.getRouteMap(routeId))
      } catch {
        // unknown line, or an API without line maps
      }
    })
  )
  const stationNames = new Map<string, string>()
  if (parsed.some((slot) => slot.rows.some((row) => row.kind === "bike"))) {
    try {
      for (const station of await api.listStations())
        stationNames.set(station.stationId, station.name)
    } catch {
      // keep the IDs
    }
  }

  const stopTimeOffsets: Record<string, number> = {}

  const toRow = (row: ParsedRow): DisplayRow => {
    if (row.kind === "bike") {
      const stationId = row.stationId!
      const bike: BikeRow = {
        kind: "bike",
        stationId,
        name: stationNames.get(stationId) ?? `Station ${withoutFeed(stationId)}`,
        customName: names.get(stationId) ?? ""
      }
      return bike
    }
    const routeId = row.routeId!
    const stopId = row.stopId!
    const map = routeMaps.get(routeId)
    const stop = map?.stops.find((s) => s.stopId === stopId)
    const headsigns = [
      ...new Set(
        (map?.patterns ?? []).filter((p) => p.stopIds.includes(stopId)).map((p) => p.headsign)
      )
    ]
    if (row.offsetSeconds) {
      stopTimeOffsets[stopId] = Math.round(-row.offsetSeconds / 60)
    }
    const transit: TransitRow = {
      kind: "transit",
      routeId,
      routeName: map?.route.name ?? withoutFeed(routeId),
      color: map?.route.color ?? null,
      headsigns,
      stopId,
      stopCode: stop?.stopCode ?? null,
      stopName: stop?.name ?? `Stop ${withoutFeed(stopId)}`,
      customName: names.get(`${routeId},${stopId}`) ?? ""
    }
    return transit
  }

  const rows = parsed[0].rows.map(toRow)
  const timeSlots: TimeSlot[] = parsed.slice(1).map((slot) => ({
    id: crypto.randomUUID(),
    start: slot.start!,
    end: slot.end!,
    rows: slot.rows.map(toRow)
  }))

  const brightness = /^(\d+)%$/.exec(settings.brightness_config ?? "")
  const pick = <T extends string>(value: string | undefined, options: readonly T[], fallback: T) =>
    options.includes(value as T) ? (value as T) : fallback

  return {
    ...current,
    apiBaseUrl: apiBaseFromWebSocket(settings.base_url_config) ?? current.apiBaseUrl,
    rows,
    timeSlots,
    brightness: brightness ? Number(brightness[1]) : null,
    headerText: settings.header_text_config ?? "",
    abbreviations: lines(settings.abbreviations_config).map((line) => {
      const [from, to] = line.split(";")
      return { from, to: to ?? "" }
    }),
    routeStyles: lines(settings.route_styles_config).flatMap((line) => {
      const [routeId, name, color] = line.split(";")
      return routeId && name && color ? [{ routeId, name, color: `#${color}` }] : []
    }),
    stopTimeOffsets,
    timeDisplay: pick(settings.time_display_config, ["arrival", "departure"], current.timeDisplay),
    timeUnits: pick(settings.time_units_config, ["long", "short", "none"], current.timeUnits),
    nameOverflow:
      settings.scroll_names_config === undefined
        ? current.nameOverflow
        : settings.scroll_names_config === "ON"
          ? "scroll"
          : "hidden",
    localization: {
      now: settings.now_str_config ?? current.localization.now,
      minLong: settings.min_long_str_config ?? current.localization.minLong,
      minShort: settings.min_short_str_config ?? current.localization.minShort,
      hoursShort: settings.hours_short_str_config ?? current.localization.hoursShort
    },
    alerts: settings.alerts_config === undefined ? current.alerts : settings.alerts_config === "on",
    logoColor: pick(settings.logo_color_config, ["red", "temperature"], current.logoColor),
    weather:
      settings.weather_config === undefined ? current.weather : settings.weather_config === "on"
  }
}
