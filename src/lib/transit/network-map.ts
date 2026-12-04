import type { Alert, AlertLevel, NetworkMap, Stop } from "$lib/api"
import type { Feature, FeatureCollection, LineString, Point } from "geojson"
import { groupStations } from "./line-map"
import { classifyLine, lineCategory, lineColors, linePictogram, type LineCategoryId } from "./lines"

/** Lines from this rank (Chrono) up get their stations drawn on the network map */
const STATION_MIN_RANK = 3

export interface NetworkLineProperties {
  routeId: string
  name: string
  category: LineCategoryId
  rank: number
  color: string
  /** Map image of the line's badge, for labels along it ("" if none) */
  badge: string
  /** Drawn above the lines of lower rank */
  sortKey: number
  /** Follows the streets; false: straight lines between the stops */
  fitted: boolean
  /** Its worst disruption shown on the map ("severe", "warning"), or "" */
  alert: string
}

export interface NetworkStationProperties {
  key: string
  name: string
  /** JSON arrays: GeoJSON feature properties can't hold arrays */
  stopIds: string
  routeIds: string
  /** Rank of the most prominent line at the station */
  rank: number
  /** Color of that line */
  color: string
  /** Served by more than one line of rank STATION_MIN_RANK or more */
  interchange: boolean
}

const LEVEL_ORDER: AlertLevel[] = ["severe", "warning", "info"]

/** Each line's worst active disruption */
export function worstAlertByRoute(alerts: readonly Alert[]) {
  const worst = new Map<string, AlertLevel>()
  for (const alert of alerts) {
    // Announced for later: the line runs normally for now
    if (alert.upcoming) continue
    for (const routeId of alert.routeIds) {
      const current = worst.get(routeId)
      if (!current || LEVEL_ORDER.indexOf(alert.level) < LEVEL_ORDER.indexOf(current)) {
        worst.set(routeId, alert.level)
      }
    }
  }
  return worst
}

export function badgeImageId(name: string) {
  return `line-badge-${name}`
}

/**
 * GeoJSON for the whole network: one line per line and direction, drawn from
 * the least to the most prominent mode, and the stations of the main lines
 * (stops with the same name next to each other are one station).
 */
export function buildNetworkLayers(
  network: NetworkMap,
  visible: Set<LineCategoryId>,
  alerts: Map<string, AlertLevel> = new Map()
) {
  const stopsById = new Map(network.stops.map((stop) => [stop.stopId, stop]))
  const lines: Feature<LineString, NetworkLineProperties>[] = []

  const stationStops: Stop[] = []
  const linesAtStop = new Map<string, { routeIds: Set<string>; rank: number; color: string }>()

  for (const line of network.lines) {
    const { category } = classifyLine(line.route)
    if (!visible.has(category)) continue

    const { rank } = lineCategory(category)
    const color = lineColors(line.route).background
    const pictogram = linePictogram(line.route)
    // Information (a lift out of order...) stays off the map: only the line's view lists it
    const level = alerts.get(line.route.routeId)
    const alert = level === "severe" || level === "warning" ? level : ""

    for (const path of line.paths) {
      if (path.coordinates.length < 2) continue
      lines.push({
        type: "Feature",
        geometry: { type: "LineString", coordinates: path.coordinates },
        properties: {
          routeId: line.route.routeId,
          name: line.route.name,
          category,
          rank,
          color,
          badge: pictogram ? badgeImageId(pictogram.name) : "",
          sortKey: rank * 2 + (path.fitted ? 1 : 0),
          fitted: path.fitted,
          alert
        }
      })

      if (rank < STATION_MIN_RANK) continue
      for (const stopId of path.stopIds) {
        const stop = stopsById.get(stopId)
        if (!stop) continue
        let info = linesAtStop.get(stopId)
        if (!info) {
          info = { routeIds: new Set(), rank, color }
          linesAtStop.set(stopId, info)
          stationStops.push(stop)
        }
        info.routeIds.add(line.route.routeId)
        if (rank > info.rank) {
          info.rank = rank
          info.color = color
        }
      }
    }
  }

  // Least prominent first: MapLibre draws later features on top
  lines.sort((a, b) => a.properties.sortKey - b.properties.sortKey)

  const { stations } = groupStations(stationStops)
  const points: Feature<Point, NetworkStationProperties>[] = stations.map((station) => {
    const infos = station.stopIds.map((id) => linesAtStop.get(id)!)
    const routeIds = new Set(infos.flatMap((info) => Array.from(info.routeIds)))
    const top = infos.reduce((best, info) => (info.rank > best.rank ? info : best))
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [station.lon, station.lat] },
      properties: {
        key: station.key,
        name: station.name,
        stopIds: JSON.stringify(station.stopIds),
        routeIds: JSON.stringify(Array.from(routeIds)),
        rank: top.rank,
        color: top.color,
        interchange: routeIds.size > 1
      }
    }
  })
  points.sort((a, b) => a.properties.rank - b.properties.rank)

  return {
    lines: { type: "FeatureCollection", features: lines } as FeatureCollection<
      LineString,
      NetworkLineProperties
    >,
    stations: { type: "FeatureCollection", features: points } as FeatureCollection<
      Point,
      NetworkStationProperties
    >,
    stopsById
  }
}

/**
 * Draws a line's badge (from its TCL pictogram, without the mode sign) for
 * use as a map icon. Resolves to null if the pictogram can't be loaded.
 */
export async function rasterizeLineBadge(
  url: string,
  pictogramWidth: number,
  withModeSign: boolean,
  height = 18,
  pixelRatio = 2
): Promise<ImageData | null> {
  // The pictograms only have a viewBox; some browsers can't draw an SVG
  // without a size onto a canvas, so give it one
  let objectUrl: string
  try {
    const response = await fetch(url)
    if (!response.ok) return null
    const svg = (await response.text()).replace(
      /<svg\b/,
      `<svg width="${pictogramWidth}" height="28"`
    )
    objectUrl = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml" }))
  } catch {
    return null
  }

  const image = new Image()
  image.src = objectUrl
  try {
    await image.decode()
    return drawBadge(image, pictogramWidth, withModeSign, height, pixelRatio)
  } catch {
    return null
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

function drawBadge(
  image: HTMLImageElement,
  pictogramWidth: number,
  withModeSign: boolean,
  height: number,
  pixelRatio: number
): ImageData | null {
  const x = withModeSign ? 39.333 : 0
  const scale = (height * pixelRatio) / 28
  const width = Math.ceil((pictogramWidth - x) * scale)
  const canvas = document.createElement("canvas")
  canvas.width = width
  canvas.height = Math.ceil(height * pixelRatio)
  const context = canvas.getContext("2d")
  if (!context) return null
  context.drawImage(image, -x * scale, 0, pictogramWidth * scale, canvas.height)
  return context.getImageData(0, 0, canvas.width, canvas.height)
}
