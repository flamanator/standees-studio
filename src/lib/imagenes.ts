import { cajaAlfa, islas } from './mascara'
import { aBlob, lienzo } from './render'

const proxy = (url: string) => `https://wsrv.nl/?url=${encodeURIComponent(url)}`

function intentar(url: string): Promise<HTMLImageElement> {
  return new Promise((ok, mal) => {
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.decoding = 'async'
    img.onload = () => ok(img)
    img.onerror = () => mal(new Error('No se pudo cargar la imagen'))
    img.src = url
  })
}

/**
 * Carga una imagen de forma que se pueda leer en un lienzo. Muchos sitios no
 * permiten lectura entre orígenes; en ese caso se pide a través de un proxy de imágenes.
 */
export async function cargarImagen(url: string): Promise<HTMLImageElement> {
  if (url.startsWith('blob:') || url.startsWith('data:')) return intentar(url)
  try {
    return await intentar(url)
  } catch {
    return intentar(proxy(url))
  }
}

export async function imagenDeBlob(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob)
  try {
    return await intentar(url)
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}

export function aLienzo(img: CanvasImageSource & { width: number; height: number }, maxLado = Infinity) {
  const w0 = 'naturalWidth' in img ? img.naturalWidth : img.width
  const h0 = 'naturalHeight' in img ? img.naturalHeight : img.height
  const f = Math.min(1, maxLado / Math.max(w0, h0))
  const c = lienzo(w0 * f, h0 * f)
  const x = c.getContext('2d')!
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, 0, 0, c.width, c.height)
  return c
}

/** Recorta el lienzo a los píxeles visibles (quita el aire transparente). */
export function recortarAlfa(c: HTMLCanvasElement): HTMLCanvasElement {
  const x = c.getContext('2d', { willReadFrequently: true })!
  const caja = cajaAlfa(x.getImageData(0, 0, c.width, c.height).data, c.width, c.height)
  if (!caja) return c
  const out = lienzo(caja.w, caja.h)
  out.getContext('2d')!.drawImage(c, caja.x, caja.y, caja.w, caja.h, 0, 0, caja.w, caja.h)
  return out
}

export const lienzoABlob = aBlob

/** Altura máxima en cm a la que una foto de `altoPx` se imprime bien (≈200 px por pulgada). */
export const altoImprimibleCm = (altoPx: number) => Math.floor((altoPx / 200) * 2.54)

export function descargar(blob: Blob, nombre: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = nombre
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 4000)
}

/**
 * Parte un recorte de grupo en un lienzo por integrante. Si las personas se tocan
 * (o solo hay una), devuelve el recorte tal cual.
 */
export function separarPersonas(c: HTMLCanvasElement): HTMLCanvasElement[] {
  // La separación se calcula sobre una copia chica: es rápida y no se parte por huecos de 1 px.
  const f = Math.min(1, 700 / Math.max(c.width, c.height))
  const chico = aLienzo(c, 700)
  const rgba = chico.getContext('2d', { willReadFrequently: true })!.getImageData(0, 0, chico.width, chico.height).data
  const m = new Uint8Array(chico.width * chico.height)
  for (let i = 0; i < m.length; i++) m[i] = rgba[i * 4 + 3] > 40 ? 1 : 0
  const r = islas(m, chico.width, chico.height, 0.08)
  if (r.islas.length < 2) return [c]
  return r.islas.map((isla) => {
    const mascara = lienzo(chico.width, chico.height)
    const xm = mascara.getContext('2d')!
    const datos = xm.createImageData(chico.width, chico.height)
    for (let i = 0; i < m.length; i++) if (r.mapa[i] === isla.etiqueta) datos.data[i * 4 + 3] = 255
    xm.putImageData(datos, 0, 0)
    const margen = 3
    const x = Math.max(0, Math.floor((isla.x - margen) / f))
    const y = Math.max(0, Math.floor((isla.y - margen) / f))
    const w = Math.min(c.width - x, Math.ceil((isla.w + margen * 2) / f))
    const h = Math.min(c.height - y, Math.ceil((isla.h + margen * 2) / f))
    const out = lienzo(w, h)
    const xo = out.getContext('2d')!
    xo.drawImage(c, x, y, w, h, 0, 0, w, h)
    // Se conserva solo lo que pertenece a esta persona (la máscara chica, ampliada y suavizada).
    xo.globalCompositeOperation = 'destination-in'
    xo.imageSmoothingQuality = 'high'
    xo.drawImage(mascara, x * f, y * f, w * f, h * f, 0, 0, w, h)
    return recortarAlfa(out)
  })
}

/**
 * Título legible a partir del nombre de un archivo descargado
 * («230709-TWICE-Nayeon-Mina-…-documents-2.jpeg» → «TWICE Nayeon Mina …»).
 */
export function tituloDeArchivo(nombre: string): string {
  const t = nombre
    .replace(/\.\w+$/, '')
    .replace(/\(\d+\)$/, '')
    .replace(/[-_ ]*documents?[-_ ]*\d*$/i, '')
    .replace(/^\d{6,8}[-_ ]*/, '')
    .replace(/[-_]+/g, ' ')
    .trim()
  return /^(kpics )?image$|^img ?\d*$|^\d*$/i.test(t) ? '' : t
}
