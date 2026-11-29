import type { Vehicle } from "$lib/api"
import { directionKey, type DiagramEntry } from "./line-map"

/** How often an open line's vehicles are fetched again */
export const VEHICLE_REFRESH_MS = 15_000

export interface VehicleOnDiagram {
  vehicle: Vehicle
  /** At the station; otherwise on its way to it from the one above */
  atStation: boolean
}

function metersBetween(lat1: number, lon1: number, lat2: number, lon2: number) {
  const rad = Math.PI / 180
  const x = (lon2 - lon1) * rad * Math.cos(((lat1 + lat2) / 2) * rad)
  const y = (lat2 - lat1) * rad
  return Math.hypot(x, y) * 6_371_000
}

/** A station this close to the vehicle counts as the one it's at */
const AT_STATION_METERS = 60

/**
 * Where each vehicle of a direction is along its line diagram, by entry
 * index: at the station the feed names when it's on the diagram, otherwise
 * at the nearest one.
 */
export function placeVehiclesOnDiagram(
  vehicles: readonly Vehicle[],
  direction: string,
  entries: readonly DiagramEntry[]
): Map<number, VehicleOnDiagram[]> {
  const placed = new Map<number, VehicleOnDiagram[]>()
  if (entries.length === 0) return placed

  for (const vehicle of vehicles) {
    if (directionKey(vehicle.directionId) !== direction) continue

    let index = vehicle.stopId
      ? entries.findIndex(
          (entry) =>
            entry.stopId === vehicle.stopId || entry.station.stopIds.includes(vehicle.stopId!)
        )
      : -1
    let atStation = vehicle.atStop
    if (index === -1) {
      let best = Infinity
      entries.forEach((entry, i) => {
        const meters = metersBetween(vehicle.lat, vehicle.lon, entry.station.lat, entry.station.lon)
        if (meters < best) {
          best = meters
          index = i
        }
      })
      atStation = best < AT_STATION_METERS
    }
    // Nothing comes before the first station
    if (index === 0) atStation = true

    const list = placed.get(index) ?? []
    list.push({ vehicle, atStation })
    placed.set(index, list)
  }

  return placed
}

/** "just now", "40 s ago", "3 min ago" */
export function seenAgo(updatedAt: number | null, now = Date.now()) {
  if (updatedAt === null) return null
  const seconds = Math.max(0, Math.round(now / 1000 - updatedAt))
  if (seconds < 10) return "just now"
  if (seconds < 60) return `${seconds} s ago`
  return `${Math.round(seconds / 60)} min ago`
}
