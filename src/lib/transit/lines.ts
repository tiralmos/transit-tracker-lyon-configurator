import type { RouteSummary } from "$lib/api"

/**
 * How the TCL network groups its lines (see the network maps on
 * tcl.fr/se-deplacer/plans-pdf-du-reseau).
 *
 * The GTFS only says "metro", "tram", "bus" or "funicular" (route_type), so
 * the finer groups (TramBus, Chrono, Pleine Lune...) come from TCL's line
 * names. Trolleybuses are typed as plain buses in the TCL GTFS, so they come
 * from the list below.
 */
export type LineCategoryId =
  | "metro"
  | "funicular"
  | "tram"
  | "trambus"
  | "trolleybus"
  | "chrono"
  | "bus"
  | "longNumberBus"
  | "night"
  | "school"
  | "replacement"
  | "rhonexpress"
  | "ferry"
  | "other"

export interface LineCategory {
  id: LineCategoryId
  label: string
  description: string
  /** Color of the category's badges when the feed gives a line no color */
  fallbackColor: string
  /** Badge shape, like on TCL's own maps */
  badge: "round" | "rounded" | "pill"
}

export const LINE_CATEGORIES: LineCategory[] = [
  {
    id: "metro",
    label: "Metro",
    description: "Lines A, B, C and D",
    fallbackColor: "#e2001a",
    badge: "round"
  },
  {
    id: "funicular",
    label: "Funicular",
    description: "Up to Fourvière and Saint-Just",
    fallbackColor: "#83c06b",
    badge: "round"
  },
  {
    id: "tram",
    label: "Tram",
    description: "T lines",
    fallbackColor: "#a3307e",
    badge: "rounded"
  },
  {
    id: "trambus",
    label: "TramBus",
    description: "TB lines: electric buses with tram-like stations",
    fallbackColor: "#e2001a",
    badge: "rounded"
  },
  {
    id: "trolleybus",
    label: "Trolleybus",
    description: "Lines run with trolleybuses (also listed under Chrono or TramBus)",
    fallbackColor: "#0072bb",
    badge: "pill"
  },
  {
    id: "chrono",
    label: "Chrono",
    description: "C lines: frequent major bus lines",
    fallbackColor: "#e2001a",
    badge: "pill"
  },
  {
    id: "bus",
    label: "Bus",
    description: "Numbered bus lines",
    fallbackColor: "#0072bb",
    badge: "pill"
  },
  {
    id: "longNumberBus",
    label: "More bus services",
    description: "Lines with 4-digit numbers",
    fallbackColor: "#0072bb",
    badge: "pill"
  },
  {
    id: "night",
    label: "Pleine Lune",
    description: "PL lines: night buses on Thursday to Saturday nights",
    fallbackColor: "#1d1d6b",
    badge: "pill"
  },
  {
    id: "school",
    label: "Junior Direct & school",
    description: "JD and J lines: school-day services",
    fallbackColor: "#f39200",
    badge: "pill"
  },
  {
    id: "replacement",
    label: "Replacement buses",
    description: "BR lines: buses that stand in for a metro or tram during works",
    fallbackColor: "#6b7280",
    badge: "pill"
  },
  {
    id: "rhonexpress",
    label: "Rhônexpress",
    description: "Airport tram (its own fares)",
    fallbackColor: "#e30613",
    badge: "rounded"
  },
  {
    id: "ferry",
    label: "River shuttle",
    description: "Boats on the Saône",
    fallbackColor: "#0091d2",
    badge: "pill"
  },
  {
    id: "other",
    label: "Other lines",
    description: "Lines that fit none of the groups above",
    fallbackColor: "#6b7280",
    badge: "pill"
  }
]

const CATEGORY_BY_ID = new Map(LINE_CATEGORIES.map((category) => [category.id, category]))

export function lineCategory(id: LineCategoryId): LineCategory {
  return CATEGORY_BY_ID.get(id)!
}

/**
 * Lines run with trolleybuses, as listed on Wikipedia's "Trolleybus de Lyon"
 * page, plus the TramBus lines (also trolleybuses). Names that no longer
 * exist simply match nothing.
 */
export const TROLLEYBUS_LINES = new Set(["C1", "C2", "C3", "C4", "C11", "C13", "C14", "C18", "S6"])

/** GTFS route_type values (basic and the extended ones feeds commonly use) */
const ROUTE_TYPE = {
  tram: [0, 900, 901, 902, 903, 904, 905, 906],
  metro: [1, 400, 401, 402, 403, 404, 405],
  ferry: [4, 1000, 1200],
  funicular: [7, 1400],
  trolleybus: [11, 800]
}

export interface ClassifiedLine {
  category: LineCategoryId
  isTrolleybus: boolean
}

export function classifyLine(route: Pick<RouteSummary, "name" | "longName" | "type">) {
  const name = route.name.trim().toUpperCase()
  const longName = (route.longName ?? "").toLowerCase()
  const type = route.type

  const isTrolleybus =
    (type !== null && ROUTE_TYPE.trolleybus.includes(type)) ||
    /^TB\d+/.test(name) ||
    TROLLEYBUS_LINES.has(name)

  const isType = (types: number[]) => type !== null && types.includes(type)
  // Names only decide the mode when the feed doesn't (or matches it): a bus
  // named "T36" stays a bus.
  const railType =
    type === null || isType([...ROUTE_TYPE.metro, ...ROUTE_TYPE.tram, ...ROUTE_TYPE.funicular])

  const category = ((): LineCategoryId => {
    if (isType(ROUTE_TYPE.funicular) || (/^F\d+$/.test(name) && railType)) return "funicular"
    if (name === "RX" || longName.includes("rhônexpress") || longName.includes("rhonexpress")) {
      return "rhonexpress"
    }
    if (isType(ROUTE_TYPE.metro) || (/^[A-D]$/.test(name) && type === null)) return "metro"
    if (/^TB\d+/.test(name)) return "trambus"
    if (isType(ROUTE_TYPE.tram) || (/^T\d+$/.test(name) && type === null)) return "tram"
    if (isType(ROUTE_TYPE.ferry)) return "ferry"
    if (/^PL\d+/.test(name)) return "night"
    if (/^JD?\d+/.test(name)) return "school"
    if (/^BR/.test(name)) return "replacement"
    if (/^C\d+/.test(name)) return "chrono"
    if (isTrolleybus) return "trolleybus"
    if (type === null || type === 3 || (type >= 700 && type < 800)) {
      if (/^\d{4,}/.test(name)) return "longNumberBus"
      if (/^N?\d+[A-Z]*$/.test(name)) return "bus"
    }
    return "other"
  })()

  return { category, isTrolleybus } satisfies ClassifiedLine
}

const collator = new Intl.Collator("fr", { numeric: true, sensitivity: "base" })

export function compareLines(a: RouteSummary, b: RouteSummary) {
  if (a.sortOrder !== null && b.sortOrder !== null && a.sortOrder !== b.sortOrder) {
    return a.sortOrder - b.sortOrder
  }
  return collator.compare(a.name, b.name) || collator.compare(a.routeId, b.routeId)
}

export interface LineGroup {
  category: LineCategory
  lines: RouteSummary[]
}

/**
 * Groups lines by category, in the order of LINE_CATEGORIES. Trolleybus
 * lines are in their own group and in the group their name puts them in
 * (e.g. C13 is in Chrono and Trolleybus).
 */
export function groupLines(routes: RouteSummary[]): LineGroup[] {
  const byCategory = new Map<LineCategoryId, RouteSummary[]>()
  const add = (id: LineCategoryId, route: RouteSummary) => {
    const lines = byCategory.get(id) ?? []
    lines.push(route)
    byCategory.set(id, lines)
  }

  for (const route of routes) {
    const { category, isTrolleybus } = classifyLine(route)
    add(category, route)
    if (isTrolleybus && category !== "trolleybus") {
      add("trolleybus", route)
    }
  }

  return LINE_CATEGORIES.flatMap((category) => {
    const lines = byCategory.get(category.id)
    return lines ? [{ category, lines: lines.sort(compareLines) }] : []
  })
}

function luminance(hex: string) {
  const channels = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255)
  const [r, g, b] = channels.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

function isHexColor(value: string | null | undefined): value is string {
  return !!value && /^[0-9a-f]{6}$/i.test(value)
}

/** Background and text colors of a line's badge, as CSS colors. */
export function lineColors(
  route: Pick<RouteSummary, "color" | "textColor" | "name" | "longName" | "type">
) {
  const background = isHexColor(route.color)
    ? `#${route.color}`
    : lineCategory(classifyLine(route).category).fallbackColor

  let text: string
  if (isHexColor(route.textColor) && route.textColor.toLowerCase() !== route.color?.toLowerCase()) {
    text = `#${route.textColor}`
  } else {
    text = luminance(background.slice(1)) > 0.45 ? "#111111" : "#ffffff"
  }

  return { background, text }
}
