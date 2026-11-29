import type { NetworkMap, RouteSummary, StationListEntry } from "$lib/api"
import { groupStations, type Station } from "./line-map"
import { classifyLine, compareLines, lineCategory, type LineCategoryId } from "./lines"

/** Stations further than this aren't "near" */
export const NEAR_METERS = 600
/** Vélo'v stations are worth walking to for less */
export const NEAR_BIKE_METERS = 400
/** About 4.8 km/h, and streets are rarely straight (×1.25) */
const WALK_METERS_PER_MINUTE = 80
const DETOUR = 1.25

export function metersBetween(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = Math.PI / 180
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad)
  const y = (lat2 - lat1) * rad
  return Math.hypot(x, y) * 6_371_000
}

export function walkingMinutes(meters: number) {
  return Math.max(1, Math.round((meters * DETOUR) / WALK_METERS_PER_MINUTE))
}

export interface NearbyStation {
  station: Station
  meters: number
  /** Most prominent first (metro, tram...), then in line order */
  lines: RouteSummary[]
}

export interface NearbyBikeStation {
  station: StationListEntry
  meters: number
}

/**
 * The stations within walking distance, nearest first, with the lines that
 * stop there (from the network map: each line's main routes).
 */
export function nearbyStations(
  network: NetworkMap,
  lat: number,
  lon: number,
  {
    maxMeters = NEAR_METERS,
    limit = 6,
    categories = null
  }: {
    maxMeters?: number
    limit?: number
    /** Only lines of these groups (null: all), like the ones shown on the map */
    categories?: Set<LineCategoryId> | null
  } = {}
): NearbyStation[] {
  const close = network.stops.filter(
    (stop) => metersBetween(lat, lon, stop.lat, stop.lon) <= maxMeters
  )
  if (close.length === 0) return []

  const linesAtStop = new Map<string, Map<string, RouteSummary>>()
  const closeIds = new Set(close.map((stop) => stop.stopId))
  for (const line of network.lines) {
    if (categories && !categories.has(classifyLine(line.route).category)) continue
    for (const path of line.paths) {
      for (const stopId of path.stopIds) {
        if (!closeIds.has(stopId)) continue
        const lines = linesAtStop.get(stopId) ?? new Map()
        lines.set(line.route.routeId, line.route)
        linesAtStop.set(stopId, lines)
      }
    }
  }

  const rank = (route: RouteSummary) => lineCategory(classifyLine(route).category).rank
  const { stations } = groupStations(close)
  return stations
    .map((station) => {
      const lines = new Map<string, RouteSummary>()
      for (const stopId of station.stopIds) {
        for (const [id, route] of linesAtStop.get(stopId) ?? []) lines.set(id, route)
      }
      return {
        station,
        // To the nearest of its stops, not to its middle
        meters: Math.min(
          ...station.stopIds.map((id) => {
            const stop = close.find((s) => s.stopId === id)!
            return metersBetween(lat, lon, stop.lat, stop.lon)
          })
        ),
        lines: Array.from(lines.values()).sort((a, b) => rank(b) - rank(a) || compareLines(a, b))
      }
    })
    .filter((entry) => entry.lines.length > 0)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, limit)
}

export function nearbyBikeStations(
  stations: readonly StationListEntry[],
  lat: number,
  lon: number,
  { maxMeters = NEAR_BIKE_METERS, limit = 3 } = {}
): NearbyBikeStation[] {
  return stations
    .map((station) => ({ station, meters: metersBetween(lat, lon, station.lat, station.lon) }))
    .filter((entry) => entry.meters <= maxMeters)
    .sort((a, b) => a.meters - b.meters)
    .slice(0, limit)
}
