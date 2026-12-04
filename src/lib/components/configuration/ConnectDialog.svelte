<script lang="ts">
  import { Label } from "$lib/components/ui/label"
  import * as RadioGroup from "$lib/components/ui/radio-group"
  import { Cable, FlaskConical, Usb, Wifi } from "@lucide/svelte"
  import { Button } from "../ui/button"
  import { Input } from "../ui/input"
  import { Checkbox } from "../ui/checkbox"
  import type { DeviceConnection } from "$lib/state"
  import { defaultFakeDeviceOptions, type FakeDeviceOptions } from "$lib/device/fake-device"
  import {
    guessSubnet,
    isHomeNetworkIp,
    loadNetworkSettings,
    loadSavedDisplays,
    normalizeIp,
    readDisplay,
    saveDisplays,
    scanSubnet,
    type DisplayInfo
  } from "$lib/displays"
  import { config } from "$lib/state"
  import { LoaderCircle, Radar } from "@lucide/svelte"
  import { onDestroy } from "svelte"
  import { toast } from "svelte-sonner"

  const DEV = import.meta.env.DEV

  interface Props {
    /** load: replace the editor's settings with the display's (network only) */
    onSuccess?: (deviceConnection: DeviceConnection, options?: { load: boolean }) => void
  }

  let { onSuccess }: Props = $props()

  let connectionType: "usb" | "network" | "fake" = $state("usb")
  let ipAddress = $state("")
  let connecting = $state(false)

  let fakeOptions: FakeDeviceOptions = $state({ ...defaultFakeDeviceOptions })
  let fakeVersionInput = $state("")

  const browserSupportsWebSerial = "serial" in navigator

  function connectUsb() {
    onSuccess?.({ type: "usb" })
  }

  let loadSettings = $state(true)
  let found = $state<DisplayInfo[]>([])
  let searching = $state(false)
  let searchController: AbortController | null = null

  function addFound(display: DisplayInfo) {
    if (display.kind === "offline" || found.some((d) => d.ip === display.ip)) return
    found.push(display)
    // Pick the first display that can send its settings
    const selected = found.find((d) => d.ip === ipAddress)
    if (!ipAddress || (selected?.kind === "legacy" && display.kind === "ok")) ipAddress = display.ip
  }

  function displayLabel(display: DisplayInfo) {
    if (display.kind === "ok") {
      return `${display.status.friendly_name || display.status.name} (${display.ip})`
    }
    return `Transit Tracker at ${display.ip} (firmware too old for Wi-Fi settings)`
  }

  // Known displays first (quick), then the whole network
  async function findDisplays() {
    searching = true
    searchController = new AbortController()
    try {
      const settings = await loadNetworkSettings()
      const known = [...new Set([...settings.displays, ...loadSavedDisplays().map((d) => d.ip)])]
      for (const display of await Promise.all(
        known.map((ip) => readDisplay(ip).catch(() => null))
      )) {
        if (display) addFound(display)
      }
      const subnet = guessSubnet(settings, known, $config.apiBaseUrl)
      if (subnet) {
        await scanSubnet(subnet, addFound, () => {}, {
          signal: searchController.signal,
          skip: new Set(known)
        })
      }
    } catch {
      // e.g. opened through a tunnel; the IP can still be typed
    } finally {
      searching = false
      searchController = null
    }
  }

  onDestroy(() => searchController?.abort())

  async function connectNetwork() {
    const ip = normalizeIp(ipAddress)
    if (!ip || !isHomeNetworkIp(ip)) {
      toast.error("Enter the display's address on your home network, e.g. 192.168.1.20.")
      return
    }
    searchController?.abort()
    const saved = loadSavedDisplays()
    if (!saved.some((d) => d.ip === ip)) saveDisplays([...saved, { ip, name: "" }])
    onSuccess?.({ type: "network", baseUrl: `http://${ip}` }, { load: loadSettings })
  }

  function connectFake() {
    onSuccess?.({
      type: "fake",
      fakeOptions: {
        ...fakeOptions,
        projectVersion: fakeVersionInput.trim() || null
      }
    })
  }
</script>

<RadioGroup.Root
  bind:value={connectionType}
  class="grid gap-4 {DEV ? 'grid-cols-3' : 'grid-cols-2'}"
>
  <div>
    <RadioGroup.Item value="usb" id="usb" class="peer sr-only" />
    <Label
      for="usb"
      class="flex flex-col items-center justify-between rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary"
    >
      <Usb class="mb-3 h-6 w-6" />
      Connect via USB
    </Label>
  </div>
  <div>
    <RadioGroup.Item value="network" id="network" class="peer sr-only" />
    <Label
      for="network"
      class="flex flex-col items-center justify-between rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary"
    >
      <Wifi class="mb-3 h-6 w-6" />
      Connect via Network
    </Label>
  </div>
  {#if DEV}
    <div>
      <RadioGroup.Item value="fake" id="fake" class="peer sr-only" />
      <Label
        for="fake"
        class="flex flex-col items-center justify-between rounded-md border-2 border-muted bg-popover p-4 hover:bg-accent hover:text-accent-foreground peer-data-[state=checked]:border-primary [&:has([data-state=checked])]:border-primary"
      >
        <FlaskConical class="mb-3 h-6 w-6" />
        Fake device
      </Label>
    </div>
  {/if}
</RadioGroup.Root>

{#if connectionType === "usb"}
  {#if browserSupportsWebSerial}
    <Button class="flex-grow" disabled={connecting} onclick={connectUsb}>
      <Cable /> Connect via USB
    </Button>
  {:else}
    Your browser does not support connecting to devices via USB. Please use a Chromium-based browser
    like Google Chrome or Microsoft Edge, or connect to your Transit Tracker via the network.
  {/if}
{/if}

{#if connectionType === "network"}
  <div class="flex flex-col gap-2">
    <Button variant="secondary" onclick={findDisplays} disabled={searching}>
      {#if searching}
        <LoaderCircle class="animate-spin" /> Looking for displays on your network...
      {:else}
        <Radar /> Find displays on my network
      {/if}
    </Button>
    {#if found.length > 0}
      <RadioGroup.Root bind:value={ipAddress} class="flex flex-col gap-2">
        {#each found as display (display.ip)}
          <div class="flex items-center gap-2">
            <RadioGroup.Item value={display.ip} id={`found-${display.ip}`} />
            <Label for={`found-${display.ip}`} class="font-normal">{displayLabel(display)}</Label>
          </div>
        {/each}
      </RadioGroup.Root>
    {:else if !searching}
      <p class="text-xs text-muted-foreground">
        Or type its IP address below. Press both buttons on the display to see it on the screen.
      </p>
    {/if}
  </div>

  <div class="flex flex-col gap-2">
    <Label for="ip">IP address</Label>
    <Input placeholder="192.168.1.20" bind:value={ipAddress} name="ip" id="ip" />
  </div>

  <div class="flex items-center gap-2">
    <Checkbox id="load-settings" bind:checked={loadSettings} />
    <Label for="load-settings" class="font-normal">
      Load the display's current settings into the editor (replaces what's there now)
    </Label>
  </div>

  <Button class="flex-grow" onclick={connectNetwork} disabled={!ipAddress || connecting}>
    <Cable /> Connect over Wi-Fi
  </Button>
{/if}

{#if connectionType === "fake"}
  <div class="flex flex-col gap-3">
    <div class="flex flex-col gap-2">
      <Label for="fake-version">Firmware version</Label>
      <Input
        placeholder="null (no version reported)"
        bind:value={fakeVersionInput}
        name="fake-version"
        id="fake-version"
      />
    </div>

    <div class="flex items-center gap-2">
      <Checkbox id="fake-failures" bind:checked={fakeOptions.simulateFailures} />
      <Label for="fake-failures">Simulate entity write failures</Label>
    </div>
  </div>

  <Button class="flex-grow" onclick={connectFake}>
    <FlaskConical /> Use fake device
  </Button>
{/if}
