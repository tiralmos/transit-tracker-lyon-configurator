<script lang="ts">
  import type { RouteSummary } from "$lib/api"
  import { classifyLine, lineCategory, lineColors } from "$lib/transit/lines"

  interface Props {
    route: Pick<RouteSummary, "name" | "longName" | "type" | "color" | "textColor">
    size?: "sm" | "md"
    class?: string
  }

  let { route, size = "md", class: className = "" }: Props = $props()

  let colors = $derived(lineColors(route))
  let shape = $derived(lineCategory(classifyLine(route).category).badge)
</script>

<span
  class="line-badge inline-flex shrink-0 select-none items-center justify-center font-bold leading-none {size ===
  'sm'
    ? 'h-5 min-w-5 px-1 text-[11px]'
    : 'h-7 min-w-7 px-1.5 text-sm'} {shape === 'round'
    ? 'rounded-full'
    : shape === 'rounded'
      ? 'rounded-md'
      : 'rounded-sm'} {className}"
  style="background-color: {colors.background}; color: {colors.text}"
  title={route.longName ?? route.name}
>
  {route.name}
</span>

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
