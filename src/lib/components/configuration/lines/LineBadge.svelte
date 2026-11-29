<script lang="ts">
  import { base } from "$app/paths"
  import type { RouteSummary } from "$lib/api"
  import { classifyLine, lineCategory, lineColors, linePictogram } from "$lib/transit/lines"

  interface Props {
    route: Pick<RouteSummary, "name" | "longName" | "type" | "color" | "textColor">
    size?: "sm" | "md" | "lg"
    /** "full": TCL's whole pictogram, with the mode sign. "line": the line's badge only. */
    variant?: "full" | "line"
    class?: string
  }

  let { route, size = "md", variant = "full", class: className = "" }: Props = $props()

  const HEIGHTS = { sm: 18, md: 24, lg: 30 }
  /** Where the line's own badge starts in pictograms with a mode sign */
  const LINE_BADGE_X = 39.333

  let pictogram = $derived(linePictogram(route))
  let failed = $state(false)
  let height = $derived(HEIGHTS[size])
  let crop = $derived.by(() => {
    if (!pictogram) return null
    const x = variant === "line" && pictogram.modeSign ? LINE_BADGE_X : 0
    const scale = height / 28
    return {
      width: (pictogram.width - x) * scale,
      offset: x * scale,
      full: pictogram.width * scale
    }
  })

  let colors = $derived(lineColors(route))
  let shape = $derived(lineCategory(classifyLine(route).category).badge)
  let title = $derived(route.longName ? `${route.name}: ${route.longName}` : route.name)
</script>

{#if pictogram && crop && !failed}
  <span
    class="inline-block shrink-0 select-none overflow-hidden align-middle leading-none {className}"
    style="width: {crop.width}px; height: {height}px"
    {title}
  >
    <img
      src="{base}/lines/tcl/{encodeURIComponent(pictogram.name)}.svg"
      alt="Line {route.name}"
      draggable="false"
      style="height: {height}px; width: {crop.full}px; max-width: none; margin-left: -{crop.offset}px"
      onerror={() => (failed = true)}
    />
  </span>
{:else}
  <span
    class="line-badge inline-flex shrink-0 select-none items-center justify-center align-middle font-bold leading-none {shape ===
    'round'
      ? 'rounded-full'
      : shape === 'rounded'
        ? 'rounded-md'
        : 'rounded-sm'} {className}"
    style="background-color: {colors.background}; color: {colors.text}; height: {height}px; min-width: {height}px; padding: 0 {Math.round(
      height / 5
    )}px; font-size: {Math.round(height * 0.5)}px"
    {title}
  >
    {route.name}
  </span>
{/if}

<style>
  .line-badge {
    font-family:
      system-ui,
      -apple-system,
      "Segoe UI",
      Roboto,
      sans-serif;
    box-shadow: inset 0 0 0 1px rgb(0 0 0 / 0.08);
  }
</style>
