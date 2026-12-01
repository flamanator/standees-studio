import { acomodar, CARTA, type PiezaSuelta } from './acomodo'
import { leer } from './db'
import { imagenDeBlob } from './imagenes'
import { lienzo, piezasDe, type Pieza } from './render'
import type { Ajustes, Diseno, RenglonHoja } from './types'

export const DPI_IMPRESION = 300

export interface PiezaLista extends Pieza {
  id: string
  disenoId: string
}

/** Renderiza todas las piezas de la hoja a la resolución indicada. */
export async function prepararPiezas(hoja: RenglonHoja[], ajustes: Ajustes, dpi: number): Promise<PiezaLista[]> {
  const out: PiezaLista[] = []
  for (const r of hoja) {
    const d = await leer('disenos', r.disenoId)
    if (!d) continue
    const rec = await leer('recortes', d.recorteId)
    if (!rec) continue
    const img = await imagenDeBlob(rec.blob)
    const piezas = piezasDe(d as Diseno, img, dpi, ajustes.foamMm)
    for (let n = 0; n < r.cantidad; n++) {
      piezas.forEach((p, i) => out.push({ ...p, id: `${d.id}-${n}-${i}`, disenoId: d.id }))
    }
  }
  return out
}

export function distribuir(piezas: PiezaLista[], ajustes: Ajustes) {
  // Franja inferior reservada para el pie de página.
  const pie = 5
  const util = { w: CARTA.w - ajustes.margenMm * 2, h: CARTA.h - ajustes.margenMm * 2 - pie }
  const sueltas: PiezaSuelta[] = piezas.map((p) => ({ id: p.id, w: p.anchoMm, h: p.altoMm }))
  return acomodar(sueltas, util.w, util.h, ajustes.separacionMm)
}

export function pintarHoja(
  colocadas: ReturnType<typeof distribuir>['hojas'][number],
  piezas: Map<string, PiezaLista>,
  ajustes: Ajustes,
  dpi: number,
  numero: number,
  total: number,
) {
  const px = (mm: number) => (mm / 25.4) * dpi
  const c = lienzo(px(CARTA.w), px(CARTA.h))
  const x = c.getContext('2d')!
  x.fillStyle = '#fff'
  x.fillRect(0, 0, c.width, c.height)
  x.imageSmoothingQuality = 'high'
  for (const p of colocadas) {
    const pieza = piezas.get(p.id)
    if (!pieza) continue
    const dx = px(ajustes.margenMm + p.x)
    const dy = px(ajustes.margenMm + p.y)
    if (p.girada) {
      x.save()
      x.translate(dx + px(p.w), dy)
      x.rotate(Math.PI / 2)
      x.drawImage(pieza.lienzo, 0, 0, px(p.h), px(p.w))
      x.restore()
    } else {
      x.drawImage(pieza.lienzo, dx, dy, px(p.w), px(p.h))
    }
  }
  x.fillStyle = '#8a7f8f'
  x.font = `${px(2.6)}px "Zen Maru Gothic", sans-serif`
  x.textBaseline = 'bottom'
  const marca = ajustes.marca ? `${ajustes.marca} · ` : ''
  x.fillText(`${marca}Hoja ${numero}/${total} · Imprimir al 100 %, sin ajustar a la página · Carta, papel fotográfico, calidad alta`, px(ajustes.margenMm), px(CARTA.h - ajustes.margenMm))
  return c
}

export async function generarPdf(hoja: RenglonHoja[], ajustes: Ajustes, avance?: (texto: string) => void): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  avance?.('Preparando las piezas a 300 DPI')
  const lista = await prepararPiezas(hoja, ajustes, DPI_IMPRESION)
  const { hojas } = distribuir(lista, ajustes)
  const mapa = new Map(lista.map((p) => [p.id, p]))
  const pdf = new jsPDF({ unit: 'mm', format: 'letter', orientation: 'portrait', compress: true })
  hojas.forEach((h, i) => {
    avance?.(`Armando la hoja ${i + 1} de ${hojas.length}`)
    const c = pintarHoja(h, mapa, ajustes, DPI_IMPRESION, i + 1, hojas.length)
    if (i > 0) pdf.addPage('letter', 'portrait')
    pdf.addImage(c.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, CARTA.w, CARTA.h, undefined, 'FAST')
    c.width = c.height = 0
  })
  return pdf.output('blob')
}
