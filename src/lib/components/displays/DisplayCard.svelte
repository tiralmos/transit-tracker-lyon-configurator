<script lang="ts">
  import TrackerSimulator from "$lib/components/simulator/TrackerSimulator.svelte"
  import LineBadge from "$lib/components/configuration/lines/LineBadge.svelte"
  import { Button } from "$lib/components/ui/button"
  import * as Card from "$lib/components/ui/card"
  import type { RouteSummary, StationListEntry } from "$lib/api"
  import {
    formatUptime,
    parseRowsText,
    ProxyRefusedError,
    readDisplay,
    restartDisplay,
    simulatorOptions,
    simulatorRows,
    simulatorWeather,
    startFirmwareUpdate,
    type ConfiguredSlot,
    type DisplayInfo
  } from "$lib/displays"
  import { isUpdateAvailable, releaseNotesUrl } from "$lib/firmware"
  import {
    CircleAlert,
    CircleCheck,
    CloudDownload,
    ExternalLink,
    LoaderCircle,
    RotateCcw,
    Trash2,
    WifiOff
  } from "@lucide/svelte"
  import { onDestroy } from "svelte"
  import { toast } from "svelte-sonner"

  interface Props {
    display: DisplayInfo
    /** Latest firmware release, from the configurator's copy */
    latestVersion: string | null
    routes: Map<string, RouteSummary>
    stations: Map<string, StationListEntry>
    onChange: (display: DisplayInfo) => void
    onForget: () => void
  }

  let { display, latestVersion, routes, stations, onChange, onForget }: Props = $props()

  // While the display installs a firmware update or restarts
  let busy = $state<null | { what: "update" | "restart"; since: number; fromVersion?: string }>(
    null
  )
  let restarting = $state(false)

  let status = $derived(display.kind === "ok" ? display.status : null)
  let firmwareVersion = $derived(
    display.kind === "ok"
      ? (display.status.firmware_version ?? null)
      : display.kind === "legacy"
        ? (display.update?.current_version ?? null)
        : null
  )
  let updateAvailable = $derived(
    latestVersion !== null &&
      firmwareVersion !== null &&
      isUpdateAvailable(firmwareVersion, latestVersion)
  )
  let slots = $derived(status ? parseRowsText(status.rows_text, status.row_names) : [])
  let optionsKey = $derived(status ? JSON.stringify(status.options) : "")

  let timer: ReturnType<typeof setTimeout> | null = null
  let destroyed = false

  async function refresh() {
    if (timer) clearTimeout(timer)
    try {
      const next = await readDisplay(display.ip)
      if (destroyed) return
      if (busy) {
        const version = next.kind === "ok" ? next.status.firmware_version : null
        const elapsed = Date.now() - busy.since
        if (
          next.kind !== "offline" &&
          busy.what === "update" &&
          version &&
          version !== busy.fromVersion
        ) {
          toast.success(`${displayName(next)} now runs firmware ${version}`)
          busy = null
        } else if (next.kind !== "offline" && busy.what === "restart" && elapsed > 15000) {
          busy = null
        } else if (elapsed > 5 * 60_000) {
          toast.warning("The update didn't finish in 5 minutes", {
            description: "Check the display, or try again."
          })
          busy = null
        }
      }
      // A display that installs firmware or restarts drops off for a while:
      // keep showing it as it was
      if (!(busy && next.kind === "offline")) onChange(next)
    } catch (e: any) {
      // The proxy refuses (opened through a tunnel): the page says why
      if (e instanceof ProxyRefusedError) {
        destroyed = true
        return
      }
      if (!destroyed) toast.error(e?.message ?? `${e}`)
    } finally {
      if (!destroyed) timer = setTimeout(refresh, busy ? 2000 : document.hidden ? 15000 : 3000)
    }
  }

  // Start polling once, then keep going
  refresh()

  onDestroy(() => {
    destroyed = true
    if (timer) clearTimeout(timer)
  })

  function displayName(d: DisplayInfo) {
    return d.kind === "ok" ? d.status.friendly_name || d.status.name : `Display at ${d.ip}`
  }

  async function update() {
    try {
      const how = await startFirmwareUpdate(display.ip)
      busy = { what: "update", since: Date.now(), fromVersion: firmwareVersion ?? undefined }
      if (how === "restart") {
        toast.info("Restarting the display", {
          description:
            "This firmware has no update button yet: the display looks for new firmware when it starts, and installs it if its Auto-Update switch is on.",
          duration: 15000
        })
      } else {
        toast.info("Firmware update started", {
          description:
            "The display downloads the release from GitHub, shows its progress, then restarts. It takes a minute or two."
        })
      }
      refresh()
    } catch (e: any) {
      toast.error("Couldn't start the update", { description: e?.message ?? `${e}` })
    }
  }

  async function restart() {
    restarting = true
    try {
      await restartDisplay(display.ip)
      busy = { what: "restart", since: Date.now() }
      toast.info("Restarting the display")
      refresh()
    } catch (e: any) {
      toast.error("Couldn't restart the display", { description: e?.message ?? `${e}` })
    } finally {
      restarting = false
    }
  }

  function routeFor(routeId: string): RouteSummary {
    return (
      routes.get(routeId) ?? {
        routeId,
        name: routeId.replace(/^[^:]*:/, ""),
        longName: null,
        color: null,
        textColor: null,
        type: null,
        sortOrder: null
      }
    )
  }

  function isActive(slot: ConfiguredSlot) {
    const active = status?.slots[status.active_slot]
    return !!active && (active.from ?? null) === slot.from && (active.to ?? null) === slot.to
  }

  function offsetLabel(seconds: number) {
    const minutes = Math.round(-seconds / 60)
    return minutes > 0 ? `${minutes} min walk` : null
  }
</script>

<Card.Root class="w-full">
  <Card.Header class="flex flex-row items-start justify-between gap-4 space-y-0">
    <div class="flex flex-col gap-1">
      <Card.Title class="flex items-center gap-2">
        {#if display.kind === "offline"}
          <WifiOff size={18} class="text-muted-foreground" />
        {:else}
          <span class="inline-block h-2.5 w-2.5 rounded-full bg-green-500" title="Online"></span>
        {/if}
        {displayName(display)}
      </Card.Title>
      <Card.Description>
        {display.ip}
        {#if firmwareVersion}
          · firmware {firmwareVersion}
        {/if}
        {#if status}
          · up {formatUptime(status.uptime)}
          · {status.connected ? "connected to the API" : "not connected to the API"}
        {/if}
      </Card.Description>
    </div>
    <Button variant="ghost" size="icon" title="Forget this display" onclick={onForget}>
      <Trash2 size={16} />
    </Button>
  </Card.Header>

  <Card.Content class="flex flex-col gap-4">
    {#if display.kind === "offline"}
      <p class="text-sm text-muted-foreground">
        {display.error}. Is it on, and on the same network as this computer?
      </p>
    {:else if display.kind === "legacy"}
      <p class="flex items-start gap-2 text-sm">
        <CircleAlert size={18} class="mt-0.5 shrink-0 text-amber-500" />
        This display's firmware is too old to show what's on its screen. Update it below; after that,
        this page mirrors the screen and lists its settings.
      </p>
    {:else if status}
      <div class="simulator">
        {#key optionsKey}
          <TrackerSimulator
            rows={simulatorRows(status)}
            options={{
              ...simulatorOptions(status),
              brightness: 1.3,
              pixelPitch: 8,
              glowRadius: 16
            }}
            weather={simulatorWeather(status)}
            message={busy?.what === "update"
              ? "Updating firmware..."
              : busy?.what === "restart"
                ? "Restarting..."
                : (status.message ?? null)}
            class="w-full"
          />
        {/key}
      </div>
      {#if status.message === ""}
        <p class="text-center text-sm text-muted-foreground">
          The screen is off: no time slot is active now.
        </p>
      {:else if status.active_rows > status.rows.length}
        <p class="text-center text-sm text-muted-foreground">
          {status.active_rows - status.rows.length} more row(s) don't fit on the screen.
        </p>
      {/if}

      <details class="rounded-md border p-3">
        <summary class="cursor-pointer text-sm font-medium">Settings on the display</summary>
        <div class="mt-3 flex flex-col gap-3 text-sm">
          {#each slots as slot, index}
            <div>
              <div class="mb-1 font-medium">
                {slot.from === null ? "Rows" : `From ${slot.from} to ${slot.to}`}
                {#if isActive(slot)}
                  <span class="text-green-600">(showing now)</span>
                {/if}
              </div>
              {#if slot.rows.length === 0}
                <div class="text-muted-foreground">No rows</div>
              {/if}
              <ul class="flex flex-col gap-1">
                {#each slot.rows as row, rowIndex (`${index}-${rowIndex}`)}
                  <li class="flex items-center gap-2">
                    {#if row.kind === "transit"}
                      <LineBadge route={routeFor(row.routeId)} size="sm" variant="line" />
                      <span>
                        {row.name ?? "Next departure"}
                        <span class="text-muted-foreground">
                          · stop {row.stopId.replace(/^[^:]*:/, "")}
                          {#if offsetLabel(row.offsetSeconds)}· {offsetLabel(
                              row.offsetSeconds
                            )}{/if}
                        </span>
                      </span>
                    {:else}
                      <span class="rounded bg-red-600 px-1.5 text-xs font-bold text-white">V</span>
                      <span>
                        {row.name ??
                          stations.get(row.stationId)?.name ??
                          `Station ${row.stationId}`}
                      </span>
                    {/if}
                  </li>
                {/each}
              </ul>
            </div>
          {/each}
          <ul class="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground">
            {#if status.options.header_text}<li>Header: “{status.options.header_text}”</li>{/if}
            <li>
              {status.options.display_departure_times ? "Departure" : "Arrival"} times, units
              {status.options.unit_display}
            </li>
            <li>Alerts {status.options.show_alerts ? "on" : "off"}</li>
            <li>Weather {status.options.show_weather ? "on" : "off"}</li>
            <li>Vélo'v logo {status.options.temperature_logo ? "by temperature" : "red"}</li>
            <li>Names {status.options.scroll_names ? "scroll" : "are cut"}</li>
          </ul>
          <div class="break-all text-muted-foreground">API: {status.base_url || "not set"}</div>
        </div>
      </details>
    {/if}

    {#if display.kind !== "offline"}
      <div class="flex flex-col gap-2 rounded-md border p-3">
        <div class="flex items-center gap-2 text-sm">
          {#if busy?.what === "update"}
            <LoaderCircle size={16} class="animate-spin" />
            Updating the firmware. The display shows the progress, then restarts.
          {:else if busy?.what === "restart"}
            <LoaderCircle size={16} class="animate-spin" />
            Restarting.
          {:else if latestVersion === null}
            Couldn't read the latest firmware release.
          {:else if updateAvailable}
            <CloudDownload size={16} class="text-blue-500" />
            Firmware {latestVersion} is available.
            <a
              class="inline-flex items-center gap-1 underline"
              href={releaseNotesUrl(latestVersion)}
              target="_blank"
              rel="noreferrer">What's new <ExternalLink size={12} /></a
            >
          {:else}
            <CircleCheck size={16} class="text-green-600" />
            Up to date ({latestVersion}).
          {/if}
        </div>
        <div class="flex flex-wrap gap-2">
          <Button
            onclick={update}
            disabled={busy !== null}
            variant={updateAvailable ? "default" : "secondary"}
          >
            <CloudDownload />
            {updateAvailable ? "Update firmware" : "Check for an update now"}
          </Button>
          <Button variant="outline" onclick={restart} disabled={busy !== null || restarting}>
            <RotateCcw /> Restart
          </Button>
          <Button variant="link" href={`http://${display.ip}/`} target="_blank">
            Display's own page <ExternalLink size={14} />
          </Button>
        </div>
      </div>
    {/if}
  </Card.Content>
</Card.Root>

<style>
  .simulator {
    border: 1.5vw solid #0b0b0b;
    border-radius: 10px;
  }
</style>
