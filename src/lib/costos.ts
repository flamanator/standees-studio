import { CARTA } from './acomodo'
import { medidasBase } from './render'
import type { Ajustes, Diseno, Producto } from './types'

const MINUTOS: Record<Producto, number> = { standee: 7, sticker: 2, llavero: 4, pin: 2, topper: 4 }
const USA_FOAM: Record<Producto, boolean> = { standee: true, sticker: false, llavero: true, pin: false, topper: true }

/** Medidas aproximadas (mm) de lo que ocupa un diseño en la hoja, sin tener que dibujarlo. */
export function areaDe(d: Diseno, proporcion: number, a: Ajustes) {
  const alto = d.altoCm * 10
  if (d.producto === 'pin') return (alto + 8) ** 2
  const ancho = alto * proporcion + d.bordeMm * 2
  let area = ancho * (alto + d.bordeMm * 2 + (d.producto === 'standee' ? a.foamMm + 1 : d.producto === 'topper' ? 30 : 0))
  if (d.producto === 'standee') {
    const b = medidasBase(Math.min(70, Math.max(14, ancho * 0.5)), alto * proporcion)
    area += b.ancho * b.fondo
  }
  return area
}

export function costear(d: Diseno, proporcion: number, a: Ajustes) {
  const util = (CARTA.w - a.margenMm * 2) * (CARTA.h - a.margenMm * 2) * 0.78
  const fraccion = Math.min(1, areaDe(d, proporcion, a) / util)
  const porHoja = Math.max(1, Math.floor(1 / fraccion))
  const material = (a.costoPapel + a.costoTinta + (USA_FOAM[d.producto] ? a.costoFoam : 0)) / porHoja
  const minutos = MINUTOS[d.producto] * Math.max(0.6, d.altoCm / 12)
  const manoDeObra = (minutos / 60) * a.costoHora
  const costo = material + manoDeObra
  // Precio sugerido redondeado a múltiplos de 5.
  const sugerido = Math.max(5, Math.ceil((costo * a.multiplicador) / 5) * 5)
  return { porHoja, material, minutos, manoDeObra, costo, sugerido }
}

export const pesos = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN', maximumFractionDigits: n % 1 ? 2 : 0 })
