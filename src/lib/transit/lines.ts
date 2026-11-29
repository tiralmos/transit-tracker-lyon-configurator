import type { RouteSummary } from "$lib/api"
import { TCL_PICTOGRAMS, type PictogramKind } from "./tcl-pictograms"

/**
 * How the TCL network groups its lines, as on its network maps (Plan
 * Agglomération Lyonnaise). TCL's own pictograms say which group each line
 * belongs to; for lines without one, the line name and the GTFS route_type
 * decide (TB lines are TramBus, C lines are Chrono). Lines that fit no group
 * are in Extras: they're part of the network, but mostly outside the area a
 * departure board is for.
 */
export type LineCategoryId =
  | "metro"
  | "funicular"
  | "tram"
  | "trambus"
  | "chrono"
  | "bus"
  | "night"
  | "shuttle"
  | "boat"
  | "school"
  | "replacement"
  | "extras"

export interface LineCategory {
  id: LineCategoryId
  label: string
  description: string
  /** Shape of the text badge, for lines without a pictogram */
  badge: "round" | "rounded" | "pill"
  /** Color of a line without a pictogram or a color in the feed */
  fallbackColor: string
  /** How prominent its lines are on the network map: 0 (hidden) to 6 */
  rank: number
  /** Drawn on the network map until turned off in the legend */
  shownByDefault: boolean
  /** Pictogram whose red mode sign stands for the group */
  modeSign: string | null
  /** Text of a plain sign for groups without a pictogram */
  signText?: string
}

export const LINE_CATEGORIES: LineCategory[] = [
  {
    id: "metro",
    label: "Metro",
    description: "Lines A, B, C and D",
    badge: "round",
    fallbackColor: "#e2001a",
    rank: 6,
    shownByDefault: true,
    modeSign: "A"
  },
  {
    id: "funicular",
    label: "Funicular",
    description: "Up to Fourvière and Saint-Just",
    badge: "round",
    fallbackColor: "#992358",
    rank: 5,
    shownByDefault: true,
    modeSign: "F1"
  },
  {
    id: "tram",
    label: "Tram",
    description: "T lines, and Rhônexpress to the airport",
    badge: "rounded",
    fallbackColor: "#004f9f",
    rank: 4,
    shownByDefault: true,
    modeSign: "T1"
  },
  {
    id: "trambus",
    label: "TramBus",
    description: "TB lines",
    badge: "rounded",
    fallbackColor: "#fdc300",
    rank: 4,
    shownByDefault: true,
    modeSign: "TB11"
  },
  {
    id: "chrono",
    label: "Chrono",
    description: "C lines: frequent bus lines",
    badge: "pill",
    fallbackColor: "#e2001a",
    rank: 3,
    shownByDefault: true,
    modeSign: "C1"
  },
  {
    id: "bus",
    label: "Bus",
    description: "Numbered bus lines",
    badge: "pill",
    fallbackColor: "#0072bb",
    rank: 2,
    shownByDefault: true,
    modeSign: "31"
  },
  {
    id: "night",
    label: "Pleine Lune",
    description: "PL lines: night buses at weekends",
    badge: "pill",
    fallbackColor: "#992358",
    rank: 1,
    shownByDefault: false,
    modeSign: "PL1"
  },
  {
    id: "shuttle",
    label: "Shuttles",
    description: "N lines: local shuttles",
    badge: "pill",
    fallbackColor: "#0099bc",
    rank: 1,
    shownByDefault: false,
    modeSign: "N180"
  },
  {
    id: "boat",
    label: "Navigone",
    description: "River shuttle on the Saône",
    badge: "pill",
    fallbackColor: "#00a3a6",
    rank: 2,
    shownByDefault: true,
    modeSign: "NAVI1"
  },
  {
    id: "school",
    label: "Junior Direct",
    description: "JD lines: school buses, on school days",
    badge: "pill",
    fallbackColor: "#17297b",
    rank: 1,
    shownByDefault: false,
    modeSign: "JD300"
  },
  {
    id: "replacement",
    label: "Bus relais",
    description: "BR lines: buses that stand in for a metro or tram during works",
    badge: "pill",
    fallbackColor: "#6b7280",
    rank: 1,
    shownByDefault: false,
    modeSign: null,
    signText: "BR"
  },
  {
    id: "extras",
    label: "Extras",
    description: "Lines that fit no group above, mostly outside the Lyon area",
    badge: "pill",
    fallbackColor: "#6b7280",
    rank: 1,
    shownByDefault: false,
    modeSign: null,
    signText: "+"
  }
]

const CATEGORY_BY_ID = new Map(LINE_CATEGORIES.map((category) => [category.id, category]))

export function lineCategory(id: LineCategoryId): LineCategory {
  return CATEGORY_BY_ID.get(id)!
}

const CATEGORY_OF_PICTOGRAM: Record<PictogramKind, LineCategoryId> = {
  metro: "metro",
  funicular: "funicular",
  tram: "tram",
  trambus: "trambus",
  chrono: "chrono",
  bus: "bus",
  night: "night",
  shuttle: "shuttle",
  boat: "boat",
  school: "school",
  replacement: "replacement",
  extra: "extras"
}

/** GTFS route_type values (basic and the extended ones feeds commonly use) */
const ROUTE_TYPE = {
  tram: [0, 900, 901, 902, 903, 904, 905, 906],
  metro: [1, 400, 401, 402, 403, 404, 405],
  ferry: [4, 1000, 1200],
  funicular: [7, 1400]
}

export interface Pictogram {
  name: string
  /** viewBox width; the height is always 28 */
  width: number
  color: string | null
  text: string | null
  /** Starts with TCL's red mode sign ("M", "T", "BUS"...) */
  modeSign: boolean
}

/** TCL's pictogram for this line, if there is one */
export function linePictogram(route: Pick<RouteSummary, "name">): Pictogram | null {
  const name = route.name.trim()
  const entry = Object.hasOwn(TCL_PICTOGRAMS, name) ? TCL_PICTOGRAMS[name] : undefined
  if (!entry) return null
  const [width, color, text, , modeSign] = entry
  return { name, width, color, text, modeSign }
}

export function classifyLine(route: Pick<RouteSummary, "name" | "longName" | "type">) {
  const name = route.name.trim().toUpperCase()
  const type = route.type
  const isType = (types: number[]) => type !== null && types.includes(type)

  const pictogram = Object.hasOwn(TCL_PICTOGRAMS, route.name.trim())
    ? TCL_PICTOGRAMS[route.name.trim()]
    : undefined
  if (pictogram) {
    return { category: CATEGORY_OF_PICTOGRAM[pictogram[3]] }
  }

  // Names only decide a rail mode when the feed doesn't say otherwise: a
  // bus named "T36" stays a bus
  const railOrUnknown =
    type === null || isType([...ROUTE_TYPE.metro, ...ROUTE_TYPE.tram, ...ROUTE_TYPE.funicular])

  const category = ((): LineCategoryId => {
    if (isType(ROUTE_TYPE.metro) || (/^[A-D]$/.test(name) && type === null)) return "metro"
    if (isType(ROUTE_TYPE.funicular) || (/^F\d+$/.test(name) && railOrUnknown)) {
      return "funicular"
    }
    if (/^TB\d+/.test(name)) return "trambus"
    if (isType(ROUTE_TYPE.tram) || ((/^T\d+$/.test(name) || name === "RX") && type === null)) {
      return "tram"
    }
    if (/^C\d+/.test(name)) return "chrono"
    if (/^PL\d+/.test(name)) return "night"
    if (/^JD\d+/.test(name)) return "school"
    if (/^BR/.test(name)) return "replacement"
    if (/^NAVI/.test(name) || isType(ROUTE_TYPE.ferry)) return "boat"
    if (/^N\d+/.test(name)) return "shuttle"
    if (
      /^\d{1,3}[A-Z]*$/.test(name) &&
      (type === null || type === 3 || type === 11 || (type >= 700 && type < 800))
    ) {
      return "bus"
    }
    return "extras"
  })()

  return { category }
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

/** Groups lines by category, in the order of LINE_CATEGORIES. */
export function groupLines(routes: RouteSummary[]): LineGroup[] {
  const byCategory = new Map<LineCategoryId, RouteSummary[]>()
  for (const route of routes) {
    const { category } = classifyLine(route)
    const lines = byCategory.get(category) ?? []
    lines.push(route)
    byCategory.set(category, lines)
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

/**
 * Background and text colors of a line, as CSS colors: TCL's official
 * colors (from its pictograms) first, then the feed's.
 */
export function lineColors(
  route: Pick<RouteSummary, "color" | "textColor" | "name" | "longName" | "type">
) {
  const pictogram = linePictogram(route)
  if (pictogram?.color && pictogram.text) {
    return { background: `#${pictogram.color}`, text: `#${pictogram.text}` }
  }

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
