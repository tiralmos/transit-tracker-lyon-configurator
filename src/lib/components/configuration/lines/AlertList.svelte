<script lang="ts">
  import { CalendarClock, Info, OctagonAlert, TriangleAlert } from "@lucide/svelte"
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
  // Announced, not in effect yet: green, like the display's "!"
  const upcomingStyle =
    "border-green-200 bg-green-50 text-green-900 dark:border-green-900/50 dark:bg-green-950/30 dark:text-green-200"

  // In effect first: the API already sorts them so, but keep it if it doesn't
  let sorted = $derived([...alerts].sort((a, b) => Number(!!a.upcoming) - Number(!!b.upcoming)))

  const dateFormat = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short" })
  const timeFormat = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" })

  function when(time: number) {
    const date = new Date(time * 1000)
    const today = new Date()
    return date.toDateString() === today.toDateString()
      ? timeFormat.format(date)
      : `${dateFormat.format(date)}, ${timeFormat.format(date)}`
  }

  function period(alert: Alert) {
    const end = alert.activeUntil === null ? null : when(alert.activeUntil)
    if (alert.upcoming && alert.startsAt) {
      return end ? `from ${when(alert.startsAt)} to ${end}` : `from ${when(alert.startsAt)}`
    }
    return end ? `until ${end}` : null
  }
</script>

{#if alerts.length > 0}
  <ul class="flex flex-col gap-1.5" aria-label="Disruptions">
    {#each sorted as alert (alert.alertId)}
      {@const Icon = alert.upcoming ? CalendarClock : icons[alert.level]}
      {@const end = period(alert)}
      <li
        class="rounded-md border px-3 py-2 text-sm {alert.upcoming
          ? upcomingStyle
          : styles[alert.level]}"
      >
        <details>
          <summary class="flex cursor-pointer list-none items-start gap-2">
            <Icon size={16} class="mt-0.5 shrink-0" />
            <span class="min-w-0 flex-1">
              {#if alert.upcoming}
                <span class="font-semibold">Upcoming:</span>
              {/if}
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
