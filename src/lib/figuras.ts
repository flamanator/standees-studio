import type { Figura, FormaBase } from './types'

export const FIGURAS: Figura[] = ['corazon', 'estrella', 'brillo', 'flor', 'nota', 'luna', 'lazo', 'rayo', 'corona', 'nube']

function poligonoEstrella(p: Path2D, puntas: number, rInt: number) {
  for (let i = 0; i < puntas * 2; i++) {
    const r = i % 2 ? rInt : 1
    const a = (Math.PI * i) / puntas - Math.PI / 2
    const x = Math.cos(a) * r
    const y = Math.sin(a) * r
    i ? p.lineTo(x, y) : p.moveTo(x, y)
  }
  p.closePath()
}

/** Trazo de cada figura en una caja de −1 a 1. */
export function trazoFigura(f: Figura): Path2D {
  const p = new Path2D()
  switch (f) {
    case 'corazon':
      p.moveTo(0, 0.9)
      p.bezierCurveTo(-1.5, -0.1, -0.75, -1.15, 0, -0.4)
      p.bezierCurveTo(0.75, -1.15, 1.5, -0.1, 0, 0.9)
      break
    case 'estrella':
      poligonoEstrella(p, 5, 0.46)
      break
    case 'brillo':
      p.moveTo(0, -1)
      p.quadraticCurveTo(0.12, -0.12, 1, 0)
      p.quadraticCurveTo(0.12, 0.12, 0, 1)
      p.quadraticCurveTo(-0.12, 0.12, -1, 0)
      p.quadraticCurveTo(-0.12, -0.12, 0, -1)
      break
    case 'flor':
      for (let i = 0; i < 5; i++) {
        const a = (Math.PI * 2 * i) / 5 - Math.PI / 2
        p.moveTo(Math.cos(a) * 0.55 + 0.45, Math.sin(a) * 0.55)
        p.arc(Math.cos(a) * 0.55, Math.sin(a) * 0.55, 0.45, 0, Math.PI * 2)
      }
      p.moveTo(0.4, 0)
      p.arc(0, 0, 0.4, 0, Math.PI * 2)
      break
    case 'nota':
      p.ellipse(-0.35, 0.65, 0.38, 0.28, -0.4, 0, Math.PI * 2)
      p.rect(-0.08, -0.9, 0.16, 1.55)
      p.moveTo(0.08, -0.9)
      p.quadraticCurveTo(0.75, -0.7, 0.7, 0)
      p.quadraticCurveTo(0.5, -0.45, 0.08, -0.5)
      p.closePath()
      break
    case 'luna':
      p.arc(0, 0, 0.95, Math.PI * 0.3, Math.PI * 1.7)
      p.quadraticCurveTo(-0.15, 0, 0.56, 0.77)
      p.closePath()
      break
    case 'lazo':
      p.moveTo(0, 0)
      p.bezierCurveTo(-0.4, -0.9, -1.1, -0.7, -1, 0)
      p.bezierCurveTo(-1.1, 0.7, -0.4, 0.9, 0, 0)
      p.bezierCurveTo(0.4, -0.9, 1.1, -0.7, 1, 0)
      p.bezierCurveTo(1.1, 0.7, 0.4, 0.9, 0, 0)
      p.moveTo(0.24, 0)
      p.arc(0, 0, 0.24, 0, Math.PI * 2)
      break
    case 'rayo':
      p.moveTo(0.25, -1)
      p.lineTo(-0.6, 0.15)
      p.lineTo(-0.05, 0.15)
      p.lineTo(-0.3, 1)
      p.lineTo(0.6, -0.2)
      p.lineTo(0.05, -0.2)
      p.closePath()
      break
    case 'corona':
      p.moveTo(-0.95, 0.65)
      p.lineTo(-1, -0.5)
      p.lineTo(-0.48, 0.05)
      p.lineTo(0, -0.8)
      p.lineTo(0.48, 0.05)
      p.lineTo(1, -0.5)
      p.lineTo(0.95, 0.65)
      p.closePath()
      break
    case 'nube':
      p.arc(-0.45, 0.2, 0.42, 0, Math.PI * 2)
      p.moveTo(0.5, -0.1)
      p.arc(0, -0.1, 0.5, 0, Math.PI * 2)
      p.moveTo(0.9, 0.22)
      p.arc(0.5, 0.22, 0.4, 0, Math.PI * 2)
      p.rect(-0.45, 0.2, 0.95, 0.42)
      break
  }
  return p
}

export function pintarFigura(
  ctx: CanvasRenderingContext2D,
  f: Figura,
  x: number,
  y: number,
  radio: number,
  rot: number,
  color: string,
) {
  ctx.save()
  ctx.translate(x, y)
  ctx.rotate(rot)
  ctx.scale(radio, radio)
  ctx.fillStyle = color
  ctx.fill(trazoFigura(f))
  ctx.restore()
}

export const FORMAS_BASE: FormaBase[] = ['ovalo', 'pastilla', 'nube', 'corazon', 'flor', 'estrella']

/** Contorno de la base en una caja de ancho×alto (px) con origen arriba a la izquierda. */
export function trazoBase(forma: FormaBase, w: number, h: number): Path2D {
  const p = new Path2D()
  const cx = w / 2
  const cy = h / 2
  switch (forma) {
    case 'ovalo':
      p.ellipse(cx, cy, w / 2, h / 2, 0, 0, Math.PI * 2)
      break
    case 'pastilla':
      p.roundRect(0, 0, w, h, h * 0.42)
      break
    case 'nube': {
      // Óvalo con borde festoneado: fácil de cortar y estable.
      const n = 12
      const rx = w / 2 - h * 0.12
      const ry = h / 2 - h * 0.12
      p.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n
        const x = cx + Math.cos(a) * rx
        const y = cy + Math.sin(a) * ry
        p.moveTo(x + h * 0.14, y)
        p.arc(x, y, h * 0.14, 0, Math.PI * 2)
      }
      break
    }
    case 'corazon':
      p.moveTo(cx, h)
      p.bezierCurveTo(-w * 0.25, h * 0.45, w * 0.12, -h * 0.28, cx, h * 0.2)
      p.bezierCurveTo(w * 0.88, -h * 0.28, w * 1.25, h * 0.45, cx, h)
      break
    case 'flor': {
      const n = 8
      const rx = w * 0.36
      const ry = h * 0.3
      p.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2)
      for (let i = 0; i < n; i++) {
        const a = (Math.PI * 2 * i) / n
        const x = cx + Math.cos(a) * rx
        const y = cy + Math.sin(a) * ry
        p.moveTo(x + w * 0.14, y)
        p.ellipse(x, y, w * 0.14, h * 0.2, 0, 0, Math.PI * 2)
      }
      break
    }
    case 'estrella': {
      // Estrella regordeta: puntas redondeadas para que no se doblen.
      const n = 5
      const pts: [number, number][] = []
      for (let i = 0; i < n * 2; i++) {
        const r = i % 2 ? 0.66 : 1
        const a = (Math.PI * i) / n - Math.PI / 2
        pts.push([cx + Math.cos(a) * r * (w / 2), cy + Math.sin(a) * r * (h / 2) + h * 0.03])
      }
      const medio = (a: [number, number], b: [number, number]): [number, number] => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
      let m = medio(pts[pts.length - 1], pts[0])
      p.moveTo(m[0], m[1])
      for (let i = 0; i < pts.length; i++) {
        m = medio(pts[i], pts[(i + 1) % pts.length])
        p.quadraticCurveTo(pts[i][0], pts[i][1], m[0], m[1])
      }
      p.closePath()
      break
    }
  }
  return p
}
