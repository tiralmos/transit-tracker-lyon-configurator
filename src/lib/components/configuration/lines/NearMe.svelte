<script lang="ts">
  import { Check, Footprints, LoaderCircle, LocateFixed, Plus, X } from "@lucide/svelte"
  import { Button } from "$lib/components/ui/button"
  import type { NetworkMap, RouteSummary, StationListEntry } from "$lib/api"
  import {
    metersBetween,
    nearbyBikeStations,
    nearbyStations,
    NEAR_METERS,
    walkingMinutes,
    type NearbyBikeStation,
    type NearbyStation
  } from "$lib/transit/near-me"
  import { BIKE_COLOR } from "$lib/transit/map-icons"
  import LineBadge from "./LineBadge.svelte"
  import type { LineCategoryId } from "$lib/transit/lines"

  interface Props {
    network: NetworkMap
    /** The line groups shown on the map: the others are left out here too */
    categories: Set<LineCategoryId>
    bikeStations: StationListEntry[]
    /** Vélo'v stations on the display */
    selectedStationIds: Set<string>
    disabled: boolean
    /** Where the map is centered, for searching without the device's location */
    mapCenter: () => { lat: number; lon: number } | null
    /** The place searched around (null: cleared) */
    onplace: (place: { lat: number; lon: number; accuracy: number | null } | null) => void
    onopenline: (route: RouteSummary) => void
    onflyto: (lat: number, lon: number) => void
    onaddstation: (station: StationListEntry) => void
    onremovestation: (station: StationListEntry) => void
  }

  let {
    network,
    categories,
    bikeStations,
    selectedStationIds,
    disabled,
    mapCenter,
    onplace,
    onopenline,
    onflyto,
    onaddstation,
    onremovestation
  }: Props = $props()

  type State =
    | { kind: "idle" }
    | { kind: "locating" }
    | { kind: "error"; message: string }
    | {
        kind: "found"
        source: "device" | "map"
        stations: NearbyStation[]
        bikes: NearbyBikeStation[]
        /** How far the nearest stop is, when none is within walking distance */
        nearestMeters: number | null
      }

  let state: State = $state({ kind: "idle" })

  function search(lat: number, lon: number, accuracy: number | null, source: "device" | "map") {
    const stations = nearbyStations(network, lat, lon, { categories })
    const bikes = nearbyBikeStations(bikeStations, lat, lon)
    const nearestMeters =
      stations.length === 0 && network.stops.length > 0
        ? Math.min(...network.stops.map((stop) => metersBetween(lat, lon, stop.lat, stop.lon)))
        : null
    state = { kind: "found", source, stations, bikes, nearestMeters }
    onplace({ lat, lon, accuracy })
  }

  function locate() {
    if (!window.isSecureContext) {
      state = {
        kind: "error",
        message:
          "Your browser only shares your location with pages opened on https:// or http://localhost. Open the configurator that way, or move the map to your place and search around its centre."
      }
      return
    }
    if (!("geolocation" in navigator)) {
      state = { kind: "error", message: "This browser can't tell where you are." }
      return
    }

    state = { kind: "locating" }
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => search(coords.latitude, coords.longitude, coords.accuracy, "device"),
      (error) => {
        state = {
          kind: "error",
          message:
            error.code === error.PERMISSION_DENIED
              ? "Location is blocked for this page. Allow it in your browser's site settings, or move the map to your place and search around its centre."
              : "Couldn't find where you are. Try again, or move the map to your place and search around its centre."
        }
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 }
    )
  }

  function searchMapCenter() {
    const center = mapCenter()
    if (center) search(center.lat, center.lon, null, "map")
  }

  function clear() {
    state = { kind: "idle" }
    onplace(null)
  }

  function distanceLabel(meters: number) {
    return `${walkingMinutes(meters)} min walk · ${Math.round(meters / 10) * 10} m`
  }

  function kilometers(meters: number) {
    return meters < 10_000 ? (meters / 1000).toFixed(1) : Math.round(meters / 1000)
  }
</script>

<section class="rounded-lg border" aria-label="Lines near you">
  {#if state.kind !== "found"}
    <div class="flex flex-wrap items-center gap-2 p-3">
      <Button size="sm" onclick={locate} disabled={state.kind === "locating"}>
        {#if state.kind === "locating"}
          <LoaderCircle size={16} class="mr-1.5 animate-spin" /> Finding you…
        {:else}
          <LocateFixed size={16} class="mr-1.5" /> Lines near me
        {/if}
      </Button>
      <Button size="sm" variant="ghost" onclick={searchMapCenter}>Around the map's centre</Button>
      <span class="w-full text-xs text-muted-foreground">
        The stations within a {walkingMinutes(NEAR_METERS)}-minute walk, with their lines and the
        Vélo'v stations close by.
      </span>
      {#if state.kind === "error"}
        <p class="w-full text-sm text-red-600 dark:text-red-400">{state.message}</p>
      {/if}
    </div>
  {:else}
    <div class="flex items-center gap-2 border-b px-3 py-2">
      <LocateFixed size={16} class="text-sky-600" />
      <span class="flex-1 font-semibold">
        {state.source === "device" ? "Near you" : "Around the map's centre"}
      </span>
      <Button
        variant="ghost"
        size="icon"
        class="h-7 w-7"
        title="Close"
        aria-label="Close"
        onclick={clear}
      >
        <X size={16} />
      </Button>
    </div>

    {#if state.stations.length === 0 && state.bikes.length === 0}
      <p class="p-3 text-sm text-muted-foreground">
        {#if state.nearestMeters !== null}
          No station within a {walkingMinutes(NEAR_METERS)}-minute walk: the nearest stop is {kilometers(
            state.nearestMeters
          )} km away.
        {:else}
          No station within a {walkingMinutes(NEAR_METERS)}-minute walk.
        {/if}
      </p>
    {/if}

    <ul class="divide-y">
      {#each state.stations as { station, meters, lines } (station.key)}
        <li class="flex flex-col gap-1.5 px-3 py-2">
          <div class="flex items-baseline gap-2">
            <button
              type="button"
              class="min-w-0 truncate text-left font-medium hover:underline"
              title="Show {station.name} on the map"
              onclick={() => onflyto(station.lat, station.lon)}
            >
              {station.name}
            </button>
            <span class="ml-auto flex shrink-0 items-center gap-1 text-xs text-muted-foreground">
              <Footprints size={12} />
              {distanceLabel(meters)}
            </span>
          </div>
          <div class="flex flex-wrap gap-1">
            {#each lines as route (route.routeId)}
              <button
                type="button"
                class="near-line rounded p-0.5 hover:ring-2 hover:ring-muted-foreground/40"
                title="See line {route.name}'s stops"
                onclick={() => onopenline(route)}
              >
                <LineBadge {route} size="sm" variant="line" />
              </button>
            {/each}
          </div>
        </li>
      {/each}

      {#if state.bikes.length > 0}
        <li class="bg-muted/40 px-3 py-1 text-xs font-medium text-muted-foreground">
          Vélo'v close by
        </li>
      {/if}
      {#each state.bikes as { station, meters } (station.stationId)}
        {@const onDisplay = selectedStationIds.has(station.stationId)}
        <li class="flex items-center gap-2 px-3 py-2">
          <span
            class="flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white"
            style="background: {BIKE_COLOR}"
            aria-hidden="true">V</span
          >
          <button
            type="button"
            class="min-w-0 truncate text-left text-sm hover:underline"
            title="Show the station on the map"
            onclick={() => onflyto(station.lat, station.lon)}
          >
            Vélo'v {station.name.replace(/^\d+\s*-\s*/, "")}
          </button>
          <span class="ml-auto shrink-0 text-xs text-muted-foreground">
            {walkingMinutes(meters)} min
          </span>
          {#if onDisplay}
            <Button size="xs" variant="secondary" onclick={() => onremovestation(station)}>
              <Check size={14} class="mr-1 text-green-600" /> On display
            </Button>
          {:else}
            <Button size="xs" variant="outline" {disabled} onclick={() => onaddstation(station)}>
              <Plus size={14} class="mr-1" /> Add
            </Button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}
</section>
