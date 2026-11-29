import type { RouteMap, RoutePattern, RouteSummary, Stop } from "$lib/api"
import type { Feature, FeatureCollection, LineString, Point } from "geojson"
import * as turf from "@turf/turf"
import { lineColors } from "./lines"

/**
 * A place riders see as one stop. Feeds often have one stop per platform or
 * per side of the road, with the same name: those are grouped, so a stop
 * served both ways isn't mistaken for two one-way stops.
 */
export interface Station {
  key: string
  name: string
  lat: number
  lon: number
  stopIds: string[]
}

/** Stops with the same name closer than this are one station */
const STATION_RADIUS_METERS = 400

/** Patterns followed by fewer trips than this share of their direction are left out */
const MIN_PATTERN_SHARE = 0.01

export function normalizeStopName(name: string) {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
}

export function groupStations(stops: readonly Stop[]) {
  const stations: Station[] = []
  const stationOfStop = new Map<string, Station>()
  const byName = new Map<string, Station[]>()

  for (const stop of stops) {
    const name = normalizeStopName(stop.name)
    const candidates = byName.get(name) ?? []
    let station = candidates.find(
      (candidate) =>
        turf.distance([candidate.lon, candidate.lat], [stop.lon, stop.lat], {
          units: "meters"
        }) < STATION_RADIUS_METERS
    )

    if (station) {
      const count = station.stopIds.length
      station.lat = (station.lat * count + stop.lat) / (count + 1)
      station.lon = (station.lon * count + stop.lon) / (count + 1)
      station.stopIds.push(stop.stopId)
    } else {
      station = {
        key: stop.stopId,
        name: stop.name,
        lat: stop.lat,
        lon: stop.lon,
        stopIds: [stop.stopId]
      }
      stations.push(station)
      candidates.push(station)
      byName.set(name, candidates)
    }

    stationOfStop.set(stop.stopId, station)
  }

  return { stations, stationOfStop }
}

export interface PatternInfo extends RoutePattern {
  /** Share of its direction's trips that follow it */
  share: number
}

export interface DirectionInfo {
  /** "0", "1", or "x" when the feed has no direction */
  key: string
  directionId: number | null
  /** Where the direction's main pattern goes */
  headsign: string
  tripCount: number
  /** Most frequent first; the first one is the main pattern */
  patterns: PatternInfo[]
}

export interface LineModel {
  route: RouteSummary
  colors: { background: string; text: string }
  directions: DirectionInfo[]
  stopsById: Map<string, Stop>
  stations: Station[]
  stationOfStop: Map<string, Station>
  /** Which directions serve each station (by station key), in any pattern */
  directionsAtStation: Map<string, Set<string>>
  /** Which directions' main pattern serves each station */
  mainDirectionsAtStation: Map<string, Set<string>>
}

export function directionKey(directionId: number | null) {
  return directionId === null ? "x" : String(directionId)
}

export function buildLineModel(routeMap: RouteMap): LineModel {
  const stopsById = new Map(routeMap.stops.map((stop) => [stop.stopId, stop]))
  const { stations, stationOfStop } = groupStations(routeMap.stops)

  const byDirection = new Map<string, RoutePattern[]>()
  for (const pattern of routeMap.patterns) {
    // Patterns whose stops all lack coordinates can't be drawn
    if (!pattern.stopIds.some((id) => stopsById.has(id))) continue
    const key = directionKey(pattern.directionId)
    byDirection.set(key, [...(byDirection.get(key) ?? []), pattern])
  }

  const directions: DirectionInfo[] = Array.from(byDirection.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, patterns]) => {
      const tripCount = patterns.reduce((sum, p) => sum + p.tripCount, 0)
      const infos = patterns
        .map((pattern) => ({
          ...pattern,
          share: tripCount > 0 ? pattern.tripCount / tripCount : 0
        }))
        .sort((a, b) => b.tripCount - a.tripCount)
        .filter((pattern, index) => index === 0 || pattern.share >= MIN_PATTERN_SHARE)

      const main = infos[0]
      const lastStop = stopsById.get(main.stopIds[main.stopIds.length - 1])
      return {
        key,
        directionId: main.directionId,
        headsign: main.headsign || lastStop?.name || "",
        tripCount,
        patterns: infos
      }
    })

  const directionsAtStation = new Map<string, Set<string>>()
  const mainDirectionsAtStation = new Map<string, Set<string>>()
  for (const direction of directions) {
    direction.patterns.forEach((pattern, index) => {
      for (const stopId of pattern.stopIds) {
        const station = stationOfStop.get(stopId)
        if (!station) continue
        const all = directionsAtStation.get(station.key) ?? new Set()
        all.add(direction.key)
        directionsAtStation.set(station.key, all)
        if (index === 0) {
          const main = mainDirectionsAtStation.get(station.key) ?? new Set()
          main.add(direction.key)
          mainDirectionsAtStation.set(station.key, main)
        }
      }
    })
  }

  return {
    route: routeMap.route,
    colors: lineColors(routeMap.route),
    directions,
    stopsById,
    stations,
    stationOfStop,
    directionsAtStation,
    mainDirectionsAtStation
  }
}

/** The pattern's path: the feed's shape, or straight lines between its stops. */
export function patternCoordinates(model: LineModel, pattern: RoutePattern): [number, number][] {
  if (pattern.shape && pattern.shape.length >= 2) {
    return pattern.shape
  }

  return pattern.stopIds.flatMap((stopId) => {
    const stop = model.stopsById.get(stopId)
    return stop ? [[stop.lon, stop.lat] as [number, number]] : []
  })
}

export interface DiagramEntry {
  station: Station
  /** The stop (platform) this pattern uses at the station */
  stopId: string
  /** Not served at all in the other direction(s) */
  onlyThisDirection: boolean
  isFirst: boolean
  isLast: boolean
}

/** The stations of a pattern in order, for the line diagram. */
export function diagramEntries(model: LineModel, pattern: RoutePattern): DiagramEntry[] {
  const entries: DiagramEntry[] = []

  for (const stopId of pattern.stopIds) {
    const station = model.stationOfStop.get(stopId)
    if (!station) continue
    if (entries.length > 0 && entries[entries.length - 1].station.key === station.key) continue

    entries.push({
      station,
      stopId,
      onlyThisDirection:
        model.directions.length > 1 &&
        (model.directionsAtStation.get(station.key)?.size ?? 0) === 1,
      isFirst: false,
      isLast: false
    })
  }

  if (entries.length > 0) {
    entries[0].isFirst = true
    entries[entries.length - 1].isLast = true
  }

  return entries
}

/** How a variant differs from its direction's main pattern, in a few words. */
export function describeVariant(model: LineModel, direction: DirectionInfo, pattern: PatternInfo) {
  const main = direction.patterns[0]
  if (pattern === main) return "Main route"

  const stationsOf = (p: RoutePattern) => diagramEntries(model, p).map((entry) => entry.station)
  const mainStations = stationsOf(main)
  const stations = stationsOf(pattern)
  if (stations.length === 0) return "Variant"

  const mainKeys = new Set(mainStations.map((station) => station.key))
  const extra = stations.filter((station) => !mainKeys.has(station.key))
  const first = stations[0]
  const last = stations[stations.length - 1]

  if (extra.length > 0) {
    const names = extra.slice(0, 2).map((station) => station.name)
    const more = extra.length > 2 ? ` and ${extra.length - 2} more` : ""
    return `Via ${names.join(", ")}${more}`
  }

  const startsLikeMain = first.key === mainStations[0]?.key
  const endsLikeMain = last.key === mainStations[mainStations.length - 1]?.key

  if (startsLikeMain && !endsLikeMain) return `Short run, ends at ${last.name}`
  if (!startsLikeMain && endsLikeMain) return `Starts at ${first.name}`
  if (!startsLikeMain && !endsLikeMain) return `${first.name} → ${last.name} only`
  return `Skips ${mainStations.length - stations.length} stop(s)`
}

export type DirectionFilter = "all" | string

export interface LineLayerOptions {
  /** Which direction to draw, per route ID ("all" if unset) */
  directionFilter: Record<string, DirectionFilter>
  /** The line whose diagram is open: drawn on top, the others faded */
  focusedRouteId: string | null
  /** routeId|stopId pairs on the display */
  selected: Set<string>
  /** Patterns (by routeId|patternId) picked in a diagram: drawn highlighted */
  highlightedPatterns?: Set<string>
}

export interface StationProperties {
  key: string
  name: string
  /** JSON array: GeoJSON feature properties can't hold arrays */
  stopIds: string
  routeIds: string
  color: string
  interchange: boolean
  terminus: boolean
  /** Served in one direction only, for the lines it belongs to */
  oneWay: boolean
  selected: boolean
  focused: boolean
}

/**
 * GeoJSON for the shown lines: one line per pattern, and one point per
 * station. Stations of different lines with the same name next to each other
 * become one interchange point.
 */
export function buildLineLayers(models: LineModel[], options: LineLayerOptions) {
  const lines: Feature<LineString>[] = []

  const ordered = [...models].sort(
    (a, b) =>
      Number(a.route.routeId === options.focusedRouteId) -
      Number(b.route.routeId === options.focusedRouteId)
  )

  const shownStops: Stop[] = []
  const stopInfo = new Map<
    string,
    { routeIds: Set<string>; color: string; terminus: boolean; oneWay: boolean; focused: boolean }
  >()

  ordered.forEach((model, lineIndex) => {
    const filter = options.directionFilter[model.route.routeId] ?? "all"
    const focused =
      options.focusedRouteId === null || options.focusedRouteId === model.route.routeId
    const directions = model.directions.filter((d) => filter === "all" || d.key === filter)
    // Two directions: each drawn on its right-hand side, so both stay visible
    const offset = directions.length > 1 ? 3 : 0

    for (const direction of directions) {
      direction.patterns.forEach((pattern, index) => {
        const coordinates = patternCoordinates(model, pattern)
        if (coordinates.length < 2) return

        lines.push({
          type: "Feature",
          geometry: { type: "LineString", coordinates },
          properties: {
            routeId: model.route.routeId,
            color: model.colors.background,
            direction: direction.key,
            main: index === 0,
            share: pattern.share,
            focused,
            offset,
            highlight:
              options.highlightedPatterns?.has(`${model.route.routeId}|${pattern.patternId}`) ??
              false,
            sortKey: lineIndex * 2 + (index === 0 ? 1 : 0)
          }
        })

        pattern.stopIds.forEach((stopId, stopIndex) => {
          const stop = model.stopsById.get(stopId)
          const station = model.stationOfStop.get(stopId)
          if (!stop || !station) return

          let info = stopInfo.get(stopId)
          if (!info) {
            info = {
              routeIds: new Set(),
              color: model.colors.background,
              terminus: false,
              oneWay: true,
              focused: false
            }
            stopInfo.set(stopId, info)
            shownStops.push(stop)
          }
          info.routeIds.add(model.route.routeId)
          info.focused ||= focused
          if (index === 0 && (stopIndex === 0 || stopIndex === pattern.stopIds.length - 1)) {
            info.terminus = true
          }
          if (
            filter !== "all" ||
            model.directions.length < 2 ||
            (model.directionsAtStation.get(station.key)?.size ?? 0) > 1
          ) {
            info.oneWay = false
          }
        })
      })
    }
  })

  const { stations } = groupStations(shownStops)

  const points: Feature<Point, StationProperties>[] = stations.map((station) => {
    const infos = station.stopIds.map((id) => stopInfo.get(id)!)
    const routeIds = new Set(infos.flatMap((info) => Array.from(info.routeIds)))
    return {
      type: "Feature",
      geometry: { type: "Point", coordinates: [station.lon, station.lat] },
      properties: {
        key: station.key,
        name: station.name,
        stopIds: JSON.stringify(station.stopIds),
        routeIds: JSON.stringify(Array.from(routeIds)),
        color: infos[0].color,
        interchange: routeIds.size > 1,
        terminus: infos.some((info) => info.terminus),
        oneWay: infos.every((info) => info.oneWay),
        selected: station.stopIds.some((stopId) =>
          Array.from(routeIds).some((routeId) => options.selected.has(`${routeId}|${stopId}`))
        ),
        focused: infos.some((info) => info.focused)
      }
    }
  })

  return {
    lines: { type: "FeatureCollection", features: lines } as FeatureCollection<LineString>,
    stations: {
      type: "FeatureCollection",
      features: points
    } as FeatureCollection<Point, StationProperties>,
    stops: shownStops
  }
}

/** Bounding box of a line's drawn patterns, for zooming to it. */
export function lineBounds(model: LineModel): [number, number, number, number] | null {
  const coordinates = model.directions.flatMap((d) =>
    d.patterns.flatMap((p) => patternCoordinates(model, p))
  )
  if (coordinates.length === 0) return null
  return turf.bbox(turf.multiPoint(coordinates)) as [number, number, number, number]
}
