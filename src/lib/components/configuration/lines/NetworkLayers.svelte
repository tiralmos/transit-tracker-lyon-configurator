<script lang="ts">
  import { CircleLayer, GeoJSON, LineLayer, Popup, SymbolLayer } from "svelte-maplibre"
  import type { FeatureCollection, LineString, Point } from "geojson"
  import type { Stop } from "$lib/api"
  import type { RouteAtStop } from "$lib/state"
  import type { NetworkLineProperties, NetworkStationProperties } from "$lib/transit/network-map"
  import RouteChooser from "../rows/RouteChooser.svelte"

  interface Props {
    lines: FeatureCollection<LineString, NetworkLineProperties>
    stations: FeatureCollection<Point, NetworkStationProperties>
    stopsById: Map<string, Stop>
    /** Font for station names, from the base map's style (null: no labels) */
    textFont: string[] | null
    /** Line badges were added to the map as images */
    badgesReady: boolean
    /** Warning signs were added to the map as images */
    alertsReady: boolean
    /** Faded, under the lines picked in the list */
    dimmed: boolean
    dark: boolean
    selected: RouteAtStop[]
    disabled: boolean
    /** Layer to draw the network under (the picked lines' layers) */
    beforeId?: string
    onlineclick: (routeId: string) => void
    onRouteSelected: (route: RouteAtStop) => void
    onRouteDeselected: (route: RouteAtStop) => void
  }

  let {
    lines,
    stations,
    stopsById,
    textFont,
    badgesReady,
    alertsReady,
    dimmed,
    dark,
    selected,
    disabled,
    beforeId,
    onlineclick,
    onRouteSelected,
    onRouteDeselected
  }: Props = $props()

  let background = $derived(dark ? "#1f1f1f" : "#ffffff")
  let foreground = $derived(dark ? "#f2f2f2" : "#1d1d1b")

  /** Width by rank (6 metro … 1 night buses), at zooms 10, 13 and 16 */
  function widthByRank(widths: [number, number, number, number, number, number]) {
    return [
      "match",
      ["get", "rank"],
      6,
      widths[0],
      5,
      widths[1],
      4,
      widths[2],
      3,
      widths[3],
      2,
      widths[4],
      widths[5]
    ] as any
  }

  const lineWidth = [
    "interpolate",
    ["linear"],
    ["zoom"],
    10,
    widthByRank([4, 3, 2.6, 1.6, 0.9, 0.7]),
    13,
    widthByRank([7, 5.5, 4.5, 3, 1.8, 1.4]),
    16,
    widthByRank([11, 9, 8, 5.5, 3.5, 2.5])
  ] as any

  const casingWidth = [
    "interpolate",
    ["linear"],
    ["zoom"],
    10,
    widthByRank([6.5, 5.5, 4.6, 0, 0, 0]),
    13,
    widthByRank([10.5, 8.5, 7.5, 0, 0, 0]),
    16,
    widthByRank([15, 13, 12, 0, 0, 0])
  ] as any

  // Lines without a trace (drawn stop to stop) are lighter: they don't
  // follow the streets
  const traced = (opacity: number) => ["*", ["case", ["get", "fitted"], 1, 0.45], opacity] as any
  let lineOpacity = $derived(
    dimmed
      ? (["*", ["case", ["get", "fitted"], 1, 0.45], 0.22] as any)
      : ([
          "interpolate",
          ["linear"],
          ["zoom"],
          10,
          ["match", ["get", "rank"], [1, 2], traced(0.55), traced(1)],
          13,
          ["match", ["get", "rank"], [1, 2], traced(0.85), traced(1)]
        ] as any)
  )

  function stopsOf(properties: NetworkStationProperties | undefined): Stop[] {
    if (!properties) return []
    const ids: string[] = JSON.parse(properties.stopIds)
    return ids.flatMap((id) => stopsById.get(id) ?? [])
  }

  // The popup grows once the station's lines load: place it again then, so
  // it opens below the station when there's no room above
  type PlacedPopup = {
    isOpen(): boolean
    getElement(): HTMLElement
    getLngLat(): { lng: number; lat: number }
    setLngLat(lngLat: { lng: number; lat: number }): unknown
  }
  let resizeObserver: ResizeObserver | null = null
  function keepInView(popup: PlacedPopup) {
    stopKeepingInView()
    resizeObserver = new ResizeObserver(() => {
      if (popup.isOpen()) popup.setLngLat(popup.getLngLat())
    })
    resizeObserver.observe(popup.getElement())
  }
  function stopKeepingInView() {
    resizeObserver?.disconnect()
    resizeObserver = null
  }

  function clickedLine(features: { properties?: Record<string, any> | null }[]) {
    // The most prominent line where several overlap
    const best = features
      .map((feature) => feature.properties as NetworkLineProperties | undefined)
      .filter((properties): properties is NetworkLineProperties => !!properties?.routeId)
      .sort((a, b) => b.sortKey - a.sortKey)[0]
    if (best) onlineclick(best.routeId)
  }
</script>

<GeoJSON id="network-lines" data={lines}>
  <LineLayer
    {beforeId}
    id="network-lines-casing"
    filter={[">=", ["get", "rank"], 4]}
    interactive={false}
    layout={{ "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "sortKey"] }}
    paint={{
      "line-color": background,
      "line-width": casingWidth,
      "line-opacity": dimmed ? 0.3 : 0.95
    }}
  />
  <LineLayer
    {beforeId}
    id="network-lines-main"
    hoverCursor="pointer"
    layout={{ "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "sortKey"] }}
    paint={{
      "line-color": ["get", "color"],
      "line-width": lineWidth,
      "line-opacity": lineOpacity
    }}
    onclick={(e) => clickedLine(e.features)}
  />

  {#if badgesReady && !dimmed}
    <!-- The line's badge along it, like on TCL's maps -->
    <SymbolLayer
      {beforeId}
      id="network-lines-badges"
      filter={[">=", ["get", "rank"], 3]}
      minzoom={11.5}
      interactive={false}
      layout={{
        "symbol-placement": "line",
        "symbol-spacing": 320,
        "icon-image": ["get", "badge"],
        "icon-rotation-alignment": "viewport",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 11.5, 0.8, 15, 1],
        "icon-padding": 4,
        "symbol-sort-key": ["-", 10, ["get", "rank"]]
      }}
    />
    <SymbolLayer
      {beforeId}
      id="network-lines-badges-bus"
      filter={["<", ["get", "rank"], 3]}
      minzoom={14}
      interactive={false}
      layout={{
        "symbol-placement": "line",
        "symbol-spacing": 380,
        "icon-image": ["get", "badge"],
        "icon-rotation-alignment": "viewport",
        "icon-size": 0.85,
        "icon-padding": 4,
        "symbol-sort-key": ["-", 10, ["get", "rank"]]
      }}
    />
  {/if}

  {#if alertsReady && !dimmed}
    <!-- Disrupted lines: a warning sign along them -->
    <SymbolLayer
      {beforeId}
      id="network-lines-alerts"
      filter={["!=", ["get", "alert"], ""]}
      minzoom={10.5}
      interactive={false}
      layout={{
        "symbol-placement": "line",
        "symbol-spacing": 260,
        "icon-image": ["concat", "alert-", ["get", "alert"]],
        "icon-rotation-alignment": "viewport",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 10.5, 0.75, 14, 1],
        "icon-padding": 2,
        "symbol-sort-key": ["match", ["get", "alert"], "severe", 0, 1]
      }}
    />
  {/if}
</GeoJSON>

<GeoJSON id="network-stations" data={stations}>
  <CircleLayer
    {beforeId}
    id="network-stations-circle"
    hoverCursor="pointer"
    filter={[
      "any",
      [">=", ["get", "rank"], 5],
      ["all", [">=", ["get", "rank"], 4], [">=", ["zoom"], 13]],
      [">=", ["zoom"], 14]
    ] as any}
    paint={{
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        10,
        ["case", ["get", "interchange"], 3.2, [">=", ["get", "rank"], 5], 2.6, 1.8],
        13,
        ["case", ["get", "interchange"], 5.5, [">=", ["get", "rank"], 5], 4.5, 3.2],
        16,
        ["case", ["get", "interchange"], 8.5, [">=", ["get", "rank"], 5], 7, 5]
      ],
      "circle-color": background,
      // Interchanges in black, like on TCL's maps; other stations in their line's color
      "circle-stroke-color": ["case", ["get", "interchange"], foreground, ["get", "color"]],
      "circle-stroke-width": [
        "interpolate",
        ["linear"],
        ["zoom"],
        10,
        ["case", ["get", "interchange"], 1.4, 1.1],
        16,
        ["case", ["get", "interchange"], 3, 2.4]
      ],
      "circle-opacity": dimmed ? 0.3 : 1,
      "circle-stroke-opacity": dimmed ? 0.3 : 1
    }}
  >
    <Popup
      openOn="click"
      closeOnMove
      popupClass="p-0"
      onopen={keepInView}
      onclose={stopKeepingInView}
    >
      {#snippet children({ data })}
        {@const properties = data?.properties as NetworkStationProperties | undefined}
        <div class="route-chooser">
          <h4 class="station-name">{properties?.name}</h4>
          {#each stopsOf(properties) as stop (stop.stopId)}
            <div class="stop">
              <RouteChooser
                shown
                showName={false}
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

  {#if textFont && !dimmed}
    <SymbolLayer
      {beforeId}
      id="network-stations-labels"
      interactive={false}
      filter={[
        "any",
        [">=", ["get", "rank"], 5],
        ["all", [">=", ["get", "rank"], 4], [">=", ["zoom"], 13]],
        [">=", ["zoom"], 15]
      ] as any}
      minzoom={12}
      layout={{
        "text-field": ["get", "name"],
        "text-font": textFont,
        "text-size": [
          "interpolate",
          ["linear"],
          ["zoom"],
          12,
          ["case", [">=", ["get", "rank"], 5], 11.5, 10.5],
          16,
          ["case", [">=", ["get", "rank"], 5], 14, 12.5]
        ],
        "text-anchor": "left",
        "text-offset": [0.75, 0],
        "text-optional": true,
        "text-padding": 3,
        "symbol-sort-key": ["-", 10, ["get", "rank"]]
      }}
      paint={{
        "text-color": foreground,
        "text-halo-color": background,
        "text-halo-width": 1.6
      }}
    />
  {/if}
</GeoJSON>

<style>
  .route-chooser {
    max-height: min(50vh, 320px);
    overflow-y: auto;

    & > .station-name {
      position: sticky;
      top: 0;
      z-index: 1;
      padding: 0.5rem 1rem 0.25rem;
      background: hsl(var(--background));
      font-size: 1.05rem;
      font-weight: 600;
    }

    & > .stop:not(:last-child) {
      border-bottom: 1px solid hsl(var(--muted));
    }
  }
</style>
