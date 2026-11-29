<script lang="ts">
  import { MapEvents, Marker } from "svelte-maplibre"
  import { X } from "@lucide/svelte"
  import type { Vehicle } from "$lib/api"
  import type { LineModel } from "$lib/transit/line-map"
  import { classifyLine } from "$lib/transit/lines"
  import { seenAgo } from "$lib/transit/vehicles"
  import LineBadge from "./LineBadge.svelte"
  import ModeIcon from "./ModeIcon.svelte"

  interface Props {
    model: LineModel
    vehicles: Vehicle[]
    /** Only this direction's vehicles (null: all) */
    direction: string | null
    /** Bumped on every refresh, so "seen 20 s ago" stays right */
    now: number
  }

  let { model, vehicles, direction, now }: Props = $props()

  let category = $derived(classifyLine(model.route).category)
  let shown = $derived(
    direction === null
      ? vehicles
      : vehicles.filter((v) => (v.directionId === null ? "x" : String(v.directionId)) === direction)
  )

  let openVehicleId: string | null = $state(null)
  // Follows the vehicle as it moves; gone when it leaves the feed
  let openVehicle = $derived(shown.find((v) => v.vehicleId === openVehicleId) ?? null)

  /**
   * Markers sit inside the map's canvas container, so their clicks would also
   * reach the map (and the line under them). Svelte's onclick is delegated to
   * the document, too late to stop that: listen on the element itself.
   */
  function ownEvents(element: HTMLElement, onpick: () => void) {
    const stop = (event: Event) => event.stopPropagation()
    const pick = (event: Event) => {
      event.stopPropagation()
      onpick()
    }
    const types = ["mousedown", "mouseup", "touchstart", "touchend", "dblclick", "pointerdown"]
    types.forEach((type) => element.addEventListener(type, stop))
    element.addEventListener("click", pick)
    return {
      destroy() {
        types.forEach((type) => element.removeEventListener(type, stop))
        element.removeEventListener("click", pick)
      }
    }
  }

  function headsignOf(vehicle: Vehicle) {
    if (vehicle.headsign) return vehicle.headsign
    const info = model.directions.find((d) => d.directionId === vehicle.directionId)
    return info?.headsign ?? null
  }

  function stopName(stopId: string | null) {
    if (!stopId) return null
    const stop = model.stopsById.get(stopId)
    return stop ? (model.stationOfStop.get(stopId)?.name ?? stop.name) : null
  }
</script>

{#each shown as vehicle (vehicle.vehicleId)}
  <Marker lngLat={[vehicle.lon, vehicle.lat]} class="vehicle-marker" zIndex={5}>
    <!-- Markers sit on the map's canvas: keep their clicks from reaching the lines under them -->
    <button
      type="button"
      class="vehicle"
      style="--bg: {model.colors.background}; --fg: {model.colors.text}"
      title="{model.route.name} towards {headsignOf(vehicle) ?? '?'}"
      aria-label="{model.route.name} vehicle towards {headsignOf(vehicle) ?? 'unknown'}"
      use:ownEvents={() => (openVehicleId = vehicle.vehicleId)}
    >
      {#if vehicle.bearing !== null}
        <!-- Points where it's heading -->
        <span class="heading" style="transform: rotate({vehicle.bearing}deg)"></span>
      {/if}
      <span class="body">
        <ModeIcon {category} size={13} />
      </span>
    </button>
  </Marker>
{/each}

{#if openVehicle}
  {@const stop = stopName(openVehicle.stopId)}
  {@const headsign = headsignOf(openVehicle)}
  <!-- Its details above it (a marker too, so it follows the vehicle) -->
  <Marker lngLat={[openVehicle.lon, openVehicle.lat]} zIndex={6}>
    <div class="card-anchor">
      <div
        class="card flex min-w-44 flex-col gap-1 rounded-md bg-background px-3 py-2 text-sm text-foreground shadow-lg ring-1 ring-black/10"
        use:ownEvents={() => {}}
      >
        <div class="flex items-center gap-1.5">
          <LineBadge route={model.route} size="sm" />
          {#if headsign}
            <span class="font-medium">→ {headsign}</span>
          {/if}
          <button
            type="button"
            class="-mr-1 ml-auto rounded p-0.5 text-muted-foreground hover:bg-muted"
            aria-label="Close"
            use:ownEvents={() => (openVehicleId = null)}
          >
            <X size={14} />
          </button>
        </div>
        {#if stop}
          <div>{openVehicle.atStop ? "At" : "Next stop:"} <strong>{stop}</strong></div>
        {/if}
        {#if openVehicle.updatedAt !== null}
          <div class="text-xs text-muted-foreground">
            Position {seenAgo(openVehicle.updatedAt, now)}
          </div>
        {/if}
      </div>
    </div>
  </Marker>
{/if}

<MapEvents onclick={() => (openVehicleId = null)} />

<style>
  .card-anchor {
    /* Above the vehicle, centered on it */
    transform: translateY(calc(-50% - 22px));
  }

  .vehicle {
    display: block;
    padding: 0;
    background: none;
    border: 0;
    position: relative;
    width: 26px;
    height: 26px;
    cursor: pointer;
  }

  .body {
    position: absolute;
    inset: 2px;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 9999px;
    background: var(--bg);
    color: var(--fg);
    border: 2px solid white;
    box-shadow: 0 1px 4px rgb(0 0 0 / 0.45);
  }

  .heading {
    position: absolute;
    inset: -5px;
    pointer-events: none;

    &::before {
      /* A small arrowhead on the disc's edge, in the line's color */
      content: "";
      position: absolute;
      left: 50%;
      top: 0;
      transform: translateX(-50%);
      border-left: 5px solid transparent;
      border-right: 5px solid transparent;
      border-bottom: 7px solid var(--bg);
      filter: drop-shadow(0 0 1px white) drop-shadow(0 0 1px white);
    }
  }

  :global(.vehicle-marker) {
    transition: opacity 0.3s;
  }
</style>
