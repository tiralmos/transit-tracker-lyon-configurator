<script lang="ts">
  import { CircleLayer, GeoJSON, Popup, SymbolLayer } from "svelte-maplibre"
  import type { FeatureCollection, Point } from "geojson"
  import type { StationListEntry } from "$lib/api"
  import StationPopup from "./StationPopup.svelte"

  interface Props {
    stations: StationListEntry[]
    /** Station IDs on the display */
    selected: Set<string>
    disabled: boolean
    /** The station icon was added to the map */
    iconReady: boolean
    textFont: string[] | null
    dark: boolean
    onadd: (station: StationListEntry) => void
    onremove: (station: StationListEntry) => void
  }

  let { stations, selected, disabled, iconReady, textFont, dark, onadd, onremove }: Props = $props()

  let stationsById = $derived(new Map(stations.map((station) => [station.stationId, station])))

  let features = $derived({
    type: "FeatureCollection",
    features: stations.map((station) => ({
      type: "Feature",
      geometry: { type: "Point", coordinates: [station.lon, station.lat] },
      properties: {
        stationId: station.stationId,
        // "1024 - Rouville" on the display; just the name on the map
        name: station.name.replace(/^\d+\s*-\s*/, ""),
        selected: selected.has(station.stationId)
      }
    }))
  } as FeatureCollection<Point, { stationId: string; name: string; selected: boolean }>)
</script>

<GeoJSON id="bike-stations" data={features}>
  <!-- A green ring around the stations on the display -->
  <CircleLayer
    id="bike-stations-selected"
    filter={["get", "selected"]}
    minzoom={14}
    interactive={false}
    paint={{
      "circle-radius": ["interpolate", ["linear"], ["zoom"], 14, 9, 17, 13],
      "circle-color": "rgba(0,0,0,0)",
      "circle-stroke-color": "#16a34a",
      "circle-stroke-width": 3
    }}
  />

  {#if iconReady}
    <SymbolLayer
      id="bike-stations-icon"
      minzoom={14}
      hoverCursor="pointer"
      layout={{
        "icon-image": "bike-station",
        "icon-size": ["interpolate", ["linear"], ["zoom"], 14, 0.6, 15, 0.8, 17, 1],
        "icon-allow-overlap": true,
        "text-field": ["step", ["zoom"], "", 16, ["get", "name"]],
        "text-font": textFont ?? ["Noto Sans Regular"],
        "text-size": 11,
        "text-anchor": "top",
        "text-offset": [0, 1.1],
        "text-optional": true,
        "symbol-sort-key": ["case", ["get", "selected"], 0, 1]
      }}
      paint={{
        "text-color": dark ? "#fda4af" : "#9f1239",
        "text-halo-color": dark ? "#1f1f1f" : "#ffffff",
        "text-halo-width": 1.4,
        "icon-opacity": ["interpolate", ["linear"], ["zoom"], 14, 0.85, 15, 1]
      }}
    >
      <Popup openOn="click" closeOnMove popupClass="p-0">
        {#snippet children({ data })}
          {@const station = stationsById.get(data?.properties?.stationId)}
          {#if station}
            {#key station.stationId}
              <StationPopup
                {station}
                selected={selected.has(station.stationId)}
                {disabled}
                {onadd}
                {onremove}
              />
            {/key}
          {/if}
        {/snippet}
      </Popup>
    </SymbolLayer>
  {/if}
</GeoJSON>
