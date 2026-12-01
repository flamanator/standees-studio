// Colores a partir de la foto recortada, para proponer borde y base sin usar ninguna API.

export function aHex(r: number, g: number, b: number) {
  return '#' + [r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')
}
export function deHex(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}
export function mezclar(a: string, b: string, t: number) {
  const x = deHex(a)
  const y = deHex(b)
  return aHex(x[0] + (y[0] - x[0]) * t, x[1] + (y[1] - x[1]) * t, x[2] + (y[2] - x[2]) * t)
}
export function luminancia(hex: string) {
  const [r, g, b] = deHex(hex)
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255
}
/** Tinta legible sobre un color de fondo. */
export const tintaSobre = (hex: string) => (luminancia(hex) > 0.6 ? '#4a2b4f' : '#ffffff')

/**
 * Devuelve los colores más presentes y vivos de un RGBA (ignora transparencia,
 * casi blancos, casi negros y tonos piel), ya aclarados hacia pastel.
 */
export function paletaDe(rgba: Uint8ClampedArray, maximo = 3): string[] {
  const cubos = new Map<number, { n: number; r: number; g: number; b: number; peso: number }>()
  const paso = Math.max(4, Math.floor(rgba.length / 4 / 20000) * 4)
  for (let i = 0; i < rgba.length; i += paso) {
    if (rgba[i + 3] < 200) continue
    const r = rgba[i]
    const g = rgba[i + 1]
    const b = rgba[i + 2]
    const max = Math.max(r, g, b)
    const min = Math.min(r, g, b)
    const sat = max === 0 ? 0 : (max - min) / max
    if (max < 40 || (min > 225 && sat < 0.1)) continue
    const piel = r > 150 && r > g && g > b && r - b > 25 && r - b < 110 && sat < 0.5
    if (piel) continue
    const clave = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)
    const c = cubos.get(clave) ?? { n: 0, r: 0, g: 0, b: 0, peso: 0 }
    c.n++
    c.r += r
    c.g += g
    c.b += b
    c.peso += 0.25 + sat
    cubos.set(clave, c)
  }
  const orden = [...cubos.values()].sort((a, b) => b.peso - a.peso)
  const elegidos: [number, number, number][] = []
  for (const c of orden) {
    const rgb: [number, number, number] = [c.r / c.n, c.g / c.n, c.b / c.n]
    const lejos = elegidos.every((e) => Math.abs(e[0] - rgb[0]) + Math.abs(e[1] - rgb[1]) + Math.abs(e[2] - rgb[2]) > 110)
    if (lejos) elegidos.push(rgb)
    if (elegidos.length >= maximo) break
  }
  return elegidos.map(([r, g, b]) => mezclar(aHex(r, g, b), '#ffffff', 0.35))
}
