<script lang="ts">
  import {
    describeVariant,
    diagramEntries,
    type DiagramEntry,
    type LineModel
  } from "$lib/transit/line-map"
  import { Button } from "$lib/components/ui/button"
  import { Check, LoaderCircle, Plus, Shuffle, X, ZoomIn } from "@lucide/svelte"
  import type { Alert, Vehicle } from "$lib/api"
  import { classifyLine } from "$lib/transit/lines"
  import { placeVehiclesOnDiagram, seenAgo } from "$lib/transit/vehicles"
  import LineBadge from "./LineBadge.svelte"
  import AlertList from "./AlertList.svelte"
  import ModeIcon from "./ModeIcon.svelte"

  interface Props {
    model: LineModel
    /** Direction listed in the diagram */
    direction: string
    /** Whether the map shows only that direction */
    onlyThisDirection: boolean
    /** Stops (by ID) where this line is on the display */
    selectedStopIds: Set<string>
    /** Stop being added right now */
    adding: string | null
    disabled: boolean
    /** The line's active disruptions */
    alerts?: Alert[]
    /** Where its vehicles are now (null: the feed doesn't say) */
    vehicles?: Vehicle[] | null
    /** When the vehicles were fetched, in milliseconds */
    vehiclesFetchedAt?: number
    ondirection: (key: string) => void
    /** The variant picked (routeId|patternId), or null for the main route */
    onpattern: (patternId: string | null) => void
    ononlythisdirection: (value: boolean) => void
    onadd: (entry: DiagramEntry) => void
    onremove: (entry: DiagramEntry) => void
    onhover: (entry: DiagramEntry | null) => void
    onzoomstation: (entry: DiagramEntry) => void
    onzoomline: () => void
    onclose: () => void
  }

  let {
    model,
    direction,
    onlyThisDirection,
    selectedStopIds,
    adding,
    disabled,
    alerts = [],
    vehicles = null,
    vehiclesFetchedAt = 0,
    ondirection,
    onpattern,
    ononlythisdirection,
    onadd,
    onremove,
    onhover,
    onzoomstation,
    onzoomline,
    onclose
  }: Props = $props()

  let current = $derived(model.directions.find((d) => d.key === direction) ?? model.directions[0])
  let patternIndex = $state(0)
  $effect(() => {
    // Back to the main route when switching direction or line
    void current
    patternIndex = 0
  })
  let pattern = $derived(current?.patterns[patternIndex] ?? current?.patterns[0])
  $effect(() => {
    onpattern(patternIndex > 0 && pattern ? `${model.route.routeId}|${pattern.patternId}` : null)
  })
  /** Where the direction's main route ends: no departures there */
  let terminusStopId = $derived(
    current?.patterns[0].stopIds[current.patterns[0].stopIds.length - 1]
  )
  let entries = $derived(pattern ? diagramEntries(model, pattern) : [])
  let mainKeys = $derived(
    new Set(current ? diagramEntries(model, current.patterns[0]).map((e) => e.station.key) : [])
  )

  /** Stations served in one direction only, per direction */
  let oneWayCounts = $derived(
    model.directions.map((d) => ({
      direction: d,
      count: diagramEntries(model, d.patterns[0]).filter((e) => e.onlyThisDirection).length
    }))
  )
  let differsByDirection = $derived(oneWayCounts.some((c) => c.count > 0))

  let category = $derived(classifyLine(model.route).category)
  let vehiclesHere = $derived(
    vehicles && current
      ? placeVehiclesOnDiagram(vehicles, current.key, entries)
      : new Map<number, never[]>()
  )
  let vehicleCount = $derived(
    Array.from(vehiclesHere.values()).reduce((sum, list) => sum + list.length, 0)
  )
  let latestPosition = $derived(
    vehicles && vehicles.length > 0
      ? Math.max(...vehicles.map((v) => v.updatedAt ?? 0)) || null
      : null
  )

  function percent(share: number) {
    return share >= 0.995 ? "all trips" : `${Math.max(1, Math.round(share * 100))}% of trips`
  }
</script>

<div class="rounded-lg border">
  <div class="flex items-start gap-2 border-b px-3 py-2">
    <LineBadge route={model.route} />
    <div class="min-w-0 flex-1">
      <div class="truncate font-semibold leading-7">
        {model.route.longName ?? `Line ${model.route.name}`}
      </div>
    </div>
    <Button
      variant="ghost"
      size="icon"
      class="h-7 w-7"
      title="Zoom to the line"
      onclick={onzoomline}
    >
      <ZoomIn size={16} />
    </Button>
    <Button variant="ghost" size="icon" class="h-7 w-7" title="Hide the line" onclick={onclose}>
      <X size={16} />
    </Button>
  </div>

  {#if model.directions.length === 0}
    <p class="p-3 text-sm italic text-muted-foreground">
      This line has no trips with stops to draw.
    </p>
  {:else}
    <div class="flex flex-col gap-2 px-3 pt-3">
      <AlertList {alerts} />

      <div class="flex flex-wrap gap-1.5" role="tablist" aria-label="Direction">
        {#each model.directions as d (d.key)}
          <button
            type="button"
            role="tab"
            aria-selected={d.key === current.key}
            class="max-w-full truncate rounded-full border px-3 py-1 text-sm transition {d.key ===
            current.key
              ? 'border-foreground bg-foreground text-background'
              : 'hover:bg-muted'}"
            onclick={() => ondirection(d.key)}
          >
            → {d.headsign}
          </button>
        {/each}
      </div>

      {#if model.directions.length > 1}
        <label class="flex cursor-pointer items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={onlyThisDirection}
            onchange={(e) => ononlythisdirection(e.currentTarget.checked)}
          />
          Only show this direction on the map
        </label>
      {/if}

      {#if differsByDirection}
        <div
          class="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200"
        >
          <Shuffle size={14} class="mb-0.5 mr-1 inline" />
          The two directions don't serve the same stops:
          {oneWayCounts
            .filter((c) => c.count > 0)
            .map((c) => `${c.count} only towards ${c.direction.headsign}`)
            .join(", ")}. They're marked
          <span class="font-semibold">one way</span> below and drawn as solid dots on the map.
        </div>
      {/if}

      {#if vehicles !== null}
        <div class="flex items-center gap-2 text-sm" aria-live="polite">
          <span class="live-dot" class:idle={vehicleCount === 0} aria-hidden="true"></span>
          {#if vehicleCount === 0}
            <span class="text-muted-foreground"
              >No vehicle towards {current.headsign} right now</span
            >
          {:else}
            <span>
              <strong>{vehicleCount}</strong>
              {vehicleCount === 1 ? "vehicle" : "vehicles"} towards {current.headsign} now
            </span>
          {/if}
          {#if latestPosition}
            <span class="ml-auto shrink-0 text-xs text-muted-foreground">
              {seenAgo(latestPosition, vehiclesFetchedAt)}
            </span>
          {/if}
        </div>
      {/if}

      {#if current.patterns.length > 1}
        <div class="flex flex-col gap-1">
          <span class="text-xs font-medium text-muted-foreground">
            Trips in this direction don't all take the same route:
          </span>
          <div class="flex flex-wrap gap-1.5">
            {#each current.patterns as p, index (p.patternId)}
              <button
                type="button"
                class="rounded-md border px-2 py-1 text-left text-xs transition {index ===
                patternIndex
                  ? 'border-foreground bg-muted font-medium'
                  : 'hover:bg-muted'}"
                aria-pressed={index === patternIndex}
                onclick={() => (patternIndex = index)}
              >
                {describeVariant(model, current, p)}
                <span class="text-muted-foreground">· {percent(p.share)}</span>
              </button>
            {/each}
          </div>
        </div>
      {/if}
    </div>

    <ol
      class="diagram mt-2 pb-2"
      style="--line-color: {model.colors.background}; --line-text: {model.colors.text}"
    >
      {#each entries as entry, index (entry.stopId + entry.station.key)}
        {@const onDisplay = selectedStopIds.has(entry.stopId)}
        {@const variantOnly = patternIndex > 0 && !mainKeys.has(entry.station.key)}
        <li
          class="group relative flex items-center gap-2 py-1 pl-10 pr-3 hover:bg-muted/60"
          class:first={entry.isFirst}
          class:last={entry.isLast}
          onmouseenter={() => onhover(entry)}
          onmouseleave={() => onhover(null)}
        >
          {#each vehiclesHere.get(index) ?? [] as { vehicle, atStation } (vehicle.vehicleId)}
            <span
              class="vehicle"
              class:between={!atStation}
              title={atStation ? `At ${entry.station.name}` : `Arriving at ${entry.station.name}`}
            >
              <ModeIcon {category} size={11} />
            </span>
          {/each}
          <span
            class="dot"
            class:terminus={entry.isFirst || entry.isLast}
            class:one-way={entry.onlyThisDirection}
            aria-hidden="true"
          ></span>
          <button
            type="button"
            class="min-w-0 flex-1 truncate text-left text-sm {entry.isFirst || entry.isLast
              ? 'font-semibold'
              : ''}"
            title="Show {entry.station.name} on the map"
            onclick={() => onzoomstation(entry)}
          >
            {entry.station.name}
          </button>
          {#if entry.onlyThisDirection}
            <span
              class="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[11px] font-medium text-amber-900 dark:bg-amber-900/40 dark:text-amber-200"
              title="The other direction doesn't stop here"
            >
              one way
            </span>
          {/if}
          {#if variantOnly}
            <span
              class="shrink-0 rounded bg-sky-100 px-1.5 py-0.5 text-[11px] font-medium text-sky-900 dark:bg-sky-900/40 dark:text-sky-200"
              title="Only some trips stop here"
            >
              some trips
            </span>
          {/if}
          {#if onDisplay}
            <Button
              size="xs"
              variant="secondary"
              class="shrink-0"
              title="Remove from the display"
              onclick={() => onremove(entry)}
            >
              <Check size={14} class="mr-1 text-green-600" /> On display
            </Button>
          {:else if entry.stopId !== terminusStopId && !(entry.isLast && patternIndex === 0)}
            <Button
              size="xs"
              variant="outline"
              class="shrink-0 opacity-70 group-hover:opacity-100"
              disabled={disabled || adding !== null}
              title="Show departures from {entry.station.name} towards {current.headsign}"
              onclick={() => onadd(entry)}
            >
              {#if adding === entry.stopId}
                <LoaderCircle size={14} class="mr-1 animate-spin" />
              {:else}
                <Plus size={14} class="mr-1" />
              {/if}
              Add
            </Button>
          {/if}
        </li>
      {/each}
    </ol>
  {/if}
</div>

<style>
  .vehicle {
    /* On the line: at the station's dot, or halfway from the one above */
    position: absolute;
    left: calc(1.2rem + 3px);
    top: 50%;
    width: 20px;
    height: 20px;
    transform: translate(-50%, -50%);
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 9999px;
    background: var(--line-color);
    color: var(--line-text, white);
    border: 2px solid hsl(var(--background));
    box-shadow: 0 0 0 1.5px var(--line-color);
    z-index: 2;

    &.between {
      top: 0;
    }
  }

  .live-dot {
    width: 8px;
    height: 8px;
    border-radius: 9999px;
    background: #16a34a;
    box-shadow: 0 0 0 0 rgb(22 163 74 / 0.6);
    animation: pulse 2s infinite;

    &.idle {
      background: #9ca3af;
      animation: none;
    }
  }

  @keyframes pulse {
    70% {
      box-shadow: 0 0 0 6px rgb(22 163 74 / 0);
    }
    100% {
      box-shadow: 0 0 0 0 rgb(22 163 74 / 0);
    }
  }

  .diagram li::before {
    /* The line: a vertical bar through the dots */
    content: "";
    position: absolute;
    left: 1.2rem;
    top: 0;
    bottom: 0;
    width: 6px;
    background: var(--line-color);
  }

  .diagram li.first::before {
    top: 50%;
  }

  .diagram li.last::before {
    bottom: 50%;
  }

  .diagram li.first.last::before {
    display: none;
  }

  .dot {
    position: absolute;
    left: calc(1.2rem + 3px);
    top: 50%;
    width: 12px;
    height: 12px;
    transform: translate(-50%, -50%);
    border-radius: 9999px;
    background: white;
    border: 3px solid var(--line-color);
    z-index: 1;
  }

  .dot.terminus {
    width: 16px;
    height: 16px;
    border-width: 4px;
  }

  .dot.one-way {
    /* Solid: like on the map */
    background: var(--line-color);
  }
</style>
