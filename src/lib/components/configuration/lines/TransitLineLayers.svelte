<script lang="ts">
  import { CircleLayer, GeoJSON, LineLayer, Popup, SymbolLayer } from "svelte-maplibre"
  import type { FeatureCollection, LineString, Point } from "geojson"
  import type { Stop } from "$lib/api"
  import type { RouteAtStop } from "$lib/state"
  import type { StationProperties } from "$lib/transit/line-map"
  import RouteChooser from "../rows/RouteChooser.svelte"

  interface Props {
    lines: FeatureCollection<LineString>
    stations: FeatureCollection<Point, StationProperties>
    stopsById: Map<string, Stop>
    /** Font for stop names, from the base map's style (null: no labels) */
    textFont: string[] | null
    /** Station (key) hovered in the line diagram */
    highlighted: string | null
    dark: boolean
    selected: RouteAtStop[]
    disabled: boolean
    onRouteSelected: (route: RouteAtStop) => void
    onRouteDeselected: (route: RouteAtStop) => void
  }

  let {
    lines,
    stations,
    stopsById,
    textFont,
    highlighted,
    dark,
    selected,
    disabled,
    onRouteSelected,
    onRouteDeselected
  }: Props = $props()

  let background = $derived(dark ? "#222222" : "#ffffff")
  let foreground = $derived(dark ? "#f5f5f5" : "#1f1f1f")

  // Both directions drawn side by side, each on its right-hand side
  const offset = ["get", "offset"] as any
  const focusedOpacity = (focused: number, faded: number) =>
    ["case", ["get", "focused"], focused, faded] as any

  const lineWidth = ["interpolate", ["linear"], ["zoom"], 10, 2.5, 13, 4, 16, 6] as any

  function stopsOf(properties: StationProperties | undefined): Stop[] {
    if (!properties) return []
    const ids: string[] = JSON.parse(properties.stopIds)
    return ids.flatMap((id) => stopsById.get(id) ?? [])
  }
</script>

<GeoJSON id="transit-lines" data={lines}>
  <!-- Glow under the variant picked in the line diagram -->
  <LineLayer
    id="transit-lines-highlight-glow"
    filter={["get", "highlight"]}
    interactive={false}
    layout={{ "line-cap": "round", "line-join": "round" }}
    paint={{
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 10, 16, 18],
      "line-offset": offset,
      "line-opacity": 0.25,
      "line-blur": 2
    }}
  />
  <!-- Trips that take another route than most: dashed, under the main route -->
  <LineLayer
    id="transit-lines-variant"
    filter={["!", ["get", "main"]]}
    layout={{ "line-cap": "round", "line-join": "round" }}
    paint={{
      "line-color": ["get", "color"],
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 16, 3],
      "line-dasharray": [1.2, 1.6],
      "line-offset": offset,
      "line-opacity": focusedOpacity(0.9, 0.35)
    }}
  />
  <LineLayer
    id="transit-lines-casing"
    filter={["get", "main"]}
    layout={{ "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "sortKey"] }}
    paint={{
      "line-color": background,
      "line-width": ["interpolate", ["linear"], ["zoom"], 10, 4.5, 13, 7, 16, 10],
      "line-offset": offset,
      "line-opacity": focusedOpacity(0.9, 0.5)
    }}
  />
  <LineLayer
    id="transit-lines-main"
    filter={["get", "main"]}
    layout={{ "line-cap": "round", "line-join": "round", "line-sort-key": ["get", "sortKey"] }}
    paint={{
      "line-color": ["get", "color"],
      "line-width": lineWidth,
      "line-offset": offset,
      "line-opacity": focusedOpacity(1, 0.35)
    }}
  />
  <!-- The variant picked in the line diagram, solid on top -->
  <LineLayer
    id="transit-lines-highlight"
    filter={["all", ["get", "highlight"], ["!", ["get", "main"]]]}
    interactive={false}
    layout={{ "line-cap": "round", "line-join": "round" }}
    paint={{
      "line-color": ["get", "color"],
      "line-width": lineWidth,
      "line-offset": offset
    }}
  />
  <!-- Which way the trips go -->
  <SymbolLayer
    id="transit-lines-arrows"
    filter={["all", ["get", "main"], ["get", "focused"]]}
    minzoom={13}
    interactive={false}
    layout={{
      "symbol-placement": "line",
      "symbol-spacing": 90,
      "icon-image": "transit-arrow",
      "icon-size": ["interpolate", ["linear"], ["zoom"], 13, 0.55, 16, 0.8],
      "icon-allow-overlap": true,
      "icon-ignore-placement": true,
      "icon-rotation-alignment": "map",
      "icon-offset": [
        "case",
        ["==", ["get", "offset"], 0],
        ["literal", [0, 0]],
        ["literal", [0, 5]]
      ]
    }}
  />
</GeoJSON>

<GeoJSON id="transit-stations" data={stations}>
  <!-- Halo around stops on the display, and around the one hovered in the diagram -->
  <CircleLayer
    id="transit-stations-halo"
    filter={["any", ["get", "selected"], ["==", ["get", "key"], highlighted ?? ""]]}
    interactive={false}
    paint={{
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 8, 16, 15],
      "circle-color": ["case", ["==", ["get", "key"], highlighted ?? ""], "#f59e0b", "#22c55e"],
      "circle-opacity": 0.45
    }}
  />
  <CircleLayer
    id="transit-stations-circle"
    hoverCursor="pointer"
    paint={{
      "circle-radius": [
        "interpolate",
        ["linear"],
        ["zoom"],
        10,
        ["case", ["any", ["get", "terminus"], ["get", "interchange"]], 3.5, 2.5],
        16,
        ["case", ["any", ["get", "terminus"], ["get", "interchange"]], 7.5, 5.5]
      ],
      // White dot: served both ways. Solid: one way only.
      "circle-color": ["case", ["get", "oneWay"], ["get", "color"], background],
      "circle-stroke-color": ["case", ["get", "interchange"], foreground, ["get", "color"]],
      "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 10, 1.5, 16, 3],
      "circle-opacity": focusedOpacity(1, 0.6),
      "circle-stroke-opacity": focusedOpacity(1, 0.6)
    }}
  >
    <Popup openOn="click" closeOnMove popupClass="p-0">
      {#snippet children({ data })}
        <div class="route-chooser">
          {#each stopsOf(data?.properties as StationProperties | undefined) as stop (stop.stopId)}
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

  {#if textFont}
    <SymbolLayer
      id="transit-stations-labels"
      minzoom={12}
      interactive={false}
      layout={{
        "text-field": ["get", "name"],
        "text-font": textFont,
        "text-size": ["interpolate", ["linear"], ["zoom"], 12, 11, 16, 13],
        "text-anchor": "left",
        "text-offset": [0.8, 0],
        "text-optional": true,
        "symbol-sort-key": [
          "case",
          ["get", "terminus"],
          0,
          ["get", "interchange"],
          1,
          ["get", "focused"],
          2,
          3
        ]
      }}
      paint={{
        "text-color": foreground,
        "text-halo-color": background,
        "text-halo-width": 1.5,
        "text-opacity": focusedOpacity(1, 0.6)
      }}
    />
  {/if}
</GeoJSON>

<style>
  .route-chooser {
    max-height: 50vh;
    overflow-y: auto;

    & > .stop:not(:last-child) {
      border-bottom: 1px solid hsl(var(--muted));
    }
  }
</style>
