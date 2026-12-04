// Displays on the home network: finding them, reading what they show, and
// updating their firmware.
//
// The configurator talks to a display through its own server: requests to
// /displays/proxy/<ip>/<path> are passed on to http://<ip>/<path> (see
// nginx.conf). That avoids the browser's rules on pages calling devices on
// the network (CORS, mixed content, local network access). The proxy only
// reaches home network addresses, and refuses requests that come through a
// Cloudflare Tunnel.

import {
  hexColor,
  type AlertLevel,
  type SimulatorOptions,
  type SimulatorRow,
  type SimulatorWeather,
  type UnitDisplay
} from "$lib/components/simulator/simulator"

const PROXY = "/displays/proxy"
const SAVED_KEY = "displays.saved"

/** What GET /transit-tracker/status returns (firmware with the status page). */
export interface DisplayStatus {
  name: string
  friendly_name: string
  firmware_version?: string
  esphome_version: string
  /** Seconds since the display started */
  uptime: number
  /** Unix time on the display, 0 until its clock is set */
  time: number
  /** Connected to the API */
  connected: boolean
  base_url: string
  feed_code: string
  /** Drawn instead of the rows; empty when the screen is dark */
  message?: string
  options: {
    limit: number
    header_text: string
    scroll_names: boolean
    display_departure_times: boolean
    unit_display: UnitDisplay
    time_strings: { now: string; min_long: string; min_short: string; hours_short: string }
    realtime_color: number
    show_alerts: boolean
    temperature_logo: boolean
    show_weather: boolean
  }
  weather?: { temperature: number; kind: string; is_day: boolean }
  rows_text: string
  row_names: Record<string, string>
  slots: { from?: string; to?: string; rows: number }[]
  /** Index in slots of the rows shown now, -1 if none */
  active_slot: number
  /** Rows of the active slot, including those that don't fit on screen */
  active_rows: number
  /** The rows on screen */
  rows: DisplayStatusRow[]
  /** Every setting the configurator can change, by ID (newer firmware) */
  settings?: Record<string, string>
}

export type DisplayStatusRow =
  | {
      kind: "transit"
      route_id: string
      stop_id: string
      time_offset: number
      route_name: string
      route_color: number
      custom_name?: string
      trip?: {
        route_name: string
        route_color: number
        headsign: string
        arrival_time: number
        departure_time: number
        realtime: boolean
      }
      alerts?: { level: AlertLevel; text: string; upcoming: boolean }[]
    }
  | {
      kind: "bike"
      station_id: string
      name: string
      station?: {
        docks: number
        mechanical: number
        electric: number
        renting: boolean
        returning: boolean
      }
    }

/** The display's "Firmware Update" entity, from ESPHome's web server */
export interface UpdateEntity {
  /** "NO UPDATE", "UPDATE AVAILABLE", "INSTALLING" (or similar) */
  state: string
  /** Latest version the display knows of */
  value: string
  current_version?: string
}

export type DisplayInfo =
  | { ip: string; kind: "ok"; status: DisplayStatus }
  /** A display whose firmware has no status page yet */
  | { ip: string; kind: "legacy"; update: UpdateEntity | null }
  | { ip: string; kind: "offline"; error: string }

export function proxyUrl(ip: string, path: string) {
  return `${PROXY}/${ip}${path}`
}

/** Accepts "192.168.1.20" (and ignores spaces, "http://" and a trailing slash) */
export function normalizeIp(text: string): string | null {
  const ip = text
    .trim()
    .replace(/^https?:\/\//, "")
    .replace(/\/.*$/, "")
  const parts = ip.split(".")
  if (parts.length !== 4) return null
  if (!parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) <= 255)) return null
  return parts.map(Number).join(".")
}

/** Home network addresses only, like the proxy */
export function isHomeNetworkIp(ip: string) {
  const [a, b] = ip.split(".").map(Number)
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31)
}

async function fetchWithTimeout(url: string, init: RequestInit = {}, timeoutMs = 4000) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" })
  } finally {
    clearTimeout(timer)
  }
}

/** Errors from the proxy itself: the display didn't answer */
function isProxyError(resp: Response) {
  return resp.status === 502 || resp.status === 504
}

export class ProxyRefusedError extends Error {}

export async function readStatus(ip: string): Promise<DisplayStatus | "missing"> {
  // The display builds the status in its main loop once asked, so the first
  // request after a while can come back "pending"
  for (let attempt = 0; attempt < 4; attempt++) {
    const resp = await fetchWithTimeout(proxyUrl(ip, "/transit-tracker/status"))
    if (resp.status === 403) {
      throw new ProxyRefusedError(await resp.text())
    }
    if (isProxyError(resp)) throw new Error("The display doesn't answer")
    if (resp.status === 404) return "missing"
    if (resp.status === 503) {
      await new Promise((resolve) => setTimeout(resolve, 700))
      continue
    }
    if (!resp.ok) throw new Error(`The display answered ${resp.status}`)
    return (await resp.json()) as DisplayStatus
  }
  throw new Error("The display is busy; try again")
}

/** The "Firmware Update" entity, or null if the device has none */
export async function readUpdateEntity(ip: string): Promise<UpdateEntity | null> {
  // ESPHome finds entities by name; older versions by object ID
  for (const path of [
    "/update/Firmware%20Update?detail=all",
    "/update/firmware_update?detail=all"
  ]) {
    const resp = await fetchWithTimeout(proxyUrl(ip, path))
    if (isProxyError(resp)) throw new Error("The display doesn't answer")
    if (!resp.ok) continue
    const type = resp.headers.get("content-type") ?? ""
    if (!type.includes("json")) continue
    return (await resp.json()) as UpdateEntity
  }
  return null
}

/** Reads a display by its IP address */
export async function readDisplay(ip: string): Promise<DisplayInfo> {
  try {
    const status = await readStatus(ip)
    if (status !== "missing") return { ip, kind: "ok", status }
    const update = await readUpdateEntity(ip)
    if (update) return { ip, kind: "legacy", update }
    return { ip, kind: "offline", error: "This device doesn't look like a Transit Tracker" }
  } catch (e: any) {
    if (e instanceof ProxyRefusedError) throw e
    const error = e?.name === "AbortError" ? "The display doesn't answer" : (e?.message ?? `${e}`)
    return { ip, kind: "offline", error }
  }
}

async function post(ip: string, path: string) {
  const resp = await fetchWithTimeout(proxyUrl(ip, path), { method: "POST" }, 8000)
  if (resp.status === 403) throw new ProxyRefusedError(await resp.text())
  if (isProxyError(resp)) throw new Error("The display doesn't answer")
  return resp
}

/**
 * Asks the display to install the latest firmware release. Returns how:
 * "button" (firmware with the Install Latest Firmware button: it checks for
 * the release itself), "install" (older firmware that already knew of the
 * release) or "restart" (older firmware: it checks for a release when it
 * starts, and installs it if its Auto-Update switch is on).
 */
export async function startFirmwareUpdate(ip: string): Promise<"button" | "install" | "restart"> {
  const button = await post(ip, "/button/Install%20Latest%20Firmware/press")
  if (button.ok) return "button"

  const update = await readUpdateEntity(ip).catch(() => null)
  if (update && /available/i.test(update.state)) {
    for (const path of ["/update/Firmware%20Update/install", "/update/firmware_update/install"]) {
      if ((await post(ip, path)).ok) return "install"
    }
  }

  await restartDisplay(ip)
  return "restart"
}

export async function restartDisplay(ip: string) {
  for (const path of ["/button/Restart/press", "/button/restart/press"]) {
    if ((await post(ip, path)).ok) return
  }
  throw new Error("The display has no restart button")
}

// ---------------------------------------------------------------------------
// Finding displays

/** Set by the configurator's container from compose (see docker/30-display-network.sh) */
export interface NetworkSettings {
  /** The computer's address on the home network, e.g. 192.168.1.10 */
  hostIp: string
  /** Display addresses given in .env */
  displays: string[]
}

export async function loadNetworkSettings(): Promise<NetworkSettings> {
  try {
    const resp = await fetch("/display-network.json", { cache: "no-store" })
    if (resp.ok) {
      const data = await resp.json()
      return {
        hostIp: normalizeIp(String(data.hostIp ?? "")) ?? "",
        displays: String(data.displays ?? "")
          .split(/[\s,;]+/)
          .map(normalizeIp)
          .filter((ip): ip is string => ip !== null)
      }
    }
  } catch {
    // Not served by the dev server; fall through
  }
  return { hostIp: "", displays: [] }
}

/** "192.168.1" for a network address, or null */
export function subnetOf(ip: string | null | undefined): string | null {
  const normalized = ip ? normalizeIp(ip) : null
  if (!normalized || !isHomeNetworkIp(normalized)) return null
  return normalized.split(".").slice(0, 3).join(".")
}

/** The network to scan: the computer's, else a known display's, else the API's address */
export function guessSubnet(settings: NetworkSettings, known: string[], apiHost: string) {
  let apiIp: string | null = null
  try {
    apiIp = new URL(apiHost).hostname
  } catch {
    // not a URL
  }
  return (
    subnetOf(settings.hostIp) ??
    known.map(subnetOf).find((s) => s !== null) ??
    subnetOf(apiIp) ??
    subnetOf(location.hostname) ??
    ""
  )
}

/**
 * Does something answer on port 80 at this address? The browser asks it
 * directly (it can't read the answer, only that there was one), which is
 * much faster than going through the proxy for every address.
 */
async function answersHttp(ip: string, timeoutMs: number) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    await fetch(`http://${ip}/`, {
      mode: "no-cors",
      signal: controller.signal,
      cache: "no-store",
      // @ts-ignore Chrome's local network access
      targetAddressSpace: "local"
    })
    return true
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

/**
 * Looks for displays at subnet.1 to subnet.254. Calls onFound for each, and
 * onProgress with how many addresses were tried. Addresses in `skip` are
 * not tried.
 */
export async function scanSubnet(
  subnet: string,
  onFound: (display: DisplayInfo) => void,
  onProgress: (done: number, total: number) => void,
  options: { signal?: AbortSignal; skip?: Set<string> } = {}
) {
  const ips: string[] = []
  for (let i = 1; i <= 254; i++) {
    const ip = `${subnet}.${i}`
    if (!options.skip?.has(ip)) ips.push(ip)
  }

  let done = 0
  let next = 0
  const worker = async () => {
    while (next < ips.length && !options.signal?.aborted) {
      const ip = ips[next++]
      // Through the proxy only where something answered, or where the
      // browser can't tell (e.g. it blocks the direct request)
      if (await answersHttp(ip, 2500)) {
        const display = await readDisplay(ip).catch(() => null)
        if (display && display.kind !== "offline" && !options.signal?.aborted) onFound(display)
      }
      onProgress(++done, ips.length)
    }
  }
  await Promise.all(Array.from({ length: 32 }, worker))
}

// ---------------------------------------------------------------------------
// Remembered displays

export interface SavedDisplay {
  ip: string
  name: string
}

export function loadSavedDisplays(): SavedDisplay[] {
  try {
    const saved = JSON.parse(localStorage.getItem(SAVED_KEY) ?? "[]")
    return Array.isArray(saved) ? saved.filter((d) => normalizeIp(d?.ip ?? "")) : []
  } catch {
    return []
  }
}

export function saveDisplays(displays: SavedDisplay[]) {
  localStorage.setItem(SAVED_KEY, JSON.stringify(displays))
}

// ---------------------------------------------------------------------------
// Showing what a display shows

export function simulatorOptions(status: DisplayStatus): SimulatorOptions {
  const o = status.options
  return {
    limit: o.limit,
    headerText: o.header_text,
    scrollNames: o.scroll_names,
    unitDisplay: o.unit_display,
    displayDepartureTimes: o.display_departure_times,
    timeStrings: {
      now: o.time_strings.now,
      minLong: o.time_strings.min_long,
      minShort: o.time_strings.min_short,
      hoursShort: o.time_strings.hours_short
    },
    realtimeColor: hexColor(o.realtime_color),
    temperatureLogo: o.temperature_logo,
    showWeather: o.show_weather
  }
}

export function simulatorRows(status: DisplayStatus): SimulatorRow[] {
  return status.rows.map((row): SimulatorRow => {
    if (row.kind === "bike") {
      return {
        kind: "bike",
        name: row.name,
        station: row.station
          ? {
              stationId: row.station_id,
              name: row.name,
              docksAvailable: row.station.docks,
              mechanicalBikesAvailable: row.station.mechanical,
              electricBikesAvailable: row.station.electric,
              isRenting: row.station.renting,
              isReturning: row.station.returning
            }
          : null
      }
    }
    return {
      kind: "transit",
      routeName: row.route_name,
      routeColor: hexColor(row.route_color),
      customName: row.custom_name,
      trip: row.trip
        ? {
            routeName: row.trip.route_name,
            routeColor: hexColor(row.trip.route_color),
            headsign: row.trip.headsign,
            arrivalTime: row.trip.arrival_time,
            departureTime: row.trip.departure_time,
            isRealtime: row.trip.realtime
          }
        : null,
      alerts: row.alerts?.map((a) => ({ level: a.level, text: a.text, upcoming: a.upcoming }))
    }
  })
}

export function simulatorWeather(status: DisplayStatus): SimulatorWeather | null {
  if (!status.weather) return null
  return {
    temperature: status.weather.temperature,
    kind: status.weather.kind,
    isDay: status.weather.is_day
  }
}

/** One configured row, read from the display's rows text */
export type ConfiguredRow =
  | { kind: "transit"; routeId: string; stopId: string; offsetSeconds: number; name?: string }
  | { kind: "bike"; stationId: string; name?: string }

export interface ConfiguredSlot {
  /** null for the default rows */
  from: string | null
  to: string | null
  rows: ConfiguredRow[]
}

function slotTime(hhmm: string) {
  return `${hhmm.slice(0, 2)}:${hhmm.slice(2, 4)}`
}

/** The rows text ("t;route,stop[,offset]", "b;station", "s;HHMM-HHMM") as slots */
export function parseRowsText(text: string, names: Record<string, string>): ConfiguredSlot[] {
  const slots: ConfiguredSlot[] = [{ from: null, to: null, rows: [] }]
  for (const raw of text.split("\n")) {
    const line = raw.trim()
    const [type, value] = line.split(";")
    if (!value) continue
    if (type === "s") {
      const [from, to] = value.split("-")
      slots.push({ from: slotTime(from ?? ""), to: slotTime(to ?? ""), rows: [] })
    } else if (type === "b") {
      const stationId = value.trim()
      slots[slots.length - 1].rows.push({ kind: "bike", stationId, name: names[stationId] })
    } else if (type === "t") {
      const [routeId, stopId, offset] = value.split(",").map((s) => s.trim())
      if (!routeId || !stopId) continue
      slots[slots.length - 1].rows.push({
        kind: "transit",
        routeId,
        stopId,
        offsetSeconds: Number(offset) || 0,
        name: names[`${routeId},${stopId}`]
      })
    }
  }
  if (slots.length > 1 && slots[0].rows.length === 0) slots.shift()
  return slots
}

export function formatUptime(seconds: number) {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days} d ${hours} h`
  if (hours > 0) return `${hours} h ${minutes} min`
  return `${minutes} min`
}
