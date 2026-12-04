<script lang="ts">
  import DisplayCard from "$lib/components/displays/DisplayCard.svelte"
  import TopNav from "$lib/components/TopNav.svelte"
  import { Button } from "$lib/components/ui/button"
  import * as Card from "$lib/components/ui/card"
  import { Input } from "$lib/components/ui/input"
  import { Label } from "$lib/components/ui/label"
  import { api, type RouteSummary, type StationListEntry } from "$lib/api"
  import {
    guessSubnet,
    isHomeNetworkIp,
    loadNetworkSettings,
    loadSavedDisplays,
    normalizeIp,
    ProxyRefusedError,
    readDisplay,
    saveDisplays,
    scanSubnet,
    type DisplayInfo,
    type NetworkSettings
  } from "$lib/displays"
  import { getLatestFirmwareVersion } from "$lib/firmware"
  import { config } from "$lib/state"
  import { LoaderCircle, Plus, Radar, Square } from "@lucide/svelte"
  import { onDestroy, onMount } from "svelte"
  import { toast } from "svelte-sonner"

  let displays = $state<DisplayInfo[]>([])
  let settings = $state<NetworkSettings>({ hostIp: "", displays: [] })
  let latestVersion = $state<string | null>(null)
  let routes = $state(new Map<string, RouteSummary>())
  let stations = $state(new Map<string, StationListEntry>())

  let subnet = $state("")
  let ipInput = $state("")
  let adding = $state(false)
  let refused = $state<string | null>(null)

  let scanning = $state(false)
  let scanProgress = $state({ done: 0, total: 0 })
  let scanFound = $state(0)
  let scanController: AbortController | null = null

  function remember() {
    saveDisplays(
      displays.map((d) => ({
        ip: d.ip,
        name: d.kind === "ok" ? d.status.friendly_name || d.status.name : ""
      }))
    )
  }

  function upsert(display: DisplayInfo, save = true) {
    const index = displays.findIndex((d) => d.ip === display.ip)
    if (index >= 0) {
      displays[index] = display
    } else {
      displays.push(display)
      displays.sort((a, b) => ipSortKey(a.ip) - ipSortKey(b.ip))
    }
    if (save) remember()
  }

  function ipSortKey(ip: string) {
    return ip.split(".").reduce((acc, part) => acc * 256 + Number(part), 0)
  }

  function forget(ip: string) {
    displays = displays.filter((d) => d.ip !== ip)
    remember()
  }

  async function addByIp() {
    const ip = normalizeIp(ipInput)
    if (!ip) {
      toast.error("That isn't an IP address", { description: "It looks like 192.168.1.20." })
      return
    }
    if (!isHomeNetworkIp(ip)) {
      toast.error("Only home network addresses work here", {
        description: "They start with 192.168., 10. or 172.16. to 172.31."
      })
      return
    }
    adding = true
    try {
      const display = await readDisplay(ip)
      if (display.kind === "offline") {
        toast.error(`No Transit Tracker at ${ip}`, { description: display.error })
        return
      }
      upsert(display)
      ipInput = ""
    } catch (e) {
      handleError(e)
    } finally {
      adding = false
    }
  }

  async function scan() {
    if (!/^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(subnet.trim())) {
      toast.error("Enter the first three numbers of your network's addresses", {
        description: "For example 192.168.1"
      })
      return
    }
    scanController = new AbortController()
    scanning = true
    scanFound = 0
    scanProgress = { done: 0, total: 254 }
    try {
      await scanSubnet(
        subnet.trim(),
        (display) => {
          scanFound++
          upsert(display)
        },
        (done, total) => (scanProgress = { done, total }),
        { signal: scanController.signal, skip: new Set(displays.map((d) => d.ip)) }
      )
      if (!scanController.signal.aborted) {
        const total = displays.filter((d) => d.kind !== "offline").length
        if (scanFound === 0 && total === 0) {
          toast.warning("No display found", {
            description:
              "Enter its IP address instead. The display shows it when you press both of its buttons together."
          })
        } else {
          toast.success(
            scanFound === 0 ? "No new display found" : `Found ${scanFound} new display(s)`
          )
        }
      }
    } finally {
      scanning = false
      scanController = null
    }
  }

  function stopScan() {
    scanController?.abort()
  }

  function handleError(e: unknown) {
    if (e instanceof ProxyRefusedError) {
      refused = e.message
      return
    }
    toast.error((e as any)?.message ?? `${e}`)
  }

  onMount(async () => {
    settings = await loadNetworkSettings()
    const saved = loadSavedDisplays().map((d) => d.ip)
    const ips = [...new Set([...settings.displays, ...saved])]

    subnet = guessSubnet(settings, ips, $config.apiBaseUrl)

    getLatestFirmwareVersion()
      .then((version) => (latestVersion = version))
      .catch(() => (latestVersion = null))

    // Line badges and station names for the settings lists
    api
      .listRoutes()
      .then((list) => (routes = new Map(list.map((r) => [r.routeId, r]))))
      .catch(() => {})
    api
      .listStations()
      .then((list) => (stations = new Map(list.map((s) => [s.stationId, s]))))
      .catch(() => {})

    try {
      const known = await Promise.all(ips.map((ip) => readDisplay(ip)))
      for (const display of known) upsert(display, false)
    } catch (e) {
      handleError(e)
      return
    }

    // First visit: look around right away
    if (ips.length === 0 && subnet) scan()
  })

  onDestroy(stopScan)
</script>

<div class="flex w-full max-w-3xl flex-col gap-4 px-4">
  <TopNav />

  <Card.Root>
    <Card.Header>
      <Card.Title>Displays</Card.Title>
      <Card.Description>
        Transit Trackers on your Wi-Fi: what they show now, their settings, and firmware updates.
        This computer and the displays must be on the same network.
      </Card.Description>
    </Card.Header>
    <Card.Content class="flex flex-col gap-4">
      {#if refused}
        <p class="rounded-md border border-amber-500 p-3 text-sm">
          {refused}
        </p>
      {/if}

      <div class="flex flex-col gap-2">
        <Label for="subnet">Look for displays on the network</Label>
        <div class="flex gap-2">
          <Input id="subnet" bind:value={subnet} placeholder="192.168.1" class="max-w-40" />
          <span class="self-center text-sm text-muted-foreground">.1 to .254</span>
          {#if scanning}
            <Button variant="outline" onclick={stopScan}>
              <Square /> Stop
            </Button>
          {:else}
            <Button onclick={scan} disabled={!subnet}>
              <Radar /> Scan
            </Button>
          {/if}
        </div>
        {#if scanning}
          <div class="flex items-center gap-2 text-sm text-muted-foreground">
            <LoaderCircle size={14} class="animate-spin" />
            Checked {scanProgress.done} of {scanProgress.total} addresses, found {scanFound}.
          </div>
        {/if}
      </div>

      <form
        class="flex flex-col gap-2"
        onsubmit={(e) => {
          e.preventDefault()
          addByIp()
        }}
      >
        <Label for="display-ip">Or add a display by its IP address</Label>
        <div class="flex gap-2">
          <Input id="display-ip" bind:value={ipInput} placeholder="192.168.1.20" class="max-w-52" />
          <Button type="submit" variant="secondary" disabled={!ipInput || adding}>
            {#if adding}<LoaderCircle class="animate-spin" />{:else}<Plus />{/if}
            Add
          </Button>
        </div>
        <p class="text-xs text-muted-foreground">
          Press both buttons of a display together to see its IP address on the screen. To have it
          listed every time, add it to DISPLAY_IPS in the API's deploy/tcl-velov/.env.
        </p>
      </form>
    </Card.Content>
  </Card.Root>

  {#each displays as display (display.ip)}
    <DisplayCard
      {display}
      {latestVersion}
      {routes}
      {stations}
      onChange={(next) => upsert(next, next.kind === "ok")}
      onForget={() => forget(display.ip)}
    />
  {/each}
</div>
