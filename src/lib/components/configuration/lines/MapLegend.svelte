<script lang="ts">
  import { ChevronDown } from "@lucide/svelte"
  import { LINE_CATEGORIES, type LineCategoryId } from "$lib/transit/lines"
  import ModeSign from "./ModeSign.svelte"
  import { ALERT_COLORS, BIKE_COLOR } from "$lib/transit/map-icons"

  interface Props {
    dark: boolean
    /** Groups drawn on the network map */
    visible: Set<LineCategoryId>
    /** Groups that have lines in the feed */
    available: Set<LineCategoryId>
    ontoggle: (id: LineCategoryId) => void
    /** A line is open: explain how its directions are drawn */
    lineOpen: boolean
    /** Vélo'v stations: null when there are none */
    bikeStations?: { visible: boolean; ontoggle: () => void } | null
    /** Some lines on the map are disrupted */
    hasAlerts?: boolean
    /** The open line's vehicles are on the map */
    vehiclesShown?: boolean
  }

  let {
    dark,
    visible,
    available,
    ontoggle,
    lineOpen,
    bikeStations = null,
    hasAlerts = false,
    vehiclesShown = false
  }: Props = $props()

  let open = $state(true)
  let dotFill = $derived(dark ? "#1f1f1f" : "#ffffff")
  let ink = $derived(dark ? "#f2f2f2" : "#1d1d1b")

  let categories = $derived(LINE_CATEGORIES.filter((category) => available.has(category.id)))
</script>

<div
  class="m-2 w-44 rounded-lg bg-background/95 text-xs text-foreground shadow-md ring-1 ring-black/5"
  aria-label="Map legend"
>
  <button
    type="button"
    class="flex w-full items-center justify-between px-2.5 py-1.5 font-semibold"
    aria-expanded={open}
    onclick={() => (open = !open)}
  >
    Lines on the map
    <ChevronDown size={14} class="transition-transform {open ? '' : '-rotate-90'}" />
  </button>

  {#if open}
    <div class="flex flex-col gap-0.5 px-1.5 pb-1.5">
      {#each categories as category (category.id)}
        <label
          class="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-muted {visible.has(
            category.id
          )
            ? ''
            : 'opacity-50'}"
        >
          <input
            type="checkbox"
            class="h-3 w-3 accent-foreground"
            checked={visible.has(category.id)}
            onchange={() => ontoggle(category.id)}
          />
          <ModeSign pictogram={category.modeSign} height={14} fallback={category.signText} />
          <span class="truncate">{category.label}</span>
        </label>
      {/each}

      {#if bikeStations}
        <label
          class="flex cursor-pointer items-center gap-2 rounded px-1 py-0.5 hover:bg-muted {bikeStations.visible
            ? ''
            : 'opacity-50'}"
        >
          <input
            type="checkbox"
            class="h-3 w-3 accent-foreground"
            checked={bikeStations.visible}
            onchange={bikeStations.ontoggle}
          />
          <span
            class="flex h-3.5 w-3.5 items-center justify-center rounded-full text-[8px] font-bold text-white"
            style="background: {BIKE_COLOR}"
            aria-hidden="true">V</span
          >
          <span class="truncate">Vélo'v stations</span>
        </label>
      {/if}

      <div class="mt-1 flex flex-col gap-1 border-t px-1 pt-1.5 text-muted-foreground">
        <div class="flex items-center gap-2">
          <svg width="18" height="12" aria-hidden="true">
            <circle cx="9" cy="6" r="4" fill={dotFill} stroke="#e2001a" stroke-width="2" />
          </svg>
          Station
        </div>
        <div class="flex items-center gap-2">
          <svg width="18" height="12" aria-hidden="true">
            <circle cx="9" cy="6" r="4.5" fill={dotFill} stroke={ink} stroke-width="2.2" />
          </svg>
          Connection
        </div>
        {#if hasAlerts && !lineOpen}
          <div class="flex items-center gap-2">
            <svg width="18" height="12" viewBox="-4 0 28 20" aria-hidden="true">
              <path
                d="M10 1.8 18.6 17H1.4Z"
                fill={ALERT_COLORS.warning}
                stroke="white"
                stroke-width="2"
                stroke-linejoin="round"
              />
            </svg>
            Disrupted line
          </div>
        {/if}
        {#if vehiclesShown}
          <div class="flex items-center gap-2">
            <svg width="18" height="12" aria-hidden="true">
              <circle cx="9" cy="6" r="5" fill={ink} stroke={dotFill} stroke-width="1.5" />
            </svg>
            Vehicle, live
          </div>
        {/if}
        {#if lineOpen}
          <div class="flex items-center gap-2">
            <svg width="18" height="12" aria-hidden="true">
              <line x1="0" y1="6" x2="18" y2="6" stroke={ink} stroke-width="2.5" />
              <circle cx="9" cy="6" r="3.5" fill={ink} />
            </svg>
            One direction only
          </div>
          <div class="flex items-center gap-2">
            <svg width="18" height="12" aria-hidden="true">
              <line
                x1="0"
                y1="6"
                x2="18"
                y2="6"
                stroke={ink}
                stroke-width="2"
                stroke-dasharray="3 3"
              />
            </svg>
            Some trips only
          </div>
        {/if}
      </div>
    </div>
  {/if}
</div>
