import type { AlertLevel } from "$lib/api"

/** Map images drawn on a canvas, at pixel ratio 2 */
export const ICON_PIXEL_RATIO = 2

export const ALERT_COLORS: Record<AlertLevel, string> = {
  severe: "#dc2626",
  warning: "#f59e0b",
  info: "#0284c7"
}

/** Vélo'v's red */
export const BIKE_COLOR = "#e4002b"

export function alertImageId(level: AlertLevel) {
  return `alert-${level}`
}

function canvas(width: number, height: number) {
  const element = document.createElement("canvas")
  element.width = width * ICON_PIXEL_RATIO
  element.height = height * ICON_PIXEL_RATIO
  const context = element.getContext("2d")
  if (!context) return null
  context.scale(ICON_PIXEL_RATIO, ICON_PIXEL_RATIO)
  return { element, context }
}

function imageData(target: { element: HTMLCanvasElement; context: CanvasRenderingContext2D }) {
  return target.context.getImageData(0, 0, target.element.width, target.element.height)
}

/** A warning sign: a rounded triangle with "!" (an "i" in a circle for info) */
export function alertImage(level: AlertLevel): ImageData | null {
  const target = canvas(20, 20)
  if (!target) return null
  const { context } = target
  const color = ALERT_COLORS[level]

  context.lineJoin = "round"
  context.lineWidth = 2
  context.strokeStyle = "#ffffff"
  context.fillStyle = color
  if (level === "info") {
    context.beginPath()
    context.arc(10, 10, 8, 0, Math.PI * 2)
    context.fill()
    context.stroke()
  } else {
    context.beginPath()
    context.moveTo(10, 1.8)
    context.lineTo(18.6, 17)
    context.lineTo(1.4, 17)
    context.closePath()
    context.stroke()
    context.fill()
  }

  context.fillStyle = level === "warning" ? "#1d1d1b" : "#ffffff"
  context.font = "bold 11px system-ui, sans-serif"
  context.textAlign = "center"
  context.textBaseline = "middle"
  context.fillText(level === "info" ? "i" : "!", 10, level === "info" ? 10.5 : 11.6)
  return imageData(target)
}

/** A Vélo'v station: a red disc with a white bicycle */
export function bikeStationImage(): ImageData | null {
  const target = canvas(22, 22)
  if (!target) return null
  const { context } = target

  context.fillStyle = BIKE_COLOR
  context.strokeStyle = "#ffffff"
  context.lineWidth = 1.6
  context.beginPath()
  context.arc(11, 11, 9.6, 0, Math.PI * 2)
  context.fill()
  context.stroke()

  // Wheels, frame, seat and handlebar
  context.lineWidth = 1.4
  context.lineCap = "round"
  context.lineJoin = "round"
  context.beginPath()
  context.arc(6.6, 13.2, 2.7, 0, Math.PI * 2)
  context.moveTo(18.1, 13.2)
  context.arc(15.4, 13.2, 2.7, 0, Math.PI * 2)
  context.moveTo(6.6, 13.2)
  context.lineTo(9.6, 8.6)
  context.lineTo(14, 8.6)
  context.lineTo(11, 13.2)
  context.lineTo(6.6, 13.2)
  context.moveTo(11, 13.2)
  context.lineTo(9, 7.2)
  context.moveTo(8, 7.2)
  context.lineTo(10.4, 7.2)
  context.moveTo(15.4, 13.2)
  context.lineTo(13.4, 6.6)
  context.lineTo(15.2, 6.6)
  context.stroke()
  return imageData(target)
}
