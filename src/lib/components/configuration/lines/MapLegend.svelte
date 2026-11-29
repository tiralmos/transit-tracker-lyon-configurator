<script lang="ts">
  interface Props {
    dark: boolean
  }

  let { dark }: Props = $props()

  let dotFill = $derived(dark ? "#222222" : "#ffffff")
</script>

<div
  class="pointer-events-none m-2 hidden rounded-md bg-background/90 px-2.5 py-2 text-xs leading-5 text-foreground shadow sm:block"
  aria-label="Map legend"
>
  <div class="flex items-center gap-2">
    <svg width="22" height="12" aria-hidden="true">
      <line x1="1" y1="6" x2="21" y2="6" stroke="currentColor" stroke-width="3" />
      <circle cx="11" cy="6" r="4" fill={dotFill} stroke="currentColor" stroke-width="2" />
    </svg>
    Stop, both directions
  </div>
  <div class="flex items-center gap-2">
    <svg width="22" height="12" aria-hidden="true">
      <line x1="1" y1="6" x2="21" y2="6" stroke="currentColor" stroke-width="3" />
      <circle cx="11" cy="6" r="4" fill="currentColor" stroke="currentColor" stroke-width="2" />
    </svg>
    Stop, one direction only
  </div>
  <div class="flex items-center gap-2">
    <svg width="22" height="12" aria-hidden="true">
      <line
        x1="1"
        y1="6"
        x2="21"
        y2="6"
        stroke="currentColor"
        stroke-width="2"
        stroke-dasharray="3 3"
      />
    </svg>
    Route of some trips only
  </div>
  <div class="flex items-center gap-2">
    <svg width="22" height="12" aria-hidden="true">
      <circle cx="11" cy="6" r="4.5" fill={dotFill} stroke="currentColor" stroke-width="2.5" />
    </svg>
    Interchange between shown lines
  </div>
  <div class="flex items-center gap-2">
    <svg width="22" height="12" aria-hidden="true">
      <line x1="1" y1="3" x2="21" y2="3" stroke="currentColor" stroke-width="2.5" />
      <line x1="1" y1="9" x2="21" y2="9" stroke="currentColor" stroke-width="2.5" />
    </svg>
    Each direction on its right side
  </div>
</div>
