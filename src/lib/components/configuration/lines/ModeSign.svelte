<script lang="ts">
  import { base } from "$app/paths"
  import { TCL_PICTOGRAMS } from "$lib/transit/tcl-pictograms"

  interface Props {
    /** A pictogram whose red mode sign (left part) to show, e.g. "A" for the metro "M" */
    pictogram: string | null
    height?: number
    /** Shown in a grey sign when there's no pictogram */
    fallback?: string
    class?: string
  }

  let { pictogram, height = 20, fallback = "", class: className = "" }: Props = $props()

  /** The mode sign is the first 35 units of the 28-unit-high pictogram */
  const SIGN_WIDTH = 35

  let entry = $derived(pictogram ? TCL_PICTOGRAMS[pictogram] : undefined)
  let failed = $state(false)
</script>

{#if pictogram && entry && entry[4] && !failed}
  <span
    class="inline-block shrink-0 overflow-hidden align-middle leading-none {className}"
    style="width: {(SIGN_WIDTH * height) / 28}px; height: {height}px"
    aria-hidden="true"
  >
    <img
      src="{base}/lines/tcl/{encodeURIComponent(pictogram)}.svg"
      alt=""
      draggable="false"
      style="height: {height}px; width: {(entry[0] * height) / 28}px; max-width: none"
      onerror={() => (failed = true)}
    />
  </span>
{:else}
  <span
    class="inline-flex shrink-0 items-center justify-center rounded-sm bg-muted-foreground/70 align-middle font-bold leading-none text-background {className}"
    style="width: {(SIGN_WIDTH * height) / 28}px; height: {height}px; font-size: {Math.round(
      height * 0.55
    )}px"
    aria-hidden="true">{fallback}</span
  >
{/if}
