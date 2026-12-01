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
