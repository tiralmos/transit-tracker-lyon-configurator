<script lang="ts">
  import { Bus, CableCar, Ship, TrainFront, TramFront } from "@lucide/svelte"
  import type { LineCategoryId } from "$lib/transit/lines"

  interface Props {
    category: LineCategoryId
    size?: number
    class?: string
  }

  let { category, size = 14, class: className = "" }: Props = $props()

  const icons: Partial<Record<LineCategoryId, typeof Bus>> = {
    metro: TrainFront,
    funicular: CableCar,
    tram: TramFront,
    boat: Ship
  }
  let Icon = $derived(icons[category] ?? Bus)
</script>

<Icon {size} strokeWidth={2.4} class={className} aria-hidden="true" />
