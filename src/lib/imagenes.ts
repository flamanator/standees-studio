import { cajaAlfa } from './mascara'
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
