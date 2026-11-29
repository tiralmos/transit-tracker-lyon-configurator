<script lang="ts">
  import type { RouteSummary } from "$lib/api"
  import { groupLines, type LineCategoryId } from "$lib/transit/lines"
  import { Input } from "$lib/components/ui/input"
  import { ChevronRight, Eye, Search } from "@lucide/svelte"
  import LineBadge from "./LineBadge.svelte"
  import ModeSign from "./ModeSign.svelte"

  interface Props {
    routes: RouteSummary[]
    /** Lines drawn on the map */
    shown: string[]
    /** Lines already on the display */
    onDisplay: Set<string>
    ontoggle: (route: RouteSummary) => void
  }

  let { routes, shown, onDisplay, ontoggle }: Props = $props()

  let query = $state("")

  // The big groups start folded so the rail lines stay in view
  const FOLDED_BY_DEFAULT: LineCategoryId[] = [
    "bus",
    "night",
    "shuttle",
    "school",
    "replacement",
    "extras"
  ]
  let open: Record<string, boolean> = $state({})

  let groups = $derived.by(() => {
    const text = query.trim().toLowerCase()
    const matching = text
      ? routes.filter(
          (route) =>
            route.name.toLowerCase().includes(text) ||
            (route.longName ?? "").toLowerCase().includes(text)
        )
      : routes
    return groupLines(matching)
  })

  function isOpen(id: LineCategoryId) {
    if (query.trim()) return true
    return open[id] ?? !FOLDED_BY_DEFAULT.includes(id)
  }
</script>

<div class="flex flex-col gap-3">
  <div class="relative">
    <Search class="pointer-events-none absolute left-2.5 top-2.5 text-muted-foreground" size={18} />
    <Input
      class="pl-9"
      placeholder="Find a line (C13, T1, TB11, 86, Part-Dieu…)"
      aria-label="Find a line"
      bind:value={query}
    />
  </div>

  {#if groups.length === 0}
    <p class="text-sm italic text-muted-foreground">No line matches "{query}".</p>
  {/if}

  {#each groups as group (group.category.id)}
    {@const expanded = isOpen(group.category.id)}
    <section class="rounded-lg border">
      <button
        type="button"
        class="flex w-full items-center gap-2 px-3 py-2 text-left"
        aria-expanded={expanded}
        onclick={() => (open[group.category.id] = !expanded)}
      >
        <ChevronRight
          size={16}
          class="shrink-0 text-muted-foreground transition-transform {expanded ? 'rotate-90' : ''}"
        />
        <ModeSign
          pictogram={group.category.modeSign}
          height={20}
          fallback={group.category.signText}
        />
        <span class="whitespace-nowrap font-semibold">{group.category.label}</span>
        <span class="text-xs text-muted-foreground">{group.lines.length}</span>
        <span class="ml-auto hidden min-w-0 truncate text-xs text-muted-foreground sm:inline">
          {group.category.description}
        </span>
      </button>

      {#if expanded}
        <div class="flex flex-wrap gap-1 px-3 pb-3">
          {#each group.lines as route (route.routeId)}
            {@const isShown = shown.includes(route.routeId)}
            <button
              type="button"
              class="line-toggle relative rounded-md p-0.5 transition {isShown
                ? 'ring-2 ring-foreground'
                : 'opacity-90 hover:opacity-100 hover:ring-2 hover:ring-muted-foreground/40'}"
              aria-pressed={isShown}
              title="{isShown ? 'Hide' : 'Show'} line {route.name}{route.longName
                ? ` (${route.longName})`
                : ''} on the map"
              onclick={() => ontoggle(route)}
            >
              <LineBadge {route} variant="line" />
              {#if onDisplay.has(route.routeId)}
                <span
                  class="absolute -right-1 -top-1 h-2.5 w-2.5 rounded-full border-2 border-background bg-green-500"
                  title="On your display"
                ></span>
              {/if}
            </button>
          {/each}
        </div>
      {/if}
    </section>
  {/each}

  <p class="flex items-center gap-1 text-xs text-muted-foreground">
    <Eye size={14} /> Click a line, here or on the map, to see its stops. A green dot means it's already
    on your display.
  </p>
</div>
