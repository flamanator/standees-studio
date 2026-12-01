// Operaciones sobre máscaras binarias (Uint8Array con 0/1), sin depender del DOM.

/** Caja que encierra los píxeles con alfa mayor al umbral en un RGBA. */
export function cajaAlfa(rgba: Uint8ClampedArray, w: number, h: number, umbral = 24) {
  let x0 = w
  let y0 = h
  let x1 = -1
  let y1 = -1
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (rgba[(y * w + x) * 4 + 3] > umbral) {
        if (x < x0) x0 = x
        if (x > x1) x1 = x
        if (y < y0) y0 = y
        if (y > y1) y1 = y
      }
    }
  }
  if (x1 < 0) return null
  return { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 }
}

export function rect(m: Uint8Array, w: number, h: number, x0: number, y0: number, x1: number, y1: number, v = 1) {
  x0 = Math.max(0, Math.round(x0))
  y0 = Math.max(0, Math.round(y0))
  x1 = Math.min(w, Math.round(x1))
  y1 = Math.min(h, Math.round(y1))
  for (let y = y0; y < y1; y++) m.fill(v, y * w + x0, y * w + x1)
}

export function circulo(m: Uint8Array, w: number, h: number, cx: number, cy: number, r: number, v = 1) {
  const y0 = Math.max(0, Math.floor(cy - r))
  const y1 = Math.min(h - 1, Math.ceil(cy + r))
  for (let y = y0; y <= y1; y++) {
    const dx = Math.sqrt(Math.max(0, r * r - (y - cy) * (y - cy)))
    const a = Math.max(0, Math.round(cx - dx))
    const b = Math.min(w, Math.round(cx + dx))
    if (b > a) m.fill(v, y * w + a, y * w + b)
  }
}

function pasada(src: Float32Array, dst: Float32Array, w: number, h: number, r: number, horizontal: boolean) {
  const n = horizontal ? w : h
  const lineas = horizontal ? h : w
  const paso = horizontal ? 1 : w
  const div = 2 * r + 1
  for (let l = 0; l < lineas; l++) {
    const base = horizontal ? l * w : l
    let suma = 0
    for (let i = -r; i <= r; i++) suma += src[base + Math.min(n - 1, Math.max(0, i)) * paso]
    for (let i = 0; i < n; i++) {
      dst[base + i * paso] = suma / div
      const sale = Math.max(0, i - r)
      const entra = Math.min(n - 1, i + r + 1)
      suma += src[base + entra * paso] - src[base + sale * paso]
    }
  }
}

/**
 * Redondea el contorno: difumina la máscara y la vuelve a cortar al 50 %.
 * Quita picos y entrantes angostos sin cambiar el tamaño general.
 */
export function suavizar(m: Uint8Array, w: number, h: number, radio: number): Uint8Array {
  const r = Math.round(radio)
  if (r < 1) return m
  let a = Float32Array.from(m)
  let b = new Float32Array(m.length)
  for (let i = 0; i < 2; i++) {
    pasada(a, b, w, h, r, true)
    pasada(b, a, w, h, r, false)
  }
  const out = new Uint8Array(m.length)
  for (let i = 0; i < out.length; i++) out[i] = a[i] >= 0.5 ? 1 : 0
  return out
}

/** Rellena los huecos interiores (por ejemplo entre brazo y cuerpo): a mano no se pueden cortar. */
export function rellenarHuecos(m: Uint8Array, w: number, h: number): Uint8Array {
  const fuera = new Uint8Array(m.length)
  const pila: number[] = []
  const probar = (i: number) => {
    if (!m[i] && !fuera[i]) {
      fuera[i] = 1
      pila.push(i)
    }
  }
  for (let x = 0; x < w; x++) {
    probar(x)
    probar((h - 1) * w + x)
  }
  for (let y = 0; y < h; y++) {
    probar(y * w)
    probar(y * w + w - 1)
  }
  while (pila.length) {
    const i = pila.pop()!
    const x = i % w
    if (x > 0) probar(i - 1)
    if (x < w - 1) probar(i + 1)
    if (i >= w) probar(i - w)
    if (i < m.length - w) probar(i + w)
  }
  const out = new Uint8Array(m.length)
  for (let i = 0; i < out.length; i++) out[i] = fuera[i] ? 0 : 1
  return out
}

/** Píxeles de la máscara que tocan el exterior: la línea de corte. */
export function contorno(m: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(m.length)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      if (!m[i]) continue
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1 || !m[i - 1] || !m[i + 1] || !m[i - w] || !m[i + w]) out[i] = 1
    }
  }
  return out
}

/** Extremos horizontales de la máscara dentro de una franja de filas. */
export function extensionX(m: Uint8Array, w: number, y0: number, y1: number) {
  let a = w
  let b = -1
  for (let y = Math.max(0, Math.round(y0)); y < Math.round(y1); y++) {
    for (let x = 0; x < w; x++) {
      if (m[y * w + x]) {
        if (x < a) a = x
        if (x > b) b = x
      }
    }
  }
  return b < 0 ? null : { a, b: b + 1 }
}

/** Cuántos pedazos separados tiene la máscara (1 = una sola pieza). */
export function contarIslas(m: Uint8Array, w: number, h: number): number {
  const visto = new Uint8Array(m.length)
  const pila: number[] = []
  let islas = 0
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || visto[s]) continue
    islas++
    visto[s] = 1
    pila.push(s)
    while (pila.length) {
      const i = pila.pop()!
      const x = i % w
      const vecinos = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]
      for (const v of vecinos) {
        if (v >= 0 && v < m.length && m[v] && !visto[v]) {
          visto[v] = 1
          pila.push(v)
        }
      }
    }
  }
  return islas
}

export interface Isla {
  x: number
  y: number
  w: number
  h: number
  area: number
  /** Número con el que esta isla aparece en el mapa de etiquetas. */
  etiqueta: number
}

/**
 * Separa la máscara en pedazos conectados y devuelve los que pesan al menos
 * `fraccionMinima` del total, de izquierda a derecha. Sirve para sacar a cada
 * integrante de una foto de grupo ya recortada, cuando no se tocan entre sí.
 */
export function islas(m: Uint8Array, w: number, h: number, fraccionMinima = 0.04): { islas: Isla[]; mapa: Int32Array } {
  const mapa = new Int32Array(m.length)
  const todas: Isla[] = []
  const pila: number[] = []
  let total = 0
  for (let s = 0; s < m.length; s++) {
    if (!m[s] || mapa[s]) continue
    const etiqueta = todas.length + 1
    let x0 = w
    let y0 = h
    let x1 = -1
    let y1 = -1
    let area = 0
    mapa[s] = etiqueta
    pila.push(s)
    while (pila.length) {
      const i = pila.pop()!
      const x = i % w
      const y = (i - x) / w
      area++
      if (x < x0) x0 = x
      if (x > x1) x1 = x
      if (y < y0) y0 = y
      if (y > y1) y1 = y
      const vecinos = [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i - w, i + w]
      for (const v of vecinos) {
        if (v >= 0 && v < m.length && m[v] && !mapa[v]) {
          mapa[v] = etiqueta
          pila.push(v)
        }
      }
    }
    total += area
    todas.push({ x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1, area, etiqueta })
  }
  return { islas: todas.filter((i) => i.area >= total * fraccionMinima).sort((a, b) => a.x - b.x), mapa }
}
