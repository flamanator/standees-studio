import { useMemo, useState } from 'react'
import { costear, pesos } from '../lib/costos'
import { borrar, guardar, nuevoId, useAjustes, useTabla } from '../lib/db'
import { descargar, imagenDeBlob } from '../lib/imagenes'
import { aBlob, FUENTE_TITULO, lienzo } from '../lib/render'
import { PRODUCTOS, type Ajustes, type Diseno, type EstadoPedido, type Pedido, type RenglonPedido } from '../lib/types'

type Seccion = 'precios' | 'pedidos' | 'catalogo'
const ESTADOS: EstadoPedido[] = ['cotizado', 'aprobado', 'impreso', 'entregado', 'pagado']

export default function Ventas() {
  const [seccion, setSeccion] = useState<Seccion>('precios')
  const [ajustes] = useAjustes()
  const disenos = useTabla('disenos')
  const recortes = useTabla('recortes')
  const proporcion = useMemo(() => new Map(recortes.map((r) => [r.id, r.ancho / r.alto])), [recortes])
  const precioDe = (d: Diseno) => d.precio || costear(d, proporcion.get(d.recorteId) ?? 0.4, ajustes).sugerido

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>Ventas</h1>
          <p>Precios con tu costo real, pedidos de clientes y un catálogo para compartir.</p>
        </div>
      </header>
      <div className="subpestanas">
        {(
          [
            ['precios', 'Precios'],
            ['pedidos', 'Pedidos'],
            ['catalogo', 'Catálogo'],
          ] as [Seccion, string][]
        ).map(([s, n]) => (
          <button key={s} className="ficha" aria-pressed={seccion === s} onClick={() => setSeccion(s)}>
            {n}
          </button>
        ))}
      </div>
      {disenos.length === 0 && seccion !== 'pedidos' ? (
        <div className="calco vacio">
          <p>Aquí aparecerán tus diseños guardados con su costo y precio sugerido.</p>
        </div>
      ) : seccion === 'precios' ? (
        <Precios disenos={disenos} proporcion={proporcion} ajustes={ajustes} />
      ) : seccion === 'pedidos' ? (
        <Pedidos disenos={disenos} precioDe={precioDe} />
      ) : (
        <Catalogo disenos={disenos} precioDe={precioDe} ajustes={ajustes} />
      )}
    </>
  )
}

function Precios({ disenos, proporcion, ajustes }: { disenos: Diseno[]; proporcion: Map<string, number>; ajustes: Ajustes }) {
  return (
    <section className="calco">
      <h2>Costo y precio por pieza</h2>
      <p className="suave" style={{ marginBottom: 10 }}>
        Costo = papel, tinta y foamicell repartidos entre las piezas que caben en una hoja, más tu tiempo de corte. El sugerido es el costo × {ajustes.multiplicador}; cámbialos en Ajustes.
      </p>
      <div className="tabla-ancha">
        <table>
          <thead>
            <tr>
              <th>Diseño</th>
              <th className="num">Por hoja</th>
              <th className="num">Material</th>
              <th className="num">Corte</th>
              <th className="num">Costo</th>
              <th className="num">Sugerido</th>
              <th className="num">Tu precio</th>
            </tr>
          </thead>
          <tbody>
            {disenos.map((d) => {
              const c = costear(d, proporcion.get(d.recorteId) ?? 0.4, ajustes)
              return (
                <tr key={d.id}>
                  <td>
                    <strong>{d.artista}</strong>
                    <br />
                    <span className="suave">
                      {PRODUCTOS[d.producto].nombre} · {d.altoCm} cm
                    </span>
                  </td>
                  <td className="num">{c.porHoja}</td>
                  <td className="num">{pesos(c.material)}</td>
                  <td className="num">
                    {pesos(c.manoDeObra)}
                    <br />
                    <span className="suave">{Math.round(c.minutos)} min</span>
                  </td>
                  <td className="num">{pesos(c.costo)}</td>
                  <td className="num">
                    <button className="boton chico" onClick={() => void guardar('disenos', { ...d, precio: c.sugerido })} title="Usar este precio">
                      {pesos(c.sugerido)}
                    </button>
                  </td>
                  <td className="num">
                    <input
                      type="number"
                      min={0}
                      step={5}
                      aria-label={`Precio de ${d.artista}`}
                      value={d.precio || ''}
                      placeholder={String(c.sugerido)}
                      onChange={(e) => void guardar('disenos', { ...d, precio: Number(e.target.value) || 0 })}
                      style={{ width: 86, minHeight: 40, padding: '4px 10px', border: '2px solid var(--corte)', borderRadius: 12, textAlign: 'right' }}
                    />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </section>
  )
}

const totalDe = (p: Pedido) => p.renglones.reduce((s, r) => s + r.cantidad * r.precio, 0)

function enlaceWhatsApp(p: Pedido, marca: string) {
  const digitos = p.telefono.replace(/\D/g, '')
  if (digitos.length !== 10) return ''
  const total = totalDe(p)
  const lineas = [
    `Hola ${p.cliente}, te comparto tu pedido ${p.folio}${marca ? ` de ${marca}` : ''}:`,
    ...p.renglones.map((r) => `• ${r.cantidad} × ${r.descripcion}: ${pesos(r.cantidad * r.precio)}`),
    `Total: ${pesos(total)}`,
    `Anticipo: ${pesos(p.anticipo)} · Resta: ${pesos(total - p.anticipo)}`,
    p.entrega ? `Entrega: ${p.entrega}` : '',
  ].filter(Boolean)
  return `https://wa.me/52${digitos}?text=${encodeURIComponent(lineas.join('\n'))}`
}

function Pedidos({ disenos, precioDe }: { disenos: Diseno[]; precioDe: (d: Diseno) => number }) {
  const pedidos = useTabla('pedidos')
  const [ajustes] = useAjustes()
  const [editando, setEditando] = useState<Pedido | null>(null)

  function nuevo() {
    const n = pedidos.reduce((m, p) => Math.max(m, Number(p.folio.replace(/\D/g, '')) || 0), 0) + 1
    setEditando({ id: nuevoId(), folio: `P-${String(n).padStart(3, '0')}`, cliente: '', telefono: '', renglones: [], anticipo: 0, entrega: '', estado: 'cotizado', notas: '', creado: Date.now() })
  }

  if (editando) {
    const p = editando
    const set = (c: Partial<Pedido>) => setEditando({ ...p, ...c })
    const renglon = (i: number, c: Partial<RenglonPedido>) => set({ renglones: p.renglones.map((r, j) => (j === i ? { ...r, ...c } : r)) })
    const total = totalDe(p)
    return (
      <section className="calco columna">
        <h2>Pedido {p.folio}</h2>
        <div className="fila">
          <label className="campo" style={{ flex: '2 1 200px' }}>
            Cliente
            <input value={p.cliente} onChange={(e) => set({ cliente: e.target.value })} />
          </label>
          <label className="campo" style={{ flex: '1 1 160px' }}>
            WhatsApp (10 dígitos)
            <input inputMode="tel" value={p.telefono} onChange={(e) => set({ telefono: e.target.value })} />
          </label>
          <label className="campo" style={{ flex: '1 1 160px' }}>
            Fecha de entrega
            <input type="date" value={p.entrega} onChange={(e) => set({ entrega: e.target.value })} />
          </label>
        </div>
        <div className="tabla-ancha">
          <table>
            <thead>
              <tr>
                <th>Pieza</th>
                <th className="num">Cantidad</th>
                <th className="num">Precio</th>
                <th className="num">Importe</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {p.renglones.map((r, i) => (
                <tr key={i}>
                  <td className="campo">
                    <input aria-label="Descripción" value={r.descripcion} onChange={(e) => renglon(i, { descripcion: e.target.value })} />
                  </td>
                  <td className="num campo" style={{ width: 90 }}>
                    <input aria-label="Cantidad" type="number" min={1} value={r.cantidad} onChange={(e) => renglon(i, { cantidad: Math.max(1, Number(e.target.value) || 1) })} />
                  </td>
                  <td className="num campo" style={{ width: 110 }}>
                    <input aria-label="Precio" type="number" min={0} value={r.precio} onChange={(e) => renglon(i, { precio: Number(e.target.value) || 0 })} />
                  </td>
                  <td className="num">{pesos(r.cantidad * r.precio)}</td>
                  <td>
                    <button className="boton chico plano" onClick={() => set({ renglones: p.renglones.filter((_, j) => j !== i) })}>
                      Quitar
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="fila">
          <label className="campo" style={{ flex: '1 1 220px' }}>
            Agregar un diseño guardado
            <select
              value=""
              onChange={(e) => {
                const d = disenos.find((x) => x.id === e.target.value)
                if (d) set({ renglones: [...p.renglones, { descripcion: `${PRODUCTOS[d.producto].nombre} ${d.artista} ${d.altoCm} cm`, cantidad: 1, precio: precioDe(d) }] })
              }}
            >
              <option value="">Elegir…</option>
              {disenos.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.artista} · {PRODUCTOS[d.producto].nombre} {d.altoCm} cm
                </option>
              ))}
            </select>
          </label>
          <button className="boton chico" style={{ alignSelf: 'end' }} onClick={() => set({ renglones: [...p.renglones, { descripcion: '', cantidad: 1, precio: 0 }] })}>
            Agregar renglón libre
          </button>
        </div>
        <div className="fila">
          <label className="campo" style={{ flex: '1 1 140px' }}>
            Anticipo ($)
            <input type="number" min={0} value={p.anticipo} onChange={(e) => set({ anticipo: Number(e.target.value) || 0 })} />
          </label>
          <button className="boton chico" style={{ alignSelf: 'end' }} onClick={() => set({ anticipo: Math.round(total / 2) })}>
            50 %
          </button>
          <label className="campo" style={{ flex: '1 1 160px' }}>
            Estado
            <select value={p.estado} onChange={(e) => set({ estado: e.target.value as EstadoPedido })}>
              {ESTADOS.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        </div>
        <label className="campo">
          Notas
          <textarea rows={2} value={p.notas} onChange={(e) => set({ notas: e.target.value })} />
        </label>
        <p>
          Total <span className="total">{pesos(total)}</span> · resta {pesos(total - p.anticipo)}
        </p>
        <div className="fila">
          <button
            className="boton principal"
            disabled={!p.cliente.trim() || p.renglones.length === 0}
            onClick={async () => {
              await guardar('pedidos', p)
              setEditando(null)
            }}
          >
            Guardar pedido
          </button>
          <button className="boton" onClick={() => setEditando(null)}>
            Cancelar
          </button>
        </div>
      </section>
    )
  }

  const porCobrar = pedidos.filter((p) => p.estado !== 'pagado' && p.estado !== 'cotizado').reduce((s, p) => s + totalDe(p) - p.anticipo, 0)

  return (
    <section className="calco columna">
      <div className="fila" style={{ justifyContent: 'space-between' }}>
        <h2>Pedidos</h2>
        <button className="boton principal chico" onClick={nuevo}>
          Nuevo pedido
        </button>
      </div>
      {pedidos.length === 0 ? (
        <p className="suave">Sin pedidos todavía. Crea el primero cuando un cliente te confirme.</p>
      ) : (
        <>
          <p>
            Por cobrar: <strong>{pesos(porCobrar)}</strong>
          </p>
          <div className="tabla-ancha">
            <table>
              <thead>
                <tr>
                  <th>Folio</th>
                  <th>Cliente</th>
                  <th>Entrega</th>
                  <th className="num">Total</th>
                  <th className="num">Resta</th>
                  <th>Estado</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {pedidos.map((p) => {
                  const wa = enlaceWhatsApp(p, ajustes.marca)
                  return (
                    <tr key={p.id}>
                      <td>{p.folio}</td>
                      <td>
                        <strong>{p.cliente}</strong>
                        <br />
                        <span className="suave">{p.renglones.reduce((n, r) => n + r.cantidad, 0)} pieza(s)</span>
                      </td>
                      <td>{p.entrega || 'Sin fecha'}</td>
                      <td className="num">{pesos(totalDe(p))}</td>
                      <td className="num">{pesos(totalDe(p) - p.anticipo)}</td>
                      <td>
                        <select aria-label={`Estado de ${p.folio}`} value={p.estado} onChange={(e) => void guardar('pedidos', { ...p, estado: e.target.value as EstadoPedido })}>
                          {ESTADOS.map((s) => (
                            <option key={s}>{s}</option>
                          ))}
                        </select>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        <button className="boton chico" onClick={() => setEditando(p)}>
                          Editar
                        </button>{' '}
                        {wa && (
                          <a className="boton chico menta" href={wa} target="_blank" rel="noreferrer">
                            WhatsApp
                          </a>
                        )}{' '}
                        <button className="boton chico plano" onClick={() => confirm(`¿Borrar el pedido ${p.folio}?`) && void borrar('pedidos', p.id)}>
                          Borrar
                        </button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

/** Dibuja una página de catálogo de 1080 × 1350 px (formato de publicación vertical). */
async function paginaCatalogo(lote: Diseno[], precioDe: (d: Diseno) => number, ajustes: Ajustes, marcaDeAgua: boolean, pagina: number, paginas: number) {
  const W = 1080
  const H = 1350
  const c = lienzo(W, H)
  const x = c.getContext('2d')!
  x.fillStyle = '#fff4f7'
  x.fillRect(0, 0, W, H)
  x.fillStyle = '#4a2b4f'
  x.textAlign = 'center'
  x.font = `58px ${FUENTE_TITULO}`
  x.fillText(ajustes.marca || 'Mini standees', W / 2, 104)
  x.font = '700 28px "Zen Maru Gothic", sans-serif'
  x.fillStyle = '#7d6283'
  x.fillText('Hechos a mano · sobre pedido', W / 2, 150)

  const cols = 2
  const filas = Math.ceil(lote.length / cols)
  const cw = 470
  const chh = Math.min(520, (H - 250) / filas - 24)
  const x0 = (W - cols * cw - 40) / 2
  for (let i = 0; i < lote.length; i++) {
    const d = lote[i]
    const cx = x0 + (i % cols) * (cw + 40)
    const cy = 196 + (H - 250 - filas * (chh + 24)) / 2 + Math.floor(i / cols) * (chh + 24)
    x.fillStyle = '#fff'
    x.beginPath()
    x.roundRect(cx, cy, cw, chh, 32)
    x.fill()
    x.setLineDash([10, 10])
    x.strokeStyle = '#d9b3c6'
    x.lineWidth = 3
    x.beginPath()
    x.roundRect(cx + 12, cy + 12, cw - 24, chh - 24, 22)
    x.stroke()
    x.setLineDash([])
    if (d.miniatura) {
      const img = await imagenDeBlob(d.miniatura)
      const alto = chh - 150
      const f = Math.min((cw - 80) / img.naturalWidth, alto / img.naturalHeight)
      x.drawImage(img, cx + (cw - img.naturalWidth * f) / 2, cy + 30 + (alto - img.naturalHeight * f) / 2, img.naturalWidth * f, img.naturalHeight * f)
    }
    x.fillStyle = '#4a2b4f'
    x.font = `30px ${FUENTE_TITULO}`
    x.fillText(d.artista.slice(0, 22), cx + cw / 2, cy + chh - 86)
    x.font = '700 24px "Zen Maru Gothic", sans-serif'
    x.fillStyle = '#7d6283'
    x.fillText(`${PRODUCTOS[d.producto].nombre} · ${d.altoCm} cm`, cx + cw / 2, cy + chh - 54)
    x.fillStyle = '#e0508a'
    x.font = `30px ${FUENTE_TITULO}`
    x.fillText(pesos(precioDe(d)), cx + cw / 2, cy + chh - 20)
  }
  if (paginas > 1) {
    x.fillStyle = '#7d6283'
    x.font = '700 22px "Zen Maru Gothic", sans-serif'
    x.fillText(`${pagina} / ${paginas}`, W / 2, H - 22)
  }
  if (marcaDeAgua) {
    x.save()
    x.translate(W / 2, H / 2)
    x.rotate(-Math.PI / 6)
    x.font = `44px ${FUENTE_TITULO}`
    x.fillStyle = 'rgba(74,43,79,.12)'
    for (let y = -900; y <= 900; y += 170) for (let k = -1; k <= 1; k++) x.fillText(`MUESTRA · ${ajustes.marca || 'NO COPIAR'}`, k * 760 + ((y / 170) % 2) * 380, y)
    x.restore()
  }
  return c
}

function Catalogo({ disenos, precioDe, ajustes }: { disenos: Diseno[]; precioDe: (d: Diseno) => number; ajustes: Ajustes }) {
  const [elegidos, setElegidos] = useState<Set<string>>(new Set())
  const [marca, setMarca] = useState(true)
  const [ocupado, setOcupado] = useState(false)
  const [aviso, setAviso] = useState('')

  async function generar(compartir: boolean) {
    setOcupado(true)
    setAviso('')
    try {
      const lista = disenos.filter((d) => elegidos.has(d.id))
      const paginas = Math.ceil(lista.length / 4)
      const archivos: File[] = []
      for (let i = 0; i < paginas; i++) {
        const c = await paginaCatalogo(lista.slice(i * 4, i * 4 + 4), precioDe, ajustes, marca, i + 1, paginas)
        archivos.push(new File([await aBlob(c, 'image/png')], `catalogo-${i + 1}.png`, { type: 'image/png' }))
      }
      if (compartir && navigator.canShare?.({ files: archivos })) await navigator.share({ files: archivos, title: ajustes.marca || 'Catálogo de standees' })
      else archivos.forEach((f) => descargar(f, f.name))
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setAviso('No se pudo generar el catálogo.')
    }
    setOcupado(false)
  }

  const alternar = (id: string) => {
    const s = new Set(elegidos)
    s.has(id) ? s.delete(id) : s.add(id)
    setElegidos(s)
  }

  return (
    <section className="calco columna">
      <h2>Catálogo para compartir</h2>
      <p className="suave">Elige los diseños. Se genera una imagen vertical por cada cuatro, lista para WhatsApp o Instagram, con el precio de cada uno.</p>
      <div className="fila">
        <button className="boton chico" onClick={() => setElegidos(new Set(elegidos.size === disenos.length ? [] : disenos.map((d) => d.id)))}>
          {elegidos.size === disenos.length ? 'Quitar todos' : 'Elegir todos'}
        </button>
        <label className="fila" style={{ fontWeight: 700 }}>
          <input type="checkbox" checked={marca} onChange={(e) => setMarca(e.target.checked)} />
          Marca de agua «MUESTRA»
        </label>
      </div>
      <div className="fichas">
        {disenos.map((d) => (
          <button key={d.id} className="ficha" aria-pressed={elegidos.has(d.id)} onClick={() => alternar(d.id)}>
            {d.artista} · {PRODUCTOS[d.producto].nombre} {d.altoCm} cm · {pesos(precioDe(d))}
          </button>
        ))}
      </div>
      {aviso && <p className="aviso error">{aviso}</p>}
      <div className="fila">
        <button className="boton principal" disabled={ocupado || elegidos.size === 0} onClick={() => void generar(true)}>
          {ocupado ? 'Generando…' : 'Compartir catálogo'}
        </button>
        <button className="boton" disabled={ocupado || elegidos.size === 0} onClick={() => void generar(false)}>
          Descargar imágenes
        </button>
      </div>
    </section>
  )
}
