// Acomodo de piezas en hojas (algoritmo de repisas). Todas las medidas en mm.

export interface PiezaSuelta {
  id: string
  w: number
  h: number
}
export interface Colocada extends PiezaSuelta {
  x: number
  y: number
  /** La pieza se imprime girada 90°; w y h ya son las medidas giradas. */
  girada: boolean
}
interface Repisa {
  y: number
  alto: number
  usado: number
}
interface Hoja {
  repisas: Repisa[]
  piezas: Colocada[]
}

export function acomodar(piezas: PiezaSuelta[], anchoUtil: number, altoUtil: number, separacion: number) {
  const hojas: Hoja[] = []
  const fuera: PiezaSuelta[] = []
  const cabe = (w: number, h: number) => w <= anchoUtil && h <= altoUtil

  const orden = piezas
    .map((p) => {
      // De pie si cabe; acostada solo cuando no hay de otra.
      if (cabe(p.w, p.h)) return { ...p, girada: false }
      if (cabe(p.h, p.w)) return { ...p, w: p.h, h: p.w, girada: true }
      return null
    })
    .filter((p, i): p is PiezaSuelta & { girada: boolean } => {
      if (!p) fuera.push(piezas[i])
      return !!p
    })
    .sort((a, b) => b.h - a.h)

  for (const p of orden) {
    let puesta = false
    for (const hoja of hojas) {
      for (const r of hoja.repisas) {
        if (p.h <= r.alto && r.usado + p.w <= anchoUtil) {
          hoja.piezas.push({ ...p, x: r.usado, y: r.y })
          r.usado += p.w + separacion
          puesta = true
          break
        }
      }
      if (puesta) break
      const ultima = hoja.repisas[hoja.repisas.length - 1]
      const y = ultima.y + ultima.alto + separacion
      if (y + p.h <= altoUtil) {
        hoja.repisas.push({ y, alto: p.h, usado: p.w + separacion })
        hoja.piezas.push({ ...p, x: 0, y })
        puesta = true
        break
      }
    }
    if (!puesta) {
      hojas.push({ repisas: [{ y: 0, alto: p.h, usado: p.w + separacion }], piezas: [{ ...p, x: 0, y: 0 }] })
    }
  }
  return { hojas: hojas.map((h) => h.piezas), fuera }
}

export const CARTA = { w: 215.9, h: 279.4 }
