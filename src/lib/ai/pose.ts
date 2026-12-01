// Detección de cuerpo completo en el dispositivo (MediaPipe).
// 1) Un detector de objetos ubica a cada persona de la foto.
// 2) A cada persona se le revisa la pose por separado: ¿se ve de la cabeza a los pies?
// Revisar persona por persona es lo que permite acertar en fotos de grupo y en tomas abiertas.
import type { ObjectDetector, PoseLandmarker } from '@mediapipe/tasks-vision'

const BASE = 'https://storage.googleapis.com/mediapipe-models'
const MODELO_POSE = `${BASE}/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task`
const MODELO_PERSONAS = `${BASE}/object_detector/efficientdet_lite2/float16/latest/efficientdet_lite2.tflite`

let modelos: Promise<{ pose: PoseLandmarker; personas: ObjectDetector }> | null = null
function cargar() {
  modelos ??= (async () => {
    const { FilesetResolver, PoseLandmarker, ObjectDetector } = await import('@mediapipe/tasks-vision')
    const archivos = await FilesetResolver.forVisionTasks(new URL('vendor/mediapipe', document.baseURI).href)
    const [pose, personas] = await Promise.all([
      PoseLandmarker.createFromOptions(archivos, {
        baseOptions: { modelAssetPath: MODELO_POSE, delegate: 'CPU' },
        runningMode: 'IMAGE',
        numPoses: 1,
        minPoseDetectionConfidence: 0.3,
        minPosePresenceConfidence: 0.3,
      }),
      ObjectDetector.createFromOptions(archivos, {
        baseOptions: { modelAssetPath: MODELO_PERSONAS, delegate: 'CPU' },
        runningMode: 'IMAGE',
        categoryAllowlist: ['person'],
        scoreThreshold: 0.35,
        maxResults: 12,
      }),
    ])
    return { pose, personas }
  })()
  modelos.catch(() => (modelos = null))
  return modelos
}

export interface Punto {
  x: number
  y: number
  visibility?: number
}

/**
 * Regla de cuerpo completo para una persona: se ven la nariz y al menos un tobillo,
 * y ninguno está pegado al borde (pegado al borde = cortado por el encuadre).
 */
export function evaluarPose(p: Punto[] | undefined) {
  if (!p || p.length < 29) return { completo: false, cobertura: 0 }
  const visible = (q: Punto) => (q.visibility ?? 0) > 0.5 && q.y > 0.01 && q.y < 0.985 && q.x > 0 && q.x < 1
  const nariz = p[0]
  const tobillos = [p[27], p[28]].filter(visible)
  if (!visible(nariz) || tobillos.length === 0) return { completo: false, cobertura: 0 }
  const cobertura = Math.max(...tobillos.map((t) => t.y)) - nariz.y
  // Los pies deben quedar claramente debajo de la cabeza (descarta poses mal detectadas).
  return { completo: cobertura > 0.15, cobertura }
}

export interface Caja {
  x: number
  y: number
  w: number
  h: number
}

/**
 * Personas que cuentan como sujeto de la foto: se descartan las muy chicas respecto a la más
 * alta (gente al fondo) y las cajas casi idénticas a otra ya aceptada.
 */
export function sujetos(cajas: Caja[], altoImagen: number): Caja[] {
  const mayor = Math.max(0, ...cajas.map((c) => c.h))
  const out: Caja[] = []
  for (const c of [...cajas].sort((a, b) => b.h - a.h)) {
    if (c.h < mayor * 0.45 || c.h < altoImagen * 0.12) continue
    const repetida = out.some((o) => {
      const ix = Math.max(0, Math.min(o.x + o.w, c.x + c.w) - Math.max(o.x, c.x))
      const iy = Math.max(0, Math.min(o.y + o.h, c.y + c.h) - Math.max(o.y, c.y))
      return (ix * iy) / (c.w * c.h) > 0.8
    })
    if (!repetida) out.push(c)
  }
  return out.sort((a, b) => a.x - b.x)
}

export interface Conteo {
  /** Personas que son sujeto de la foto. */
  personas: number
  /** Cuántas de ellas se ven de cabeza a pies. */
  completas: number
}

type Fuente = HTMLImageElement | HTMLCanvasElement

/** Cuenta personas y cuántas salen de cuerpo completo (fotos de grupo incluidas). */
export async function contarCuerpos(img: Fuente): Promise<Conteo> {
  const { pose, personas } = await cargar()
  const W = 'naturalWidth' in img ? img.naturalWidth : img.width
  const H = 'naturalHeight' in img ? img.naturalHeight : img.height
  const cajas = personas
    .detect(img)
    .detections.map((d) => d.boundingBox)
    .filter((b): b is NonNullable<typeof b> => !!b)
    .map((b) => ({ x: b.originX, y: b.originY, w: b.width, h: b.height }))
  const lista = sujetos(cajas, H)
  // Sin detecciones se revisa la foto entera: el detector de objetos falla con poses poco comunes.
  if (lista.length === 0) {
    const completo = evaluarPose(pose.detect(img).landmarks[0]).completo
    return { personas: completo ? 1 : 0, completas: completo ? 1 : 0 }
  }
  let completas = 0
  const recorte = document.createElement('canvas')
  const ctx = recorte.getContext('2d')!
  for (const c of lista) {
    // Un poco de aire alrededor: si la persona está cortada por el borde de la foto, el
    // recorte termina en ese borde y los pies no aparecen.
    const m = c.h * 0.08
    const x = Math.max(0, c.x - m)
    const y = Math.max(0, c.y - m)
    const w = Math.min(W, c.x + c.w + m) - x
    const h = Math.min(H, c.y + c.h + m) - y
    recorte.width = Math.max(1, Math.round(w))
    recorte.height = Math.max(1, Math.round(h))
    ctx.drawImage(img, x, y, w, h, 0, 0, recorte.width, recorte.height)
    if (evaluarPose(pose.detect(recorte).landmarks[0]).completo) completas++
  }
  return { personas: lista.length, completas }
}

export async function revisarCuerpo(img: Fuente) {
  const c = await contarCuerpos(img)
  return { completo: c.completas > 0, cobertura: c.completas / Math.max(1, c.personas) }
}
