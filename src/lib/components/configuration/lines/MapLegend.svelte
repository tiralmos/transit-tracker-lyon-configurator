<script lang="ts">
  import { ChevronDown } from "@lucide/svelte"
  import { LINE_CATEGORIES, type LineCategoryId } from "$lib/transit/lines"
  import ModeSign from "./ModeSign.svelte"

  interface Props {
    dark: boolean
    /** Groups drawn on the network map */
    visible: Set<LineCategoryId>
    /** Groups that have lines in the feed */
    available: Set<LineCategoryId>
    ontoggle: (id: LineCategoryId) => void
    /** A line is open: explain how its directions are drawn */
    lineOpen: boolean
  }

  let { dark, visible, available, ontoggle, lineOpen }: Props = $props()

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
