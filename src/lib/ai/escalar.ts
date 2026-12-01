// Mejora de resolución ×2 en el dispositivo (ESRGAN ligero sobre TensorFlow.js).
import { lienzo } from '../render'

type Escalador = { upscale: (img: HTMLCanvasElement, o: Record<string, unknown>) => Promise<string> }
let listo: Promise<Escalador> | null = null
function cargar() {
  listo ??= (async () => {
    const [{ default: Upscaler }, { default: x2 }] = await Promise.all([import('upscaler'), import('@upscalerjs/esrgan-slim/2x')])
    const modelo = { ...x2, path: new URL('vendor/esrgan-slim-x2/model.json', document.baseURI).href }
    return new Upscaler({ model: modelo }) as unknown as Escalador
  })()
  listo.catch(() => (listo = null))
  return listo
}

/** Tamaño máximo de entrada: más allá de esto el resultado excede lo útil para una hoja carta. */
export const LADO_MAXIMO_ESCALABLE = 1400

/**
 * Duplica la resolución. Si la imagen tiene transparencia, el color se escala con
 * la red y el canal alfa aparte (suavizado), para no ensuciar el contorno.
 */
export async function escalarX2(origen: HTMLCanvasElement, progreso?: (fraccion: number) => void): Promise<HTMLCanvasElement> {
  const e = await cargar()
  const w = origen.width
  const h = origen.height

  // Fondo gris neutro bajo las zonas transparentes: la red no ve halos.
  const opaco = lienzo(w, h)
  const xo = opaco.getContext('2d')!
  xo.fillStyle = '#808080'
  xo.fillRect(0, 0, w, h)
  xo.drawImage(origen, 0, 0)

  const url = await e.upscale(opaco, { output: 'base64', patchSize: 96, padding: 6, progress: (p: number) => progreso?.(p) })
  const img = new Image()
  img.src = url
  await img.decode()

  const out = lienzo(w * 2, h * 2)
  const x = out.getContext('2d')!
  x.drawImage(img, 0, 0, w * 2, h * 2)
  x.globalCompositeOperation = 'destination-in'
  x.imageSmoothingQuality = 'high'
  x.drawImage(origen, 0, 0, w * 2, h * 2)
  return out
}
