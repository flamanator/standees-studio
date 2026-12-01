// Detector de pose en el dispositivo (MediaPipe): decide si una foto muestra a la persona de cabeza a pies.
import type { PoseLandmarker } from '@mediapipe/tasks-vision'

const MODELO =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/latest/pose_landmarker_lite.task'

let detector: Promise<PoseLandmarker> | null = null
function cargar() {
  detector ??= (async () => {
    const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
    const archivos = await FilesetResolver.forVisionTasks(new URL('vendor/mediapipe', document.baseURI).href)
    return PoseLandmarker.createFromOptions(archivos, {
      baseOptions: { modelAssetPath: MODELO, delegate: 'CPU' },
      runningMode: 'IMAGE',
      numPoses: 1,
    })
  })()
  detector.catch(() => (detector = null))
  return detector
}

export interface Punto {
  x: number
  y: number
  visibility?: number
}

/**
 * Regla de cuerpo completo: se ven la nariz y al menos un tobillo, ninguno pegado
 * al borde, y de cabeza a tobillo la persona ocupa buena parte del alto de la foto.
 */
export function evaluarPose(p: Punto[] | undefined) {
  if (!p || p.length < 29) return { completo: false, cobertura: 0 }
  const visible = (q: Punto) => (q.visibility ?? 0) > 0.5 && q.y > 0.01 && q.y < 0.985 && q.x > 0 && q.x < 1
  const nariz = p[0]
  const tobillos = [p[27], p[28]].filter(visible)
  if (!visible(nariz) || tobillos.length === 0) return { completo: false, cobertura: 0 }
  const pie = Math.max(...tobillos.map((t) => t.y))
  const cobertura = pie - nariz.y
  return { completo: cobertura > 0.4 && nariz.y > 0.03, cobertura }
}

export async function revisarCuerpo(img: HTMLImageElement | HTMLCanvasElement) {
  const d = await cargar()
  const r = d.detect(img)
  return evaluarPose(r.landmarks[0])
}
