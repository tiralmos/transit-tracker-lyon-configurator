import { proxyUrl, readStatus } from "$lib/displays"
import {
  ConfigValidationError,
  type SetEntityResult,
  type TransitTrackerDevice
} from "./transit-tracker-device"

/** The setting IDs this configurator uses that differ from the firmware's */
const SETTING_IDS: Record<string, string> = {
  scroll_names: "scroll_names_config"
}

/**
 * A display on the network, reached through the configurator's proxy (see
 * $lib/displays). Needs firmware that serves /transit-tracker/settings.
 */
export class NetworkTransitTrackerDevice implements TransitTrackerDevice {
  readonly ip: string

  constructor(baseUrl: string) {
    this.ip = new URL(baseUrl.includes("://") ? baseUrl : `http://${baseUrl}`).hostname
  }

  private async set(id: string, value: string): Promise<SetEntityResult> {
    const settingId = SETTING_IDS[id] ?? id
    try {
      const resp = await fetch(proxyUrl(this.ip, "/transit-tracker/settings"), {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ id: settingId, value }).toString(),
        cache: "no-store"
      })
      return { ok: resp.ok, name: id }
    } catch {
      return { ok: false, name: id }
    }
  }

  async getProjectVersion(): Promise<string | null> {
    try {
      const status = await readStatus(this.ip)
      return status === "missing" ? null : (status.firmware_version ?? null)
    } catch {
      return null
    }
  }

  /** The display's current settings, or null if its firmware can't tell */
  async getSettings(): Promise<Record<string, string> | null> {
    const status = await readStatus(this.ip)
    if (status === "missing" || !status.settings) return null
    return status.settings
  }

  async setTextEntity(name: string, value: string) {
    if (value.length > 255) {
      throw new ConfigValidationError(`Value for ${name} is too long: ${value.length} > 255`)
    }
    return this.set(name, value)
  }

  async setSelectEntity(name: string, value: string) {
    return this.set(name, value)
  }

  async setSwitchEntity(name: string, value: "ON" | "OFF") {
    return this.set(name, value)
  }

  async pressButton(name: string): Promise<SetEntityResult> {
    return this.set(name, "press")
  }
}
