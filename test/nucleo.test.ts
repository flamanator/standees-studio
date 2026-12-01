import { describe, expect, it } from 'vitest'
import { acomodar } from '../src/lib/acomodo'
import { evaluarPose, type Punto } from '../src/lib/ai/pose'
import { esUtil, unir } from '../src/lib/buscar'
import { costear } from '../src/lib/costos'
import { cajaAlfa, contorno, rect, rellenarHuecos, suavizar } from '../src/lib/mascara'
import { paletaDe, tintaSobre } from '../src/lib/paleta'
import { AJUSTES_INICIALES, type Candidata, type Diseno } from '../src/lib/types'

describe('máscaras', () => {
  it('encuentra la caja de los píxeles visibles', () => {
    const w = 10
    const h = 8
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (const [x, y] of [[3, 2], [6, 5]]) rgba[(y * w + x) * 4 + 3] = 255
    expect(cajaAlfa(rgba, w, h)).toEqual({ x: 3, y: 2, w: 4, h: 4 })
    expect(cajaAlfa(new Uint8ClampedArray(16), 2, 2)).toBeNull()
  })

  it('rellena huecos interiores y deja libre el exterior', () => {
    const w = 9
    const m = new Uint8Array(w * w)
    rect(m, w, w, 1, 1, 8, 8)
    rect(m, w, w, 3, 3, 6, 6, 0)
    const r = rellenarHuecos(m, w, w)
    expect(r[4 * w + 4]).toBe(1)
    expect(r[0]).toBe(0)
  })

  it('el contorno es solo la orilla', () => {
    const w = 7
    const m = new Uint8Array(w * w)
    rect(m, w, w, 1, 1, 6, 6)
    const c = contorno(m, w, w)
    expect(c[1 * w + 1]).toBe(1)
    expect(c[3 * w + 3]).toBe(0)
    expect(c.reduce((a, b) => a + b, 0)).toBe(16)
  })

  it('suavizar borra picos angostos y conserva el cuerpo', () => {
    const w = 60
    const m = new Uint8Array(w * w)
    rect(m, w, w, 10, 10, 50, 50)
    rect(m, w, w, 29, 2, 30, 10) // pico de 1 px
    const s = suavizar(m, w, w, 3)
    expect(s[5 * w + 29]).toBe(0)
    expect(s[30 * w + 30]).toBe(1)
  })
})

describe('acomodo en hoja', () => {
  it('no encima piezas ni se sale del área útil', () => {
    const piezas = Array.from({ length: 23 }, (_, i) => ({ id: `p${i}`, w: 30 + (i % 5) * 12, h: 60 + (i % 4) * 35 }))
    const { hojas, fuera } = acomodar(piezas, 205.9, 264.4, 3)
    expect(fuera).toHaveLength(0)
    expect(hojas.flat()).toHaveLength(23)
    for (const hoja of hojas) {
      for (const a of hoja) {
        expect(a.x + a.w).toBeLessThanOrEqual(205.9 + 1e-6)
        expect(a.y + a.h).toBeLessThanOrEqual(264.4 + 1e-6)
        for (const b of hoja) {
          if (a === b) continue
          const separadas = a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y
          expect(separadas).toBe(true)
        }
      }
    }
  })

  it('gira lo que solo cabe acostado y reporta lo que no cabe', () => {
    const { hojas, fuera } = acomodar(
      [
        { id: 'ancha', w: 250, h: 100 },
        { id: 'enorme', w: 300, h: 300 },
      ],
      205.9,
      264.4,
      3,
    )
    expect(hojas[0][0]).toMatchObject({ id: 'ancha', girada: true, w: 100, h: 250 })
    expect(fuera.map((f) => f.id)).toEqual(['enorme'])
  })
})

describe('cuerpo completo', () => {
  const pose = (nariz: number, tobillo: number, vis = 0.9): Punto[] => {
    const p: Punto[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }))
    p[0] = { x: 0.5, y: nariz, visibility: 0.9 }
    p[27] = { x: 0.45, y: tobillo, visibility: vis }
    p[28] = { x: 0.55, y: tobillo, visibility: vis }
    return p
  }
  it('acepta de cabeza a pies', () => expect(evaluarPose(pose(0.1, 0.9)).completo).toBe(true))
  it('rechaza si los tobillos no se ven', () => expect(evaluarPose(pose(0.1, 0.9, 0.1)).completo).toBe(false))
  it('rechaza si los pies quedan fuera del cuadro', () => expect(evaluarPose(pose(0.1, 1.05)).completo).toBe(false))
  it('rechaza si no hay persona', () => expect(evaluarPose(undefined).completo).toBe(false))
})

describe('búsqueda', () => {
  const c = (id: string, ancho: number, alto: number, url = id): Candidata => ({ id, ancho, alto, url, miniatura: url, titulo: id, fuente: { origen: 'commons' } })
  it('descarta fotos horizontales o muy chicas', () => {
    expect(esUtil(c('a', 1000, 1600))).toBe(true)
    expect(esUtil(c('b', 1600, 1000))).toBe(false)
    expect(esUtil(c('c', 300, 500))).toBe(false)
  })
  it('intercala fuentes y quita repetidas', () => {
    const r = unir([[c('a1', 1, 2), c('a2', 1, 2)], [c('b1', 1, 2), c('dup', 1, 2, 'a1')]])
    expect(r.map((x) => x.id)).toEqual(['a1', 'b1', 'a2'])
  })
})

describe('costos y colores', () => {
  const d = { producto: 'standee', altoCm: 12, bordeMm: 3 } as Diseno
  it('un standee más grande cuesta más y caben menos por hoja', () => {
    const chico = costear({ ...d, altoCm: 8 }, 0.4, AJUSTES_INICIALES)
    const grande = costear({ ...d, altoCm: 22 }, 0.4, AJUSTES_INICIALES)
    expect(grande.costo).toBeGreaterThan(chico.costo)
    expect(grande.porHoja).toBeLessThan(chico.porHoja)
    expect(chico.sugerido % 5).toBe(0)
  })
  it('saca el color dominante ignorando lo transparente', () => {
    const rgba = new Uint8ClampedArray(400 * 4)
    for (let i = 0; i < 400; i++) rgba.set(i < 300 ? [200, 30, 60, 255] : [0, 0, 255, 0], i * 4)
    const [color] = paletaDe(rgba)
    expect(color).toMatch(/^#[0-9a-f]{6}$/)
    expect(parseInt(color.slice(1, 3), 16)).toBeGreaterThan(parseInt(color.slice(5, 7), 16))
    expect(tintaSobre('#ffffff')).toBe('#4a2b4f')
    expect(tintaSobre('#3a1a5a')).toBe('#ffffff')
  })
})

import { sujetos } from '../src/lib/ai/pose'
import { tituloDeArchivo } from '../src/lib/imagenes'
import { islas } from '../src/lib/mascara'

describe('carga masiva', () => {
  it('separa integrantes que no se tocan y descarta migajas', () => {
    const w = 40
    const h = 20
    const m = new Uint8Array(w * h)
    rect(m, w, h, 22, 2, 30, 18) // persona de la derecha
    rect(m, w, h, 4, 2, 12, 18) // persona de la izquierda
    rect(m, w, h, 36, 0, 37, 1) // mota suelta
    const r = islas(m, w, h, 0.08)
    expect(r.islas.map((i) => [i.x, i.w, i.h])).toEqual([[4, 8, 16], [22, 8, 16]])
    expect(r.mapa[10 * w + 5]).toBe(r.islas[0].etiqueta)
  })
  it('personas pegadas quedan como una sola pieza', () => {
    const w = 30
    const m = new Uint8Array(w * 10)
    rect(m, w, 10, 2, 1, 12, 9)
    rect(m, w, 10, 12, 4, 20, 9)
    expect(islas(m, w, 10).islas).toHaveLength(1)
  })
  it('una persona completa pero chica en el cuadro sí cuenta', () => {
    const p: Punto[] = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }))
    p[0] = { x: 0.5, y: 0.41, visibility: 1 }
    p[27] = p[28] = { x: 0.5, y: 0.79, visibility: 0.9 }
    expect(evaluarPose(p).completo).toBe(true)
  })
  it('ignora a la gente del fondo y las cajas repetidas', () => {
    const r = sujetos(
      [
        { x: 300, y: 100, w: 120, h: 600 },
        { x: 50, y: 120, w: 110, h: 560 },
        { x: 305, y: 104, w: 118, h: 590 }, // la misma persona, detectada dos veces
        { x: 600, y: 300, w: 30, h: 90 }, // alguien al fondo
      ],
      800,
    )
    expect(r.map((c) => c.x)).toEqual([50, 300])
  })
  it('saca un título legible del nombre del archivo', () => {
    expect(tituloDeArchivo('230709-TWICE-Nayeon-Mina-READY-TO-BE-World-Tour-documents-2.jpeg')).toBe('TWICE Nayeon Mina READY TO BE World Tour')
    expect(tituloDeArchivo('kpics-image.webp')).toBe('')
    expect(tituloDeArchivo('IMG_1234.jpg')).toBe('')
  })
})
