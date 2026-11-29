<script lang="ts">
  import { Info, OctagonAlert, TriangleAlert } from "@lucide/svelte"
  import type { Alert } from "$lib/api"

  interface Props {
    alerts: Alert[]
  }

  let { alerts }: Props = $props()

  const styles = {
    severe:
      "border-red-200 bg-red-50 text-red-900 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-200",
    warning:
      "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200",
    info: "border-sky-200 bg-sky-50 text-sky-900 dark:border-sky-900/50 dark:bg-sky-950/30 dark:text-sky-200"
  }
  const icons = { severe: OctagonAlert, warning: TriangleAlert, info: Info }

  const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })
  const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })

  function until(activeUntil: number | null) {
    if (activeUntil === null) return null
    const date = new Date(activeUntil * 1000)
    const today = new Date()
    return date.toDateString() === today.toDateString()
      ? `until ${timeFormat.format(date)}`
      : `until ${dateFormat.format(date)}`
  }
</script>

{#if alerts.length > 0}
  <ul class="flex flex-col gap-1.5" aria-label="Disruptions">
    {#each alerts as alert (alert.alertId)}
      {@const Icon = icons[alert.level]}
      {@const end = until(alert.activeUntil)}
      <li class="rounded-md border px-3 py-2 text-sm {styles[alert.level]}">
        <details>
          <summary class="flex cursor-pointer list-none items-start gap-2">
            <Icon size={16} class="mt-0.5 shrink-0" />
            <span class="min-w-0 flex-1">
              <span class="font-semibold">{alert.header || alert.text}</span>
              {#if end}
                <span class="opacity-75">· {end}</span>
              {/if}
            </span>
            {#if alert.description}
              <span class="more shrink-0 text-xs underline opacity-75">Details</span>
            {/if}
          </summary>
          {#if alert.description}
            <p class="mt-1.5 whitespace-pre-line pl-6">{alert.description}</p>
          {/if}
        </details>
      </li>
    {/each}
  </ul>
{/if}

<style>
  details[open] .more {
    display: none;
  }

  summary::-webkit-details-marker {
    display: none;
  }
</style>
