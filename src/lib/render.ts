import { pintarFigura, trazoBase } from './figuras'
import { circulo, contarIslas, contorno, extensionX, rect, rellenarHuecos, suavizar } from './mascara'
import { deHex } from './paleta'
import type { Diseno, DisenoBase } from './types'

export const FUENTE_TITULO = '"Mochiy Pop One", "Zen Maru Gothic", sans-serif'
const CORTE = [150, 140, 160] as const
const CORTE_CSS = `rgb(${CORTE.join(',')})`

export interface Pieza {
  lienzo: HTMLCanvasElement
  anchoMm: number
  altoMm: number
}
export interface PiezaFigura extends Pieza {
  /** Ancho de la pestaña que entra en la ranura (solo standee). */
  pestanaMm: number
  /** Ancho visible de la figura, para proporcionar la base. */
  figuraMm: number
  /** Caja de la foto dentro del lienzo, en px: sirve para ubicar los adornos al tocar. */
  caja: { x: number; y: number; w: number; h: number }
  /** Adornos que quedaron separados de la figura: se cortarían como piezas aparte. */
  sueltos: number
}

export type Imagen = CanvasImageSource & { width: number; height: number }

export function lienzo(w: number, h: number) {
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(w))
  c.height = Math.max(1, Math.round(h))
  return c
}
const ctxDe = (c: HTMLCanvasElement, leer = false) => c.getContext('2d', { willReadFrequently: leer })!

export function renderFigura(d: Diseno, img: Imagen, dpi: number, foamMm: number): PiezaFigura {
  if (d.producto === 'pin') return renderPin(d, img, dpi)
  const px = (mm: number) => (mm / 25.4) * dpi
  const H = px(d.altoCm * 10)
  const W = (H * img.width) / img.height
  const b = Math.max(1, px(d.bordeMm))

  // Cuánto se salen los adornos de la caja de la figura.
  let izq = 0
  let der = 0
  let arr = 0
  let aba = 0
  for (const a of d.adornos) {
    const r = a.tam * H
    izq = Math.max(izq, r - a.x * W)
    der = Math.max(der, a.x * W + r - W)
    arr = Math.max(arr, r - a.y * H)
    aba = Math.max(aba, a.y * H + r - H)
  }
  const holgura = 3
  const extraArriba = d.producto === 'llavero' ? px(9) : 0
  const extraAbajo = d.producto === 'standee' ? px(foamMm + 1) : d.producto === 'topper' ? px(30) : 0
  // En standee y topper nada puede colgar por debajo de los pies.
  if (d.producto === 'standee' || d.producto === 'topper') aba = 0
  const ox = Math.ceil(izq + b + holgura)
  const oy = Math.ceil(arr + b + holgura + extraArriba)
  const cw = Math.ceil(ox + W + der + b + holgura)
  const ch = Math.ceil(oy + H + aba + b + holgura + extraAbajo)

  // 1. Contenido: foto + adornos.
  const contenido = lienzo(cw, ch)
  const cc = ctxDe(contenido)
  cc.imageSmoothingQuality = 'high'
  cc.drawImage(img, ox, oy, W, H)
  for (const a of d.adornos) pintarFigura(cc, a.figura, ox + a.x * W, oy + a.y * H, a.tam * H, a.rot, a.color)

  // 2. Máscara: el contenido engordado el ancho del borde.
  const sello = lienzo(cw, ch)
  const sc = ctxDe(sello, true)
  const vueltas = 28
  for (let i = 0; i < vueltas; i++) {
    const ang = (Math.PI * 2 * i) / vueltas
    sc.drawImage(contenido, Math.cos(ang) * b, Math.sin(ang) * b)
  }
  sc.drawImage(contenido, 0, 0)
  const alfa = sc.getImageData(0, 0, cw, ch).data
  let m: Uint8Array = new Uint8Array(cw * ch)
  for (let i = 0; i < m.length; i++) m[i] = alfa[i * 4 + 3] > 60 ? 1 : 0

  const pie = oy + H
  let pestanaPx = 0
  let centroPie = ox + W / 2
  const zonaPies = extensionX(m, cw, pie - H * 0.06, pie)
  if (zonaPies) centroPie = (zonaPies.a + zonaPies.b) / 2

  if (d.producto === 'standee') {
    // Zócalo que une los dos pies y pestaña que entra en la ranura de la base.
    const anchoPies = zonaPies ? zonaPies.b - zonaPies.a : W
    pestanaPx = Math.min(Math.max(anchoPies * 0.7, px(14)), px(70), cw - 2 * holgura)
    const medio = Math.max(anchoPies, pestanaPx + 2 * b) / 2
    rect(m, cw, ch, centroPie - medio, pie - b, centroPie + medio, pie + b)
    rect(m, cw, ch, centroPie - pestanaPx / 2, pie, centroPie + pestanaPx / 2, pie + b + px(foamMm + 1))
  } else if (d.producto === 'topper') {
    const anchoPies = zonaPies ? zonaPies.b - zonaPies.a : W
    const medio = Math.max(anchoPies, px(10)) / 2
    rect(m, cw, ch, centroPie - medio, pie - b, centroPie + medio, pie + b)
    rect(m, cw, ch, centroPie - px(5), pie, centroPie + px(5), pie + b + px(30))
  }
  let ojal: { x: number; y: number } | null = null
  if (d.producto === 'llavero') {
    const cima = extensionX(m, cw, oy - b, oy + H * 0.05)
    const cx = cima ? (cima.a + cima.b) / 2 : ox + W / 2
    ojal = { x: cx, y: oy - b - px(2) }
    circulo(m, cw, ch, ojal.x, ojal.y, px(4.5))
    rect(m, cw, ch, cx - px(3.5), ojal.y, cx + px(3.5), oy)
  }

  m = suavizar(m, cw, ch, d.suavizado * b * 0.9)
  m = rellenarHuecos(m, cw, ch)
  const linea = contorno(m, cw, ch)

  // 3. Pintar: borde de color, línea de corte, y encima el contenido.
  const salida = lienzo(cw, ch)
  const so = ctxDe(salida)
  const datos = so.createImageData(cw, ch)
  const c1 = deHex(d.colorBorde)
  const c2 = deHex(d.colorBorde2)
  for (let y = 0; y < ch; y++) {
    const t = Math.min(1, Math.max(0, (y - (oy - b)) / (H + 2 * b)))
    const r = c1[0] + (c2[0] - c1[0]) * t
    const g = c1[1] + (c2[1] - c1[1]) * t
    const bl = c1[2] + (c2[2] - c1[2]) * t
    for (let x = 0; x < cw; x++) {
      const i = y * cw + x
      if (!m[i]) continue
      const o = i * 4
      datos.data[o] = r
      datos.data[o + 1] = g
      datos.data[o + 2] = bl
      datos.data[o + 3] = 255
    }
  }
  // Línea de corte de ~0.25 mm: engordamos el contorno de 1 px según la resolución.
  const grosor = Math.max(1, Math.round(px(0.3)))
  for (let y = 0; y < ch; y++) {
    for (let x = 0; x < cw; x++) {
      if (!linea[y * cw + x]) continue
      for (let dy = 0; dy < grosor; dy++) {
        for (let dx = 0; dx < grosor; dx++) {
          const xx = x + dx
          const yy = y + dy
          if (xx >= cw || yy >= ch || !m[yy * cw + xx]) continue
          const o = (yy * cw + xx) * 4
          datos.data[o] = CORTE[0]
          datos.data[o + 1] = CORTE[1]
          datos.data[o + 2] = CORTE[2]
          datos.data[o + 3] = 255
        }
      }
    }
  }
  so.putImageData(datos, 0, 0)
  so.drawImage(contenido, 0, 0)
  if (ojal) {
    so.beginPath()
    so.arc(ojal.x, ojal.y, px(2), 0, Math.PI * 2)
    so.fillStyle = '#fff'
    so.fill()
    so.lineWidth = grosor
    so.strokeStyle = CORTE_CSS
    so.stroke()
  }
  if (d.producto === 'standee') {
    // Marca hasta dónde entra la pestaña en la base.
    so.setLineDash([px(1), px(1)])
    so.lineWidth = grosor
    so.strokeStyle = CORTE_CSS
    so.beginPath()
    so.moveTo(centroPie - pestanaPx / 2, pie + b)
    so.lineTo(centroPie + pestanaPx / 2, pie + b)
    so.stroke()
    so.setLineDash([])
  }
  const mm = (p: number) => (p / dpi) * 25.4
  return { lienzo: salida, anchoMm: mm(cw), altoMm: mm(ch), pestanaMm: mm(pestanaPx), figuraMm: mm(W), caja: { x: ox, y: oy, w: W, h: H }, sueltos: contarIslas(m, cw, ch) - 1 }
}

function renderPin(d: Diseno, img: Imagen, dpi: number): PiezaFigura {
  const px = (mm: number) => (mm / 25.4) * dpi
  const D = px(d.altoCm * 10)
  const sangrado = px(4)
  const lado = Math.ceil(D + 2 * sangrado + 4)
  const c = lienzo(lado, lado)
  const x = ctxDe(c)
  const cx = lado / 2
  const g = x.createLinearGradient(0, 0, 0, lado)
  g.addColorStop(0, d.colorBorde)
  g.addColorStop(1, d.colorBorde2)
  x.save()
  x.beginPath()
  x.arc(cx, cx, D / 2 + sangrado, 0, Math.PI * 2)
  x.clip()
  x.fillStyle = g
  x.fillRect(0, 0, lado, lado)
  // Medio cuerpo: la figura ocupa el ancho del pin y se alinea desde la cabeza.
  const w = D * 0.92
  const h = (w * img.height) / img.width
  x.imageSmoothingQuality = 'high'
  x.drawImage(img, cx - w / 2, cx - D / 2 + D * 0.08, w, h)
  for (const a of d.adornos) pintarFigura(x, a.figura, cx - D / 2 + a.x * D, cx - D / 2 + a.y * D, a.tam * D, a.rot, a.color)
  x.restore()
  const grosor = Math.max(1, Math.round(px(0.3)))
  x.lineWidth = grosor
  x.strokeStyle = CORTE_CSS
  x.beginPath()
  x.arc(cx, cx, D / 2 + sangrado - grosor / 2, 0, Math.PI * 2)
  x.stroke()
  x.setLineDash([px(1), px(1.2)])
  x.strokeStyle = 'rgba(255,255,255,.85)'
  x.beginPath()
  x.arc(cx, cx, D / 2, 0, Math.PI * 2)
  x.stroke()
  const mm = (p: number) => (p / dpi) * 25.4
  return { lienzo: c, anchoMm: mm(lado), altoMm: mm(lado), pestanaMm: 0, figuraMm: mm(D), caja: { x: cx - D / 2, y: cx - D / 2, w: D, h: D }, sueltos: 0 }
}

/** Medidas de la base según la figura que va a sostener. */
export function medidasBase(pestanaMm: number, figuraMm: number) {
  const ancho = Math.min(110, Math.max(42, pestanaMm + 26, figuraMm * 0.85))
  const fondo = Math.min(50, Math.max(30, ancho * 0.55))
  return { ancho, fondo }
}

function semilla(texto: string) {
  let s = 2166136261
  for (let i = 0; i < texto.length; i++) s = Math.imul(s ^ texto.charCodeAt(i), 16777619)
  return () => {
    s = Math.imul(s ^ (s >>> 15), 2246822507)
    s = Math.imul(s ^ (s >>> 13), 3266489909)
    return ((s ^= s >>> 16) >>> 0) / 4294967296
  }
}

export function renderBase(base: DisenoBase, pestanaMm: number, figuraMm: number, foamMm: number, dpi: number): Pieza {
  const px = (mm: number) => (mm / 25.4) * dpi
  const { ancho, fondo } = medidasBase(pestanaMm, figuraMm)
  const pad = Math.ceil(px(0.6)) + 1
  const w = px(ancho)
  const h = px(fondo)
  const c = lienzo(w + pad * 2, h + pad * 2)
  const x = ctxDe(c)
  x.translate(pad, pad)
  const forma = trazoBase(base.forma, w, h)
  const grosor = Math.max(1, Math.round(px(0.3)))

  x.save()
  x.clip(forma)
  const g = x.createLinearGradient(0, 0, w, h)
  g.addColorStop(0, base.color)
  g.addColorStop(1, base.color2)
  x.fillStyle = g
  x.fillRect(-pad, -pad, w + pad * 2, h + pad * 2)

  // Ranura: un poco atrás del centro para que la figura no se vaya de frente.
  const rw = px(pestanaMm + 0.6)
  const rh = px(foamMm)
  const rx = w / 2 - rw / 2
  const ry = h * 0.36 - rh / 2
  const conTexto = base.texto.trim().length > 0
  const yTexto = h * 0.7

  const azar = semilla(base.texto + base.motivo + base.forma)
  const r = h * 0.075
  let puestos = 0
  for (let i = 0; i < 90 && puestos < 14; i++) {
    const mx = azar() * w
    const my = azar() * h
    const giro = (azar() - 0.5) * 0.9
    const escala = 0.7 + azar() * 0.8
    const enRanura = mx > rx - r * 2 && mx < rx + rw + r * 2 && my > ry - r * 2 && my < ry + rh + r * 2
    const enTexto = conTexto && Math.abs(my - yTexto) < h * 0.17 && Math.abs(mx - w / 2) < w * 0.36
    if (enRanura || enTexto) continue
    x.globalAlpha = 0.55
    pintarFigura(x, base.motivo, mx, my, r * escala, giro, '#ffffff')
    puestos++
  }
  x.globalAlpha = 1
  x.restore()

  x.lineWidth = grosor
  x.strokeStyle = CORTE_CSS
  x.stroke(forma)

  x.fillStyle = '#fff'
  x.fillRect(rx, ry, rw, rh)
  x.strokeRect(rx, ry, rw, rh)

  if (conTexto) {
    let tam = h * 0.2
    x.font = `${tam}px ${FUENTE_TITULO}`
    const limite = w * 0.66
    const medido = x.measureText(base.texto).width
    if (medido > limite) tam *= limite / medido
    x.font = `${tam}px ${FUENTE_TITULO}`
    x.textAlign = 'center'
    x.textBaseline = 'middle'
    x.lineJoin = 'round'
    x.lineWidth = tam * 0.22
    x.strokeStyle = base.colorTexto === '#ffffff' ? 'rgba(74,43,79,.55)' : 'rgba(255,255,255,.9)'
    x.strokeText(base.texto, w / 2, yTexto)
    x.fillStyle = base.colorTexto
    x.fillText(base.texto, w / 2, yTexto)
  }
  const mm = (p: number) => (p / dpi) * 25.4
  return { lienzo: c, anchoMm: mm(c.width), altoMm: mm(c.height) }
}

/** Todas las piezas imprimibles de un diseño (la figura y, en standees, su base). */
export function piezasDe(d: Diseno, img: Imagen, dpi: number, foamMm: number): Pieza[] {
  const figura = renderFigura(d, img, dpi, foamMm)
  if (d.producto !== 'standee') return [figura]
  return [figura, renderBase(d.base, figura.pestanaMm, figura.figuraMm, foamMm, dpi)]
}

/** Vista armada para la pantalla: la figura parada sobre su base. */
export function vistaArmada(d: Diseno, img: Imagen, altoPx: number, foamMm: number): { lienzo: HTMLCanvasElement; caja: PiezaFigura['caja']; sueltos: number } {
  const mmTotales = d.altoCm * 10 + d.bordeMm * 2 + 30
  const dpi = Math.max(30, (altoPx / mmTotales) * 25.4)
  const figura = renderFigura(d, img, dpi, foamMm)
  if (d.producto !== 'standee') return { lienzo: figura.lienzo, caja: figura.caja, sueltos: figura.sueltos }
  const base = renderBase(d.base, figura.pestanaMm, figura.figuraMm, foamMm, dpi)
  const px = (mm: number) => (mm / 25.4) * dpi
  // La base se ve en perspectiva: aplastada, con la figura saliendo de la ranura.
  const aplastado = 0.5
  const bh = base.lienzo.height * aplastado
  const w = Math.max(figura.lienzo.width, base.lienzo.width)
  const hundido = px(foamMm + 1)
  const yBase = figura.lienzo.height - hundido - bh * 0.36
  const c = lienzo(w, yBase + bh + 2)
  const x = ctxDe(c)
  x.drawImage(base.lienzo, (w - base.lienzo.width) / 2, yBase, base.lienzo.width, bh)
  x.drawImage(
    figura.lienzo,
    0,
    0,
    figura.lienzo.width,
    figura.lienzo.height - hundido,
    (w - figura.lienzo.width) / 2,
    0,
    figura.lienzo.width,
    figura.lienzo.height - hundido,
  )
  return { lienzo: c, caja: { ...figura.caja, x: figura.caja.x + (w - figura.lienzo.width) / 2 }, sueltos: figura.sueltos }
}

export function aBlob(c: HTMLCanvasElement, tipo = 'image/png', calidad?: number): Promise<Blob> {
  return new Promise((ok, mal) => c.toBlob((b) => (b ? ok(b) : mal(new Error('No se pudo exportar la imagen'))), tipo, calidad))
}
