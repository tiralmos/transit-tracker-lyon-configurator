import type { Readable } from "svelte/store"
import type { FeatureCollection } from "geojson"
import { config, type ConfigState } from "./state"

export interface Feed {
  code: string
  name: string
  description: string
  bounds: [number, number, number, number]
}

export interface Stop {
  stopId: string
  stopCode: string | null
  name: string
  lat: number
  lon: number
}

export interface StationListEntry {
  stationId: string
  name: string
  lat: number
  lon: number
}

export interface StationStatus {
  stationId: string
  name: string
  capacity: number | null
  docksAvailable: number
  mechanicalBikesAvailable: number
  electricBikesAvailable: number
  isInstalled: boolean
  isRenting: boolean
  isReturning: boolean
  lastReported: number | null
}

export interface Trip {
  tripId: string
  routeId: string
  routeName: string
  routeColor: string | null
  stopId: string
  stopName: string
  headsign: string
  arrivalTime: number
  departureTime: number
  isRealtime: boolean
}

export interface Schedule {
  trips: Trip[]
}

export interface Route {
  routeId: string
  name: string
  color: string | null
  /** Missing on API versions without line maps */
  textColor?: string | null
  type?: number | null
  headsigns: string[]
}

/** A line of the network, from the line catalog */
export interface RouteSummary {
  routeId: string
  name: string
  longName: string | null
  color: string | null
  textColor: string | null
  /** GTFS route_type, null if unknown */
  type: number | null
  sortOrder: number | null
}

/** One distinct stop sequence of a line, in one direction */
export interface RoutePattern {
  patternId: string
  directionId: number | null
  headsign: string
  tripCount: number
  stopIds: string[]
  /** [lon, lat] path from the feed's shapes, or null (straight lines between stops) */
  shape: [number, number][] | null
}

export interface RouteMap {
  route: RouteSummary
  patterns: RoutePattern[]
  stops: Stop[]
}

/** A line on the network map: its main route in each direction */
export interface NetworkLine {
  route: RouteSummary
  paths: {
    directionId: number | null
    stopIds: string[]
    /** [lon, lat] pairs */
    coordinates: [number, number][]
    /** Follows the streets (false: straight lines between the stops) */
    fitted: boolean
  }[]
}

export interface NetworkMap {
  lines: NetworkLine[]
  stops: Stop[]
}

/** The API answers 404 here when it predates line maps */
export class LineMapsUnavailableError extends Error {
  constructor() {
    super("This API server has no line maps. Update it to the latest version.")
    this.name = "LineMapsUnavailableError"
  }
}

export type AlertLevel = "severe" | "warning" | "info"

export interface Alert {
  alertId: string
  routeIds: string[]
  level: AlertLevel
  header: string
  description: string
  /** The short line the display shows */
  text: string
  /** Announced, but not in effect yet (missing from older APIs) */
  upcoming?: boolean
  /** When an upcoming disruption starts, in Unix time */
  startsAt?: number | null
  activeUntil: number | null
}

/** A vehicle of a line, where the real-time feed last saw it */
export interface Vehicle {
  vehicleId: string
  tripId: string | null
  directionId: number | null
  headsign: string | null
  lat: number
  lon: number
  /** Degrees clockwise from north */
  bearing: number | null
  /** The stop it is at, or heading to */
  stopId: string | null
  atStop: boolean
  /** Unix time */
  updatedAt: number | null
}

export type WeatherKind = "clear" | "partly" | "cloudy" | "fog" | "rain" | "snow" | "storm"

export interface Weather {
  temperature: number
  kind: WeatherKind
  weatherCode: number
  isDay: boolean
  observedAt: number
}

class TransitTrackerApi {
  private baseUrl!: string

  constructor(state: Readable<ConfigState>) {
    state.subscribe((config) => {
      this.baseUrl = new URL(config.apiBaseUrl).origin
    })
  }

  async getFeeds(): Promise<Feed[]> {
    const response = await fetch(`${this.baseUrl}/feeds`)
    if (!response.ok) {
      throw new Error(`Error fetching feeds: ${response.statusText}`)
    }
    return response.json()
  }

  async getServiceAreas(): Promise<FeatureCollection> {
    const response = await fetch(`${this.baseUrl}/feeds/service-areas`)
    if (!response.ok) {
      throw new Error(`Error fetching service areas: ${response.statusText}`)
    }
    return response.json()
  }

  async listStations(): Promise<StationListEntry[]> {
    const response = await fetch(`${this.baseUrl}/stations`)
    if (!response.ok) {
      throw new Error(`Error fetching stations: ${response.statusText}`)
    }
    return response.json()
  }

  async getStations(stationIds: string[], signal?: AbortSignal): Promise<StationStatus[]> {
    const response = await fetch(
      `${this.baseUrl}/stations/${encodeURIComponent(stationIds.join(";"))}`,
      { signal }
    )
    if (!response.ok) {
      throw new Error(`Error fetching stations: ${response.statusText}`)
    }
    const { stations } = await response.json()
    return stations
  }

  async getSchedule(pairs: string, limit: number = 10, signal?: AbortSignal): Promise<Schedule> {
    const response = await fetch(
      `${this.baseUrl}/schedule/${encodeURIComponent(pairs)}?limit=${limit}`,
      { signal }
    )
    if (!response.ok) {
      throw new Error(`Error fetching schedule: ${response.statusText}`)
    }
    return response.json()
  }

  async getAlerts(routeIds: string[], signal?: AbortSignal): Promise<Alert[]> {
    const response = await fetch(
      `${this.baseUrl}/alerts/${encodeURIComponent(routeIds.join(";"))}`,
      { signal }
    )
    if (!response.ok) {
      throw new Error(`Error fetching alerts: ${response.statusText}`)
    }
    const { alerts } = await response.json()
    return alerts
  }

  /** Every active disruption, on every line. Empty with an API that can't list them. */
  async listAlerts(signal?: AbortSignal): Promise<Alert[]> {
    const response = await fetch(`${this.baseUrl}/alerts`, { signal })
    if (response.status === 404) return []
    if (!response.ok) {
      throw new Error(`Error fetching alerts: ${response.statusText}`)
    }
    const { alerts } = await response.json()
    return alerts
  }

  /** Where a line's vehicles are now. Empty with an API that has no vehicle positions. */
  async getVehicles(routeId: string, signal?: AbortSignal): Promise<Vehicle[]> {
    const response = await fetch(`${this.baseUrl}/routes/${encodeURIComponent(routeId)}/vehicles`, {
      signal
    })
    if (response.status === 404) return []
    if (!response.ok) {
      throw new Error(`Error fetching the line's vehicles: ${response.statusText}`)
    }
    const { vehicles } = await response.json()
    return vehicles
  }

  async getWeather(lat: number, lon: number, signal?: AbortSignal): Promise<Weather> {
    const response = await fetch(`${this.baseUrl}/weather?lat=${lat}&lon=${lon}`, { signal })
    if (!response.ok) {
      throw new Error(`Error fetching weather: ${response.statusText}`)
    }
    return response.json()
  }

  async getRoutesForStop(stopId: string): Promise<Route[]> {
    const response = await fetch(`${this.baseUrl}/stops/${encodeURIComponent(stopId)}/routes`)
    if (!response.ok) {
      throw new Error(`Error fetching routes for stop: ${response.statusText}`)
    }
    return response.json()
  }

  async listRoutes(signal?: AbortSignal): Promise<RouteSummary[]> {
    const response = await fetch(`${this.baseUrl}/routes`, { signal })
    if (response.status === 404) {
      throw new LineMapsUnavailableError()
    }
    if (!response.ok) {
      throw new Error(`Error fetching lines: ${response.statusText}`)
    }
    return response.json()
  }

  async getRouteMap(routeId: string, signal?: AbortSignal): Promise<RouteMap> {
    const response = await fetch(`${this.baseUrl}/routes/${encodeURIComponent(routeId)}/map`, {
      signal
    })
    if (!response.ok) {
      throw new Error(`Error fetching the map of the line: ${response.statusText}`)
    }
    return response.json()
  }

  /** Every line's main route, for drawing the whole network */
  async getNetworkMap(signal?: AbortSignal): Promise<NetworkMap> {
    const response = await fetch(`${this.baseUrl}/routes/network`, { signal })
    if (response.status === 404) {
      throw new LineMapsUnavailableError()
    }
    if (!response.ok) {
      throw new Error(`Error fetching the network map: ${response.statusText}`)
    }
    return response.json()
  }

  async getStopsWithin(bounds: number[][], signal?: AbortSignal): Promise<Stop[]> {
    const response = await fetch(
      `${this.baseUrl}/stops/within/${bounds[0][0]},${bounds[0][1]},${bounds[1][0]},${bounds[1][1]}`,
      { signal }
    )
    if (!response.ok) {
      throw new Error(`Error fetching stops: ${response.statusText}`)
    }
    return response.json()
  }
}

export const api = new TransitTrackerApi(config)
