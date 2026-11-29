<script lang="ts">
  import {
    CircleLayer,
    Control,
    FillLayer,
    GeoJSON,
    LineLayer,
    Marker,
    Popup
  } from "svelte-maplibre"
  import { MapLibre, type Map as MapLibreMap } from "svelte-maplibre"
  import RowPreview from "./RowPreview.svelte"
  import type { BikeRow, ConfigState, DisplayRow, RouteAtStop } from "$lib/state"
  import debounce from "p-debounce"
  import * as Card from "$lib/components/ui/card"
  import { Button } from "$lib/components/ui/button"
  import { Checkbox } from "$lib/components/ui/checkbox"
  import { Separator } from "../../ui/separator"
  import { Label } from "$lib/components/ui/label"
  import { Input } from "../../ui/input"
  import { mode as appearanceMode } from "mode-watcher"
  import type { BBox, FeatureCollection } from "geojson"
  import * as turf from "@turf/turf"
  import {
    api,
    LineMapsUnavailableError,
    type Alert,
    type NetworkMap,
    type RouteSummary,
    type StationListEntry,
    type Stop,
    type Vehicle
  } from "$lib/api"
  import { base } from "$app/paths"
  import { onMount } from "svelte"
  import { Bike, LoaderCircle, TriangleAlert } from "@lucide/svelte"
  import * as Tooltip from "$lib/components/ui/tooltip"
  import RouteChooser from "./RouteChooser.svelte"
  import AddressSearch from "./AddressSearch.svelte"
  import { fly } from "svelte/transition"
  import { toast } from "svelte-sonner"
  import LineBrowser from "../lines/LineBrowser.svelte"
  import LineDiagram from "../lines/LineDiagram.svelte"
  import LineBadge from "../lines/LineBadge.svelte"
  import TransitLineLayers from "../lines/TransitLineLayers.svelte"
  import MapLegend from "../lines/MapLegend.svelte"
  import NetworkLayers from "../lines/NetworkLayers.svelte"
  import NearMe from "../lines/NearMe.svelte"
  import VehicleMarkers from "../lines/VehicleMarkers.svelte"
  import BikeStationLayers from "../stations/BikeStationLayers.svelte"
  import {
    alertImage,
    alertImageId,
    bikeStationImage,
    ICON_PIXEL_RATIO
  } from "$lib/transit/map-icons"
  import { VEHICLE_REFRESH_MS } from "$lib/transit/vehicles"
  import { NEAR_METERS } from "$lib/transit/near-me"
  import {
    buildLineLayers,
    buildLineModel,
    lineBounds,
    type DiagramEntry,
    type LineModel
  } from "$lib/transit/line-map"
  import { arrowImage } from "$lib/transit/map-images"
  import {
    badgeImageId,
    buildNetworkLayers,
    rasterizeLineBadge,
    worstAlertByRoute
  } from "$lib/transit/network-map"
  import {
    classifyLine,
    LINE_CATEGORIES,
    lineCategory,
    linePictogram,
    type LineCategoryId
  } from "$lib/transit/lines"

  interface Props {
    config: ConfigState
    /** The lines already on the display */
    initial: RouteAtStop[]
    /** The Vélo'v stations already on the display */
    initialStations?: BikeRow[]
    /** How many lines and stations can be selected in total */
    maxSelected: number
    onsave?: (
      routes: RouteAtStop[],
      timeOffsets: Record<string, number>,
      stations: BikeRow[]
    ) => void
    oncancel?: () => void
  }

  let { config, initial, initialStations = [], maxSelected, onsave, oncancel }: Props = $props()

  const emptyCollection: FeatureCollection = { type: "FeatureCollection", features: [] }

  let serviceAreas: FeatureCollection = $state({
    type: "FeatureCollection",
    features: []
  })

  let selected: RouteAtStop[] = $state(initial.map((r) => ({ ...r })))
  let selectedStations: BikeRow[] = $state(initialStations.map((s) => ({ ...s })))
  let selectedStationIds = $derived(new Set(selectedStations.map((s) => s.stationId)))
  let timeOffsets = $state({ ...config.stopTimeOffsets })
  let disabled = $derived(selected.length + selectedStations.length >= maxSelected)
  // Bike-share stations are stops too in the API; they are picked in the
  // Vélo'v station chooser, so hide them here.
  let bikeStationIds = new Set<string>()

  let previewRows: DisplayRow[] = $derived([
    ...selected.map((route): DisplayRow => ({ kind: "transit", ...route, customName: "" })),
    ...selectedStations
  ])
  let stopGroups: Stop[][] = $state([])
  let abortController: AbortController | null = $state(null)
  let lastBbox: BBox | null = $state(null)
  let map: MapLibreMap | undefined = $state()

  let mapStyle = $derived($appearanceMode === "dark" ? "dark-matter-gl" : "positron-gl")

  let needsZoomIn = $state(true)

  // --- Lines drawn on the map
  /** Lines drawn on the map at most at once: more is unreadable */
  const MAX_SHOWN_LINES = 8

  let routes: RouteSummary[] = $state([])
  let routesState: "loading" | "loaded" | "unavailable" | "error" = $state("loading")
  let shownRouteIds: string[] = $state([])
  // Raw: the models are big and only ever replaced, never changed in place
  let models: Record<string, LineModel> = $state.raw({})
  let loadingLines: string[] = $state([])
  let focusedRouteId: string | null = $state(null)
  let diagramDirection: Record<string, string> = $state({})
  let onlyOneDirection: Record<string, boolean> = $state({})
  let hoveredStation: string | null = $state(null)
  let addingStopId: string | null = $state(null)
  let textFont: string[] | null = $state(null)
  /** Variant picked in each line's diagram (null: the main route) */
  let highlightedPattern: Record<string, string | null> = $state({})
  let diagramElement: HTMLElement | undefined = $state()

  // --- The whole network, drawn under the picked lines
  let network = $state.raw<NetworkMap | null>(null)
  let visibleCategories: Set<LineCategoryId> = $state(
    new Set(LINE_CATEGORIES.filter((c) => c.shownByDefault).map((c) => c.id))
  )
  let badgesReady = $state(false)
  const PICKED_LINES_FIRST_LAYER = "transit-lines-highlight-glow"
  let networkBeforeId: string | undefined = $state(undefined)
  /** Badge images by map image ID, kept to add them again when the map style changes */
  const badgeImages = new Map<string, ImageData>()

  // --- Disruptions, vehicles, Vélo'v and the place searched around
  let alerts: Alert[] = $state([])
  let alertLevels = $derived(worstAlertByRoute(alerts))
  let iconsReady = $state(false)
  let bikeStations: StationListEntry[] = $state([])
  let bikeStationsVisible = $state(true)
  /** The focused line's vehicles (null: none fetched, or the feed has none) */
  let vehicles: Vehicle[] | null = $state(null)
  let vehiclesRouteId: string | null = $state(null)
  let vehiclesFetchedAt = $state(0)
  type Place = { lat: number; lon: number; accuracy: number | null }
  let place = $state<Place | null>(null)

  let networkLayers = $derived(
    network ? buildNetworkLayers(network, visibleCategories, alertLevels) : null
  )
  let focusedAlerts = $derived(
    focusedRouteId ? alerts.filter((alert) => alert.routeIds.includes(focusedRouteId!)) : []
  )
  let hasMapAlerts = $derived(
    networkLayers?.lines.features.some((feature) => feature.properties.alert !== "") ?? false
  )
  /** The walking radius in pixels at zoom 10 (MapLibre's 512-pixel tiles) */
  let placeRadiusAtZoom10 = $derived(
    NEAR_METERS / ((78_271.52 * Math.cos(((place?.lat ?? 45.76) * Math.PI) / 180)) / 1024)
  )
  let placeFeatures = $derived({
    type: "FeatureCollection",
    features: place
      ? [
          {
            type: "Feature",
            geometry: { type: "Point", coordinates: [place.lon, place.lat] },
            properties: {}
          }
        ]
      : []
  } as FeatureCollection)
  let availableCategories = $derived(
    new Set<LineCategoryId>(
      (network ? network.lines.map((line) => line.route) : routes).map(
        (route) => classifyLine(route).category
      )
    )
  )

  let shownModels = $derived(shownRouteIds.flatMap((id) => (models[id] ? [models[id]] : [])))
  let focusedModel = $derived(focusedRouteId ? models[focusedRouteId] : undefined)
  let onDisplayRouteIds = $derived(new Set(selected.map((r) => r.routeId)))

  let layers = $derived(
    buildLineLayers(shownModels, {
      directionFilter: Object.fromEntries(
        shownRouteIds.map((id) => [
          id,
          onlyOneDirection[id] ? (diagramDirection[id] ?? models[id]?.directions[0]?.key) : "all"
        ])
      ),
      focusedRouteId: shownModels.length > 1 ? focusedRouteId : null,
      highlightedPatterns: new Set(
        Object.values(highlightedPattern).filter((id): id is string => id !== null)
      ),
      selected: new Set(selected.map((r) => `${r.routeId}|${r.stopId}`))
    })
  )
  let lineStopsById = $derived(new Map(layers.stops.map((stop) => [stop.stopId, stop])))

  let nearbyStops = $derived({
    type: "FeatureCollection",
    features: stopGroups.map((stops) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [stops[0].lon, stops[0].lat] },
      properties: { stopIds: JSON.stringify(stops.map((stop) => stop.stopId)) }
    }))
  } as FeatureCollection)
  let nearbyStopsById = $derived(new Map(stopGroups.flat().map((stop) => [stop.stopId, stop])))

  async function loadRoutes() {
    routesState = "loading"
    try {
      routes = await api.listRoutes()
      routesState = "loaded"
    } catch (error) {
      routesState = error instanceof LineMapsUnavailableError ? "unavailable" : "error"
      console.error("Error loading lines:", error)
    }
  }

  async function loadNetwork() {
    try {
      const loaded = await api.getNetworkMap()
      // The network goes under the picked lines. If their layers aren't on
      // the map yet, they'll be added after the network's anyway.
      networkBeforeId = map?.getLayer(PICKED_LINES_FIRST_LAYER)
        ? PICKED_LINES_FIRST_LAYER
        : undefined
      network = loaded
    } catch (error) {
      // Older API: no network map, the lines picked in the list are still drawn
      if (!(error instanceof LineMapsUnavailableError)) {
        console.error("Error loading the network map:", error)
      }
    }
  }

  /**
   * Hides the base map's points of interest and its own rail and transit
   * lines, which would compete with the transit map. Our layers all stay.
   */
  function keepMapLayer(layer: { id: string }) {
    if (/^(transit-|network-|nearby-stops|service-areas)/.test(layer.id)) return true
    return !/(^|[_-])(poi|railway|transit|aeroway)([_-]|$)/i.test(layer.id)
  }

  /** Frames the metro, funicular, tram and TramBus lines: the heart of the network */
  function zoomToMainLines(target: NetworkMap) {
    const coordinates = target.lines
      .filter(({ route }) => lineCategory(classifyLine(route).category).rank >= 4)
      .flatMap((line) => line.paths.flatMap((path) => path.coordinates))
    if (coordinates.length === 0 || !map) return
    const [west, south, east, north] = turf.bbox(turf.multiPoint(coordinates))
    map.fitBounds([west, south, east, north], { padding: 24, animate: false, maxZoom: 14 })
  }

  function addBadgeImages() {
    if (!map) return
    for (const [id, data] of badgeImages) {
      if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: 2 })
    }
  }

  /** Warning signs and the Vélo'v icon, drawn once; added again when the style changes */
  const iconImages = new Map<string, ImageData>()
  function addIconImages() {
    if (!map) return
    if (iconImages.size === 0) {
      for (const level of ["severe", "warning", "info"] as const) {
        const data = alertImage(level)
        if (data) iconImages.set(alertImageId(level), data)
      }
      const bike = bikeStationImage()
      if (bike) iconImages.set("bike-station", bike)
    }
    for (const [id, data] of iconImages) {
      if (!map.hasImage(id)) map.addImage(id, data, { pixelRatio: ICON_PIXEL_RATIO })
    }
    iconsReady = iconImages.size > 0
  }

  async function loadAlerts() {
    try {
      alerts = await api.listAlerts()
    } catch (error) {
      console.error("Error loading disruptions:", error)
    }
  }

  async function loadVehicles(routeId: string, signal: AbortSignal) {
    try {
      const list = await api.getVehicles(routeId, signal)
      if (signal.aborted) return
      // An empty list from a feed without vehicle positions says nothing
      vehicles = list
      vehiclesRouteId = routeId
      vehiclesFetchedAt = Date.now()
    } catch (error) {
      if (!isAbortError(error)) console.error("Error loading vehicles:", error)
    }
  }

  function addStation(station: StationListEntry) {
    if (disabled || selectedStationIds.has(station.stationId)) return
    selectedStations.push({
      kind: "bike",
      stationId: station.stationId,
      name: station.name,
      customName: ""
    })
  }

  function removeStation(station: { stationId: string }) {
    selectedStations = selectedStations.filter((s) => s.stationId !== station.stationId)
  }

  function flyTo(lat: number, lon: number) {
    map?.flyTo({ center: [lon, lat], zoom: Math.max(map.getZoom(), 16), duration: 600 })
  }

  function showPlace(next: Place | null) {
    place = next
    if (!next || !map) return
    // The walking radius in view
    const box = turf.bbox(turf.circle([next.lon, next.lat], NEAR_METERS * 1.1, { units: "meters" }))
    map.fitBounds(box as [number, number, number, number], { padding: 24, duration: 600 })
  }

  /** The line badges drawn along the lines, from TCL's pictograms */
  async function loadBadgeImages(lines: NetworkMap["lines"]) {
    const pictograms = new Map(
      lines.flatMap(({ route }) => {
        const pictogram = linePictogram(route)
        const { rank } = lineCategory(classifyLine(route).category)
        return pictogram && rank >= 2 ? [[pictogram.name, pictogram] as const] : []
      })
    )

    const queue = Array.from(pictograms.values())
    const worker = async () => {
      for (let pictogram = queue.shift(); pictogram; pictogram = queue.shift()) {
        const data = await rasterizeLineBadge(
          `${base}/lines/tcl/${encodeURIComponent(pictogram.name)}.svg`,
          pictogram.width,
          pictogram.modeSign
        )
        if (data) badgeImages.set(badgeImageId(pictogram.name), data)
      }
    }
    await Promise.all(Array.from({ length: 8 }, worker))
    addBadgeImages()
    badgesReady = true
  }

  function toggleCategory(id: LineCategoryId) {
    const next = new Set(visibleCategories)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    visibleCategories = next
  }

  function onNetworkLineClick(routeId: string) {
    const route = routes.find((r) => r.routeId === routeId)
    if (route) toggleLine(route)
  }

  function hideAllLines() {
    shownRouteIds = []
    focusedRouteId = null
  }

  async function showLine(routeId: string, { zoom = true } = {}) {
    if (!shownRouteIds.includes(routeId)) {
      if (shownRouteIds.length >= MAX_SHOWN_LINES) {
        toast.info(`At most ${MAX_SHOWN_LINES} lines fit on the map at once. Hide one first.`)
        return
      }
      shownRouteIds.push(routeId)
    }
    focusedRouteId = routeId

    if (!models[routeId]) {
      loadingLines.push(routeId)
      try {
        models = { ...models, [routeId]: buildLineModel(await api.getRouteMap(routeId)) }
      } catch (error) {
        console.error("Error loading the line map:", error)
        toast.error("Couldn't load this line's map. Try again in a moment.")
        hideLine(routeId)
        return
      } finally {
        loadingLines = loadingLines.filter((id) => id !== routeId)
      }
    }

    if (zoom) zoomToLine(routeId)
  }

  function hideLine(routeId: string) {
    shownRouteIds = shownRouteIds.filter((id) => id !== routeId)
    if (focusedRouteId === routeId) {
      focusedRouteId = shownRouteIds[shownRouteIds.length - 1] ?? null
    }
  }

  function revealDiagram() {
    // Wait for the diagram to render, then bring it into view
    setTimeout(() => diagramElement?.scrollIntoView({ behavior: "smooth", block: "start" }), 50)
  }

  function toggleLine(route: RouteSummary) {
    if (shownRouteIds.includes(route.routeId)) {
      if (focusedRouteId === route.routeId) {
        hideLine(route.routeId)
      } else {
        focusedRouteId = route.routeId
        zoomToLine(route.routeId)
        revealDiagram()
      }
    } else {
      showLine(route.routeId).then(revealDiagram)
    }
  }

  function zoomToLine(routeId: string) {
    const model = models[routeId]
    const bounds = model ? lineBounds(model) : null
    if (bounds && map) {
      map.fitBounds(bounds, { padding: 48, maxZoom: 16, duration: 600 })
    }
  }

  function zoomToStation(entry: DiagramEntry) {
    map?.flyTo({
      center: [entry.station.lon, entry.station.lat],
      zoom: Math.max(map.getZoom(), 16),
      duration: 600
    })
  }

  function selectedStopIdsFor(routeId: string) {
    return new Set(selected.filter((r) => r.routeId === routeId).map((r) => r.stopId))
  }

  async function addFromDiagram(model: LineModel, entry: DiagramEntry) {
    if (disabled) return
    const stop = model.stopsById.get(entry.stopId)
    if (!stop) return

    addingStopId = entry.stopId
    try {
      // The headsigns at this very stop, like when picking it on the map
      const routesAtStop = await api.getRoutesForStop(entry.stopId)
      const route = routesAtStop.find((r) => r.routeId === model.route.routeId)
      if (!route) {
        toast.error(`Line ${model.route.name} has no departures listed at ${stop.name}.`)
        return
      }
      if (!selected.some((r) => r.routeId === route.routeId && r.stopId === stop.stopId)) {
        selected.push({
          stopId: stop.stopId,
          stopCode: stop.stopCode,
          stopName: stop.name,
          routeId: route.routeId,
          routeName: route.name,
          headsigns: route.headsigns,
          color: route.color
        })
      }
    } catch (error) {
      console.error("Error adding the stop:", error)
      toast.error("Couldn't add this stop. Try again in a moment.")
    } finally {
      addingStopId = null
    }
  }

  function removeFromDiagram(model: LineModel, entry: DiagramEntry) {
    const index = selected.findIndex(
      (r) => r.routeId === model.route.routeId && r.stopId === entry.stopId
    )
    if (index !== -1) selected.splice(index, 1)
  }

  function onRouteSelected(route: RouteAtStop) {
    selected.push(route)
  }

  function onRouteDeselected(route: RouteAtStop) {
    const index = selected.findIndex(
      (r) => r.routeId === route.routeId && r.stopId === route.stopId
    )
    if (index !== -1) selected.splice(index, 1)
  }

  /** The map's station point that holds this diagram entry's stop */
  function stationKeyOnMap(entry: DiagramEntry) {
    const feature = layers.stations.features.find((f) =>
      (JSON.parse(f.properties.stopIds) as string[]).includes(entry.stopId)
    )
    return feature?.properties.key ?? null
  }

  function stopsFromProperties(properties: any, lookup: Map<string, Stop>): Stop[] {
    if (!properties?.stopIds) return []
    const ids: string[] = JSON.parse(properties.stopIds)
    return ids.flatMap((id) => lookup.get(id) ?? [])
  }

  /** Stop names use the base map's own font, which its tile server is sure to have */
  function detectTextFont(target: MapLibreMap) {
    const fonts = target
      .getStyle()
      ?.layers?.flatMap((layer) =>
        layer.type === "symbol" &&
        Array.isArray(layer.layout?.["text-font"]) &&
        layer.layout["text-font"].every((font: unknown) => typeof font === "string")
          ? [layer.layout["text-font"] as string[]]
          : []
      )
    textFont = fonts?.[0] ?? null
  }

  const selectionGroupedByStop = $derived(Map.groupBy(selected, (r) => r.stopId).values())

  async function loadBikeStationIds() {
    try {
      const stations = await api.listStations()
      bikeStations = stations
      bikeStationIds = new Set(stations.map((station) => station.stationId))
    } catch {
      // No bike-share feed; nothing to hide
    }
  }

  async function getServiceAreas() {
    serviceAreas = await api.getServiceAreas()

    // The network map frames its main lines instead
    if (network) return

    const bbox = turf.bbox(serviceAreas)
    map?.fitBounds(bbox as [number, number, number, number], {
      animate: false,
      padding: 20,
      maxZoom: 15
    })
  }

  function groupVeryCloseStops(stops: Stop[]) {
    const grouped: Stop[][] = []

    for (const stop of stops) {
      const existingGroup = grouped.find((group) => {
        const dist = turf.distance(
          turf.point([stop.lon, stop.lat]),
          turf.point([group[0].lon, group[0].lat]),
          { units: "meters" }
        )
        return dist < 15
      })

      if (existingGroup) {
        existingGroup.push(stop)
      } else {
        grouped.push([stop])
      }
    }

    return grouped
  }

  async function getStops(bounds: number[][]) {
    abortController?.abort()

    const controller = new AbortController()
    abortController = controller

    try {
      const response = await api.getStopsWithin(bounds, controller.signal)
      return groupVeryCloseStops(response.filter((stop) => !bikeStationIds.has(stop.stopId)))
    } finally {
      if (abortController === controller) {
        abortController = null
      }
    }
  }

  function isAbortError(error: any) {
    return error instanceof Error && error.name === "AbortError"
  }

  async function _onMapMoved({ target }: { target: MapLibreMap }) {
    if (target.getZoom() < 15) {
      abortController?.abort()
      needsZoomIn = true
      stopGroups = []
      return
    }

    if (
      lastBbox &&
      turf.booleanContains(
        turf.bboxPolygon(lastBbox),
        turf.bboxPolygon(boundsToBbox(target.getBounds()))
      )
    ) {
      return
    }

    needsZoomIn = false

    const bounds = target.getBounds()

    try {
      stopGroups = await getStops(bounds.toArray())
      lastBbox = boundsToBbox(bounds)
    } catch (error) {
      if (!isAbortError(error)) {
        console.error("Error loading stops:", error)
      }
    }
  }

  function boundsToBbox(bounds: maplibregl.LngLatBounds): [number, number, number, number] {
    return [bounds.getWest(), bounds.getSouth(), bounds.getEast(), bounds.getNorth()]
  }

  function colorIsDark(color: string) {
    const r = parseInt(color.slice(0, 2), 16)
    const g = parseInt(color.slice(2, 4), 16)
    const b = parseInt(color.slice(4, 6), 16)
    return Math.max(r, g, b) < 80
  }

  function isErrorWebGlRelated(error: any) {
    return (
      error instanceof Error && (error.message.includes("WebGL") || error.message.includes("webgl"))
    )
  }

  function formatErrorWithStack(error: any) {
    if (error instanceof Error) {
      return ["```", `${error.name}: ${error.message}\n`, error.stack ?? "", "```"].join("\n")
    }

    return ["```", String(error), "```"].join("\n")
  }

  async function copyErrorDetails(error: any) {
    await navigator.clipboard.writeText(formatErrorWithStack(error))
  }

  const onMapMoved = debounce(_onMapMoved, 1000)

  let framedNetwork = false
  $effect(() => {
    if (map && network && !framedNetwork) {
      framedNetwork = true
      if (shownRouteIds.length === 0) zoomToMainLines(network)
    }
  })

  $effect(() => {
    if (map && network && !badgesReady) {
      loadBadgeImages(network.lines)
    }
  })

  // The focused line's vehicles, now and every few seconds while it stays open
  $effect(() => {
    const routeId = focusedRouteId
    if (!routeId) {
      vehicles = null
      vehiclesRouteId = null
      return
    }
    if (vehiclesRouteId !== routeId) vehicles = null

    const controller = new AbortController()
    loadVehicles(routeId, controller.signal)
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") loadVehicles(routeId, controller.signal)
    }, VEHICLE_REFRESH_MS)
    return () => {
      controller.abort()
      clearInterval(timer)
    }
  })

  onMount(() => {
    loadAlerts()
    const alertsTimer = setInterval(loadAlerts, 120_000)
    loadBikeStationIds()
    getServiceAreas()
    loadNetwork()
    loadRoutes().then(() => {
      if (routesState !== "loaded") return
      // Draw the lines already on the display
      const initialLines = Array.from(new Set(initial.map((r) => r.routeId))).slice(
        0,
        MAX_SHOWN_LINES
      )
      initialLines.forEach((id) => showLine(id, { zoom: false }))
    })
    return () => clearInterval(alertsTimer)
  })
</script>

<div class="flex h-full w-full flex-col-reverse md:flex-row">
  <div class="flex w-full flex-col overflow-y-auto p-4 md:w-3/5">
    <div class="mb-4">
      <h2
        class="mb-2 mt-0 scroll-m-20 text-3xl font-semibold tracking-tight transition-colors first:mt-0"
      >
        Transit lines
      </h2>

      <p class="leading-6 [&:not(:first-child)]:mt-2">
        Pick a line below to draw it on the map with all its stops, then add the stops you want from
        its line diagram. You can also click any stop on the map (zoom in, or search an address).
        Each line at a stop becomes one row; you can reorder the rows and give them a short name
        after saving.
      </p>

      <p class="leading-6 [&:not(:first-child)]:mt-2">
        You can also optionally set a travel time for each stop; this will adjust the countdown time
        to account for the time it takes for you to get to the stop. For example, if it takes you 5
        minutes to walk to a stop, set the travel time to 5 minutes.
      </p>
    </div>

    <section class="mb-6 flex flex-col gap-3" aria-label="Lines">
      {#if routesState === "loading"}
        <div class="flex items-center gap-2 text-sm text-muted-foreground">
          <LoaderCircle class="animate-spin" size={16} /> Loading the lines…
        </div>
      {:else if routesState === "unavailable"}
        <div
          class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
        >
          Your API server doesn't have line maps yet. Update it to the latest version to browse
          lines and see them on the map. Until then, click stops on the map to pick lines.
        </div>
      {:else if routesState === "error"}
        <div class="text-sm text-red-500">
          Couldn't load the lines.
          <Button variant="secondary" size="xs" class="ml-2" onclick={loadRoutes}>Try again</Button>
        </div>
      {:else}
        {#if shownRouteIds.length > 0}
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="mr-1 text-sm font-medium">On the map:</span>
            {#each shownRouteIds as routeId (routeId)}
              {@const route = routes.find((r) => r.routeId === routeId) ?? models[routeId]?.route}
              {#if route}
                <button
                  type="button"
                  class="rounded-md p-0.5 {routeId === focusedRouteId
                    ? 'ring-2 ring-foreground'
                    : 'opacity-70 hover:opacity-100'}"
                  title="Show the diagram of line {route.name}"
                  onclick={() => {
                    focusedRouteId = routeId
                    zoomToLine(routeId)
                  }}
                >
                  <LineBadge {route} size="sm" />
                </button>
              {/if}
            {/each}
            {#if loadingLines.length > 0}
              <LoaderCircle class="animate-spin text-muted-foreground" size={16} />
            {/if}
            {#if network}
              <Button variant="ghost" size="xs" class="ml-auto" onclick={hideAllLines}>
                Back to the whole network
              </Button>
            {/if}
          </div>
        {/if}

        {#if focusedModel}
          {@const model = focusedModel}
          <div bind:this={diagramElement} class="scroll-mt-4"></div>
          <LineDiagram
            {model}
            direction={diagramDirection[model.route.routeId] ?? model.directions[0]?.key}
            onlyThisDirection={onlyOneDirection[model.route.routeId] ?? false}
            selectedStopIds={selectedStopIdsFor(model.route.routeId)}
            adding={addingStopId}
            {disabled}
            alerts={focusedAlerts}
            vehicles={vehiclesRouteId === model.route.routeId ? vehicles : null}
            {vehiclesFetchedAt}
            ondirection={(key) => (diagramDirection[model.route.routeId] = key)}
            onpattern={(patternId) => (highlightedPattern[model.route.routeId] = patternId)}
            ononlythisdirection={(value) => (onlyOneDirection[model.route.routeId] = value)}
            onadd={(entry) => addFromDiagram(model, entry)}
            onremove={(entry) => removeFromDiagram(model, entry)}
            onhover={(entry) => (hoveredStation = entry ? stationKeyOnMap(entry) : null)}
            onzoomstation={zoomToStation}
            onzoomline={() => zoomToLine(model.route.routeId)}
            onclose={() => hideLine(model.route.routeId)}
          />
        {/if}

        {#if network}
          <NearMe
            {network}
            categories={visibleCategories}
            {bikeStations}
            {selectedStationIds}
            {disabled}
            mapCenter={() => {
              const center = map?.getCenter()
              return center ? { lat: center.lat, lon: center.lng } : null
            }}
            onplace={showPlace}
            onopenline={(route) => {
              const known = routes.find((r) => r.routeId === route.routeId) ?? route
              if (shownRouteIds.includes(known.routeId) && focusedRouteId === known.routeId) {
                zoomToLine(known.routeId)
                revealDiagram()
              } else {
                toggleLine(known)
              }
            }}
            onflyto={flyTo}
            onaddstation={addStation}
            onremovestation={removeStation}
          />
        {/if}

        <LineBrowser
          {routes}
          shown={shownRouteIds}
          onDisplay={onDisplayRouteIds}
          alerts={alertLevels}
          ontoggle={toggleLine}
        />
      {/if}
    </section>

    {#if selected.length + selectedStations.length > 0}
      <h3 class="mb-2 scroll-m-20 text-2xl font-semibold tracking-tight">On your display</h3>
    {/if}

    {#each selectionGroupedByStop as stopRoutes}
      <Card.Root class="mb-3">
        <Card.Header class="px-4 pb-2 pt-3">
          <Card.Title class="text-lg">
            {stopRoutes[0].stopName}
            {#if stopRoutes[0].stopCode}
              ({stopRoutes[0].stopCode})
            {/if}
          </Card.Title>
        </Card.Header>
        <Card.Content class="p-4 pt-0">
          <div class="flex flex-col gap-2">
            {#if timeOffsets[stopRoutes[0].stopId]}
              <Label>Travel time in minutes</Label>
              <Input
                type="number"
                value={timeOffsets[stopRoutes[0].stopId]}
                class="h-8 px-2 py-1"
                oninput={(e) =>
                  (timeOffsets[stopRoutes[0].stopId] = parseInt(e.currentTarget.value))}
              />
            {:else}
              <Button
                variant="secondary"
                size="xs"
                onclick={() => (timeOffsets[stopRoutes[0].stopId] = 1)}>Set travel time</Button
              >
            {/if}
          </div>

          <Separator class="my-4" />

          {#each stopRoutes as route (route.routeId + route.stopId)}
            {@const hasDarkColor = route.color ? colorIsDark(route.color) : false}
            {@const summary = routes.find((r) => r.routeId === route.routeId)}
            <div class="selected-route [&:not(:last-child)]:mb-2">
              <label class="flex cursor-pointer items-start gap-2">
                <Checkbox
                  checked
                  onCheckedChange={() =>
                    selected.splice(
                      selected.findIndex(
                        (r) => r.routeId === route.routeId && r.stopId === route.stopId
                      ),
                      1
                    )}
                />
                <div class="-mt-[3px]">
                  {#if hasDarkColor}
                    <Tooltip.Provider>
                      <Tooltip.Root delayDuration={0}>
                        <Tooltip.Trigger>
                          <TriangleAlert
                            class="relative bottom-[2px] inline text-orange-500 dark:text-yellow-500"
                            size={18}
                          />
                        </Tooltip.Trigger>
                        <Tooltip.Content>
                          <p class="max-w-64">
                            This route uses a color that might not show up very well on your Transit
                            Tracker. You can change the color of this route in the <strong
                              >Customize</strong
                            > tab after saving.
                          </p>
                        </Tooltip.Content>
                      </Tooltip.Root>
                    </Tooltip.Provider>
                  {/if}
                  {#if summary}
                    <LineBadge route={summary} size="sm" class="mr-1" />
                  {:else}
                    <strong>
                      Line {route.routeName}
                    </strong>
                  {/if}
                  {#each route.headsigns as headsign}
                    <div class="headsign"><strong>→</strong> {headsign}</div>
                  {/each}
                </div>
              </label>
            </div>
          {/each}
        </Card.Content>
      </Card.Root>
    {/each}

    {#if selectedStations.length > 0}
      <Card.Root class="mb-3">
        <Card.Header class="px-4 pb-2 pt-3">
          <Card.Title class="flex items-center gap-2 text-lg">
            <Bike size={18} /> Vélo'v stations
          </Card.Title>
        </Card.Header>
        <Card.Content class="flex flex-col gap-2 p-4 pt-0">
          {#each selectedStations as station (station.stationId)}
            <label class="flex cursor-pointer items-center gap-2 text-sm">
              <Checkbox checked onCheckedChange={() => removeStation(station)} />
              {station.name}
            </label>
          {/each}
        </Card.Content>
      </Card.Root>
    {/if}

    <div class="mt-4 flex flex-grow flex-col justify-end gap-3">
      {#if selected.length + selectedStations.length > 0}
        <div transition:fly={{ duration: 300, y: 10 }}>
          <h3 class="mb-2 scroll-m-20 text-2xl font-semibold tracking-tight">Preview</h3>
          <RowPreview rows={previewRows} {timeOffsets} />
        </div>
      {/if}

      {#if disabled}
        <div class="text-sm text-muted-foreground">
          You've reached the maximum of {maxSelected} rows that fit in the display's settings.
        </div>
      {/if}

      <div class="flex gap-2">
        <Button size="lg" variant="secondary" class="flex-grow" onclick={() => oncancel?.()}
          >Cancel</Button
        >
        <Button
          size="lg"
          class="flex-grow"
          onclick={() => onsave?.(selected, timeOffsets, selectedStations)}>Save</Button
        >
      </div>
    </div>
  </div>

  <svelte:boundary>
    {#snippet failed(error: any)}
      <div class="flex h-full w-full flex-col items-center justify-center gap-4 p-8 sm:p-12">
        <div class="w-full max-w-2xl rounded-lg border bg-background/95 p-6 shadow-sm">
          <p class="text-center text-xl font-semibold tracking-tight">Failed to load route map</p>

          {#if isErrorWebGlRelated(error)}
            <div
              class="mt-3 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
            >
              <p>
                It looks like your browser either doesn't support WebGL or has it disabled. Please
                try:
              </p>
              <ul class="mt-2 list-inside list-disc">
                <li>Updating your browser and GPU drivers to the latest version</li>
                <li>Enabling WebGL and hardware acceleration in your browser settings</li>
              </ul>
            </div>
          {/if}

          <div class="mt-4 rounded-md border bg-muted/40 p-3 text-left">
            <p class="mb-2 text-xs font-semibold tracking-wide text-muted-foreground">
              Error details
            </p>
            <p
              class="max-h-48 overflow-auto whitespace-pre-wrap break-words rounded bg-background/70 p-2 font-mono text-xs sm:text-sm"
            >
              {error}
            </p>
            <div class="mt-2 flex justify-start">
              <Button size="sm" variant="outline" onclick={() => copyErrorDetails(error)}>
                Copy error
              </Button>
            </div>
          </div>
        </div>
      </div>
    {/snippet}

    <MapLibre
      bind:map
      style={`https://basemaps.cartocdn.com/gl/${mapStyle}-style/style.json`}
      standardControls
      class="h-full w-full"
      onmoveend={onMapMoved}
      onstyledata={(e) => {
        detectTextFont(e.target)
        addBadgeImages()
        addIconImages()
      }}
      filterLayers={keepMapLayer}
      images={[{ id: "transit-arrow", data: arrowImage(), options: { pixelRatio: 2 } }]}
      bounds={[4.75, 45.67, 5.0, 45.91]}
    >
      <Control position="top-right">
        <AddressSearch
          onPlaceSelected={(location) => {
            map?.flyTo({ center: [location.lng, location.lat], zoom: 16, animate: false })
          }}
        />
      </Control>

      <GeoJSON id="service-areas" data={network ? emptyCollection : serviceAreas} maxzoom={15}>
        <FillLayer
          id="service-areas-fill"
          paint={{
            "fill-color": "#51c551",
            "fill-opacity": ["interpolate", ["linear"], ["zoom"], 0, 0.5, 10, 0.5, 13, 0]
          }}
        />

        <LineLayer
          id="service-areas-line"
          paint={{
            "line-color": "#51c551",
            "line-opacity": ["interpolate", ["linear"], ["zoom"], 0, 1, 10, 0.8, 13, 0],
            "line-width": 2
          }}
        />
      </GeoJSON>

      {#if networkLayers}
        <NetworkLayers
          lines={networkLayers.lines}
          stations={networkLayers.stations}
          stopsById={networkLayers.stopsById}
          {textFont}
          {badgesReady}
          alertsReady={iconsReady}
          dimmed={shownModels.length > 0}
          dark={$appearanceMode === "dark"}
          {selected}
          {disabled}
          beforeId={networkBeforeId}
          onlineclick={onNetworkLineClick}
          {onRouteSelected}
          {onRouteDeselected}
        />
      {/if}

      <!-- Every stop in view (when zoomed in), under the lines -->
      <GeoJSON id="nearby-stops" data={nearbyStops}>
        <CircleLayer
          id="nearby-stops-circle"
          hoverCursor="pointer"
          paint={{
            "circle-radius": ["interpolate", ["linear"], ["zoom"], 15, 4, 18, 7],
            "circle-color": $appearanceMode === "dark" ? "#9ca3af" : "#6b7280",
            "circle-stroke-color": $appearanceMode === "dark" ? "#222222" : "#ffffff",
            "circle-stroke-width": 1.5
          }}
        >
          <Popup openOn="click" closeOnMove popupClass="p-0">
            {#snippet children({ data })}
              <div class="route-chooser">
                {#each stopsFromProperties(data?.properties, nearbyStopsById) as stop (stop.stopId)}
                  <div class="stop">
                    <RouteChooser
                      shown
                      {stop}
                      {selected}
                      {disabled}
                      {onRouteSelected}
                      {onRouteDeselected}
                    />
                  </div>
                {/each}
              </div>
            {/snippet}
          </Popup>
        </CircleLayer>
      </GeoJSON>

      {#if bikeStationsVisible && bikeStations.length > 0}
        <BikeStationLayers
          stations={bikeStations}
          selected={selectedStationIds}
          {disabled}
          iconReady={iconsReady}
          {textFont}
          dark={$appearanceMode === "dark"}
          onadd={addStation}
          onremove={removeStation}
        />
      {/if}

      <TransitLineLayers
        lines={layers.lines}
        stations={layers.stations}
        stopsById={lineStopsById}
        {textFont}
        highlighted={hoveredStation}
        dark={$appearanceMode === "dark"}
        {selected}
        {disabled}
        {onRouteSelected}
        {onRouteDeselected}
      />

      <!-- The place searched around, and the walking radius -->
      <GeoJSON id="transit-place" data={placeFeatures}>
        <CircleLayer
          id="transit-place-radius"
          interactive={false}
          paint={{
            "circle-radius": [
              "interpolate",
              ["exponential", 2],
              ["zoom"],
              10,
              placeRadiusAtZoom10,
              20,
              placeRadiusAtZoom10 * 1024
            ],
            "circle-color": "#0284c7",
            "circle-opacity": 0.07,
            "circle-stroke-color": "#0284c7",
            "circle-stroke-opacity": 0.35,
            "circle-stroke-width": 1.5
          }}
        />
      </GeoJSON>

      {#if place}
        <!-- Above every layer -->
        <Marker lngLat={[place.lon, place.lat]} zIndex={4}>
          <span class="place-dot" title="Searched from here"></span>
        </Marker>
      {/if}

      {#if focusedModel && vehicles && vehiclesRouteId === focusedModel.route.routeId}
        <VehicleMarkers
          model={focusedModel}
          {vehicles}
          direction={onlyOneDirection[focusedModel.route.routeId]
            ? (diagramDirection[focusedModel.route.routeId] ??
              focusedModel.directions[0]?.key ??
              null)
            : null}
          now={vehiclesFetchedAt}
        />
      {/if}

      {#if network || shownModels.length > 0}
        <Control position="top-right">
          <div class="hidden sm:block">
            <MapLegend
              dark={$appearanceMode === "dark"}
              visible={visibleCategories}
              available={availableCategories}
              ontoggle={toggleCategory}
              lineOpen={shownModels.length > 0}
              bikeStations={bikeStations.length > 0
                ? {
                    visible: bikeStationsVisible,
                    ontoggle: () => (bikeStationsVisible = !bikeStationsVisible)
                  }
                : null}
              hasAlerts={hasMapAlerts}
              vehiclesShown={!!vehicles &&
                vehicles.length > 0 &&
                vehiclesRouteId === focusedRouteId}
            />
          </div>
        </Control>
      {/if}

      {#if network && shownRouteIds.length === 0}
        <div
          class="pointer-events-none absolute bottom-9 left-0 right-0 z-[999] flex justify-center px-3 sm:bottom-3"
        >
          <p class="rounded-full bg-black/60 px-3 py-1 text-center text-xs text-white sm:text-sm">
            Click a line to see its stops, or a station to pick its lines
          </p>
        </div>
      {:else if needsZoomIn && shownRouteIds.length === 0}
        <div
          class="pointer-events-none absolute z-[999] flex h-full w-full items-center justify-center text-center"
        >
          <p class="rounded-lg bg-black/60 p-4 text-2xl text-white md:text-4xl">
            Pick a line, or zoom in to see stops
          </p>
        </div>
      {:else if needsZoomIn}
        <div
          class="pointer-events-none absolute bottom-3 left-0 right-0 z-[999] flex justify-center"
        >
          <p class="rounded-full bg-black/60 px-3 py-1 text-sm text-white">
            Zoom in to see the other stops
          </p>
        </div>
      {/if}

      {#if !needsZoomIn && abortController}
        <div
          class="pointer-events-none absolute bottom-3 left-0 right-0 z-[999] flex justify-center"
        >
          <p class="rounded-full bg-black/60 p-2 text-white">
            <LoaderCircle class="animate-spin" size={18} />
          </p>
        </div>
      {/if}

      {#if !needsZoomIn && !abortController && stopGroups.length === 0 && shownRouteIds.length === 0 && !network}
        <div
          class="pointer-events-none absolute z-[999] flex h-full w-full items-center justify-center text-center"
        >
          <p class="flex flex-col rounded-lg bg-black/60 p-3 text-2xl text-white">
            No stops found
            <span class="mt-1 text-sm">
              If you expected stops here, check that the TCL timetables have finished importing.
            </span>
          </p>
        </div>
      {/if}
    </MapLibre>
  </svelte:boundary>
</div>

<style>
  .place-dot {
    display: block;
    width: 16px;
    height: 16px;
    border-radius: 9999px;
    background: #0284c7;
    border: 3px solid white;
    box-shadow:
      0 0 0 6px rgb(2 132 199 / 0.25),
      0 1px 4px rgb(0 0 0 / 0.4);
  }

  .route-chooser {
    max-height: 50vh;
    overflow-y: auto;

    & > .stop:not(:last-child) {
      border-bottom: 1px solid hsl(var(--muted));
    }
  }

  :global(.maplibregl-popup-content) {
    @apply bg-background p-0 text-foreground;
  }

  :global(.maplibregl-popup-anchor-bottom .maplibregl-popup-tip) {
    @apply border-t-background;
  }

  :global(.maplibregl-popup-anchor-left .maplibregl-popup-tip) {
    @apply border-r-background;
  }

  :global(.maplibregl-popup-anchor-right .maplibregl-popup-tip) {
    @apply border-l-background;
  }

  :global(.maplibregl-popup-anchor-top .maplibregl-popup-tip) {
    @apply border-b-background;
  }
</style>
