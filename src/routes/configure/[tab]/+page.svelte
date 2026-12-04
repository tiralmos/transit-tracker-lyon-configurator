<script lang="ts">
  import CustomizeConfig from "$lib/components/configuration/customize/CustomizeConfig.svelte"
  import PushConfigButton from "$lib/components/configuration/PushConfigButton.svelte"
  import RowsConfig from "$lib/components/configuration/rows/RowsConfig.svelte"
  import { Button } from "$lib/components/ui/button"
  import * as Card from "$lib/components/ui/card"
  import { Separator } from "$lib/components/ui/separator"
  import * as Tabs from "$lib/components/ui/tabs"
  import { config, deviceConnection, type DeviceConnection } from "$lib/state"
  import * as Dialog from "$lib/components/ui/dialog"
  import {
    Cable,
    Cog,
    FileCode,
    FlaskConical,
    Paintbrush,
    Rows3,
    Unplug,
    Usb,
    Wifi
  } from "@lucide/svelte"
  import ConnectDialog from "$lib/components/configuration/ConnectDialog.svelte"
  import TopNav from "$lib/components/TopNav.svelte"
  import GenerateYamlDialog from "$lib/components/configuration/GenerateYamlDialog.svelte"
  import { page } from "$app/state"
  import { goto } from "$app/navigation"
  import LogsDialog from "$lib/components/configuration/LogsDialog.svelte"
  import AdvancedConfig from "$lib/components/configuration/advanced/AdvancedConfig.svelte"
  import { NetworkTransitTrackerDevice } from "$lib/device/network-device"
  import { settingsToConfig } from "$lib/device-settings"
  import { toast } from "svelte-sonner"
  import { Download, LoaderCircle } from "@lucide/svelte"

  let showConnectDialog = $state(false)
  let showLogsDialog = $state(false)
  let showYamlDialog = $state(false)

  let connectedIp = $derived(new URL($deviceConnection.baseUrl ?? "http://127.0.0.1").hostname)

  // Changes when settings are loaded from a display, to rebuild the tabs
  // (some read the configuration only when they open)
  let editorVersion = $state(0)
  let loading = $state(false)

  function setDeviceConnection(connection: DeviceConnection, options?: { load: boolean }) {
    $deviceConnection = connection
    showConnectDialog = false
    if (connection.type === "network" && options?.load) loadFromDisplay()
  }

  async function loadFromDisplay() {
    if ($deviceConnection.type !== "network" || !$deviceConnection.baseUrl) return
    loading = true
    try {
      const device = new NetworkTransitTrackerDevice($deviceConnection.baseUrl)
      const settings = await device.getSettings()
      if (!settings) {
        toast.warning("This display can't send its settings yet", {
          description:
            "Update its firmware first (home page, Displays, Update firmware). The editor keeps your current settings.",
          duration: 12000
        })
        return
      }
      $config = await settingsToConfig(settings, $config)
      editorVersion++
      toast.success(`Loaded the settings of ${connectedIp}`, {
        description: "Change what you want, then Save configuration to device."
      })
    } catch (e: any) {
      toast.error("Couldn't read the display's settings", {
        description:
          e?.name === "AbortError" ? "The display doesn't answer." : (e?.message ?? `${e}`),
        duration: 10000
      })
    } finally {
      loading = false
    }
  }
</script>

<Dialog.Root bind:open={showConnectDialog}>
  <Dialog.Content>
    <Dialog.Header>
      <Dialog.Title>Connect device</Dialog.Title>
      <Dialog.Description>
        You can connect to your Transit Tracker via a USB connection to your computer or via your
        local network.
      </Dialog.Description>
    </Dialog.Header>

    <ConnectDialog onSuccess={setDeviceConnection} />
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={showLogsDialog}>
  <Dialog.Content class="max-h-full max-w-7xl">
    <Dialog.Header>
      <Dialog.Title>Logs</Dialog.Title>
    </Dialog.Header>

    {#if showLogsDialog}
      <LogsDialog />
    {/if}
  </Dialog.Content>
</Dialog.Root>

<Dialog.Root bind:open={showYamlDialog}>
  <Dialog.Content class="max-h-screen overflow-y-auto">
    <Dialog.Header>
      <Dialog.Title>Generate YAML</Dialog.Title>
      <Dialog.Description>
        You can use this YAML with the
        <Button
          variant="link"
          size="small"
          href="https://github.com/tiralmos/esphome-transit-tracker-lyon"
          target="_blank">Transit Tracker ESPHome component</Button
        >.
      </Dialog.Description>
    </Dialog.Header>

    <GenerateYamlDialog />
  </Dialog.Content>
</Dialog.Root>

<TopNav>
  <div class="flex items-center gap-1 text-sm text-muted-foreground">
    {#if $deviceConnection.type === "usb"}
      <Usb size={16} class="text-muted-foreground" />
      USB connection
    {:else if $deviceConnection.type === "network"}
      <Wifi size={16} class="text-muted-foreground" />
      <Button variant="link" target="_blank" size="small" href={$deviceConnection.baseUrl}
        >{connectedIp}</Button
      >
      <Button
        variant="link"
        size="small"
        title="Replace the editor's settings with the display's current ones"
        disabled={loading}
        onclick={loadFromDisplay}
      >
        {#if loading}<LoaderCircle size={14} class="animate-spin" />{:else}<Download
            size={14}
          />{/if}
        Load its settings
      </Button>
    {:else if $deviceConnection.type === "fake"}
      <FlaskConical size={16} class="text-muted-foreground" />
      Fake device
    {:else}
      <Unplug size={16} class="text-muted-foreground" />
      Not connected
    {/if}

    <Button
      variant="link"
      size="small"
      class="ml-4 hover:text-red-500"
      onclick={() => (showConnectDialog = true)}>Change</Button
    >
  </div>
</TopNav>

<Card.Root class="w-xl">
  <Card.Header>
    <Card.Title>Configuration</Card.Title>
    <Card.Description>Change how your Transit Tracker looks and acts.</Card.Description>
  </Card.Header>
  <Card.Content>
    {#key editorVersion}
      <Tabs.Root value={page.params.tab} onValueChange={(value) => goto(`./${value}`)}>
        <Tabs.List class="mb-4 grid w-full grid-cols-3">
          <Tabs.Trigger value="rows">
            <Rows3 size={16} class="mr-1" />
            Rows
          </Tabs.Trigger>
          <Tabs.Trigger value="customize">
            <Paintbrush size={16} class="mr-1" />
            Customize
          </Tabs.Trigger>
          <Tabs.Trigger value="advanced">
            <Cog size={16} class="mr-1" />
            Advanced
          </Tabs.Trigger>
        </Tabs.List>

        <Tabs.Content value="rows">
          <RowsConfig />
        </Tabs.Content>

        <Tabs.Content value="customize">
          <!-- silly thing to get around terrible state model (sorry) -->
          {#if page.params.tab === "customize"}
            <CustomizeConfig />
          {/if}
        </Tabs.Content>

        <Tabs.Content value="advanced">
          <AdvancedConfig />
        </Tabs.Content>
      </Tabs.Root>
    {/key}

    <Separator class="my-4" />

    <div class="flex w-full gap-2">
      <div class="flex flex-grow flex-col gap-1">
        {#if $deviceConnection.type !== "none"}
          <PushConfigButton />
        {:else}
          <Button class="flex-grow" onclick={() => (showConnectDialog = true)}>
            <Cable /> Connect device
          </Button>
        {/if}
      </div>

      <Button class="flex-grow" variant="secondary" onclick={() => (showYamlDialog = true)}>
        <FileCode /> Generate YAML
      </Button>
    </div>
  </Card.Content>
</Card.Root>
