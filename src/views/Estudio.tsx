import { useEffect, useRef, useState } from 'react'
import type { Trabajo, Vista } from '../App'
import { disenarBase, mensajeDeError } from '../lib/ai/claude'
import { escalarX2, LADO_MAXIMO_ESCALABLE } from '../lib/ai/escalar'
import { quitarFondo } from '../lib/ai/fondo'
import { agregarAHoja, guardar, leer, leerAjustes, nuevoId, useAjustes } from '../lib/db'
import { FIGURAS, FORMAS_BASE, trazoFigura } from '../lib/figuras'
import { aLienzo, cargarImagen, imagenDeBlob, lienzoABlob, recortarAlfa } from '../lib/imagenes'
import { mezclar, paletaDe, tintaSobre } from '../lib/paleta'
import { vistaArmada } from '../lib/render'
import { PRODUCTOS, type Candidata, type Diseno, type DisenoBase, type Figura, type Producto, type Recorte } from '../lib/types'

interface Props {
  trabajo: Trabajo
  abrir: (t: Trabajo) => void
  ir: (v: Vista) => void
}

export default function Estudio({ trabajo, abrir, ir }: Props) {
  if (!trabajo) {
    return (
      <>
        <header className="cabecera">
          <h1>Estudio</h1>
        </header>
        <div className="calco vacio">
          <p>Aquí se recorta la foto y se arma el standee. Elige una foto para empezar.</p>
          <div className="fila">
            <button className="boton principal" onClick={() => ir('buscar')}>
              Buscar fotos
            </button>
            <button className="boton" onClick={() => ir('biblioteca')}>
              Abrir un guardado
            </button>
          </div>
        </div>
      </>
    )
  }
  if (trabajo.tipo === 'foto') return <Recortador key={trabajo.candidata.id} candidata={trabajo.candidata} artistaInicial={trabajo.artista} abrir={abrir} ir={ir} />
  if (trabajo.tipo === 'recorte') return <DesdeRecorte key={trabajo.recorteId} recorteId={trabajo.recorteId} abrir={abrir} />
  return <Editor key={trabajo.disenoId} disenoId={trabajo.disenoId} ir={ir} />
}

function paletaDeLienzo(c: HTMLCanvasElement) {
  const chico = aLienzo(c, 160)
  return paletaDe(chico.getContext('2d')!.getImageData(0, 0, chico.width, chico.height).data)
}

/** Diseño inicial: borde blanco y una base con los colores de la propia foto. */
export async function crearDiseno(rec: Recorte): Promise<Diseno> {
  const img = await imagenDeBlob(rec.blob)
  const colores = paletaDeLienzo(aLienzo(img))
  const color = colores[0] ?? '#ffc2d9'
  const color2 = colores[1] ?? mezclar(color, '#c9b6ff', 0.6)
  const d: Diseno = {
    id: nuevoId(),
    recorteId: rec.id,
    artista: rec.artista,
    producto: 'standee',
    altoCm: 12,
    bordeMm: 3,
    colorBorde: '#ffffff',
    colorBorde2: '#ffffff',
    suavizado: 0.6,
    adornos: [],
    base: { forma: 'ovalo', color, color2, colorTexto: tintaSobre(color), texto: rec.artista.slice(0, 18), motivo: 'estrella', origen: 'foto' },
    precio: 0,
    creado: Date.now(),
  }
  // Miniatura desde el inicio: los diseños creados en lote se ven en Guardados sin abrirlos.
  const { foamMm } = await leerAjustes()
  d.miniatura = await lienzoABlob(vistaArmada(d, img, 300, foamMm).lienzo, 'image/png')
  await guardar('disenos', d)
  return d
}

function DesdeRecorte({ recorteId, abrir }: { recorteId: string; abrir: (t: Trabajo) => void }) {
  useEffect(() => {
    let vivo = true
    void (async () => {
      const rec = await leer('recortes', recorteId)
      if (!rec || !vivo) return
      const d = await crearDiseno(rec)
      if (vivo) abrir({ tipo: 'diseno', disenoId: d.id })
    })()
    return () => {
      vivo = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recorteId])
  return <p className="suave">Preparando el diseño…</p>
}

function Recortador({ candidata, artistaInicial, abrir, ir }: { candidata: Candidata; artistaInicial: string; abrir: (t: Trabajo) => void; ir: (v: Vista) => void }) {
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [artista, setArtista] = useState(artistaInicial)
  const [mejorar, setMejorar] = useState(false)
  const [paso, setPaso] = useState<{ texto: string; fraccion: number } | null>(null)
  const [error, setError] = useState('')

  useEffect(() => {
    let vivo = true
    cargarImagen(candidata.url)
      .then((i) => {
        if (!vivo) return
        setImg(i)
        setMejorar(Math.max(i.naturalWidth, i.naturalHeight) < 1100)
      })
      .catch(() => vivo && setError('No se pudo abrir esta foto: el sitio de origen no permite descargarla. Elige otra o súbela desde tu dispositivo.'))
    return () => {
      vivo = false
    }
  }, [candidata.url])

  const lado = img ? Math.max(img.naturalWidth, img.naturalHeight) : 0
  const puedeMejorar = lado > 0 && lado <= LADO_MAXIMO_ESCALABLE

  async function recortar() {
    if (!img) return
    setError('')
    try {
      let c = aLienzo(img, 3200)
      if (mejorar && puedeMejorar) {
        setPaso({ texto: 'Mejorando la resolución al doble', fraccion: 0 })
        c = await escalarX2(c, (f) => setPaso({ texto: 'Mejorando la resolución al doble', fraccion: f }))
      }
      setPaso({ texto: 'Preparando el recorte', fraccion: 0 })
      const sinFondo = await quitarFondo(await lienzoABlob(c, 'image/png'), (texto, fraccion) => setPaso({ texto, fraccion }))
      const limpio = recortarAlfa(aLienzo(await imagenDeBlob(sinFondo)))
      const rec: Recorte = {
        id: nuevoId(),
        artista: artista.trim() || 'Sin nombre',
        blob: await lienzoABlob(limpio, 'image/png'),
        ancho: limpio.width,
        alto: limpio.height,
        fuente: candidata.fuente,
        creado: Date.now(),
      }
      await guardar('recortes', rec)
      const d = await crearDiseno(rec)
      abrir({ tipo: 'diseno', disenoId: d.id })
    } catch (e) {
      setPaso(null)
      const detalle = e instanceof Error ? e.message : 'error desconocido'
      setError(
        /dynamically imported module|Importing a module script failed/i.test(detalle)
          ? 'Hay una versión nueva de la app. Recarga la página y vuelve a elegir la foto.'
          : `No se pudo recortar: ${detalle}. La primera vez hace falta conexión para descargar el modelo.`,
      )
    }
  }

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>Recortar la foto</h1>
          <p>La IA separa a la persona del fondo aquí mismo, en tu dispositivo. La foto no se envía a ningún servidor.</p>
        </div>
        <button className="boton chico" onClick={() => ir('buscar')}>
          Elegir otra foto
        </button>
      </header>
      <div className="dos">
        <div className="tapete pegado">{img ? <img src={img.src} alt={candidata.titulo} /> : <p className="suave">{error ? '' : 'Abriendo la foto…'}</p>}</div>
        <div className="calco columna">
          <label className="campo">
            ¿Quién es? Este nombre va en la base del standee
            <input value={artista} onChange={(e) => setArtista(e.target.value)} placeholder="Nombre artístico" autoFocus={!artistaInicial} />
          </label>
          {!artista.trim() && <p className="aviso">Escribe el nombre: la app no reconoce a las personas por su cara.</p>}
          {img && (
            <p className="suave">
              Foto de {img.naturalWidth} × {img.naturalHeight} px.
              {candidata.fuente.licencia && ` Licencia: ${candidata.fuente.licencia}.`}
              {candidata.fuente.autor && ` Autor: ${candidata.fuente.autor}.`}
            </p>
          )}
          {puedeMejorar && (
            <label className="fila" style={{ fontWeight: 700 }}>
              <input type="checkbox" checked={mejorar} onChange={(e) => setMejorar(e.target.checked)} />
              Mejorar la resolución al doble antes de recortar
            </label>
          )}
          {puedeMejorar && mejorar && <p className="suave">Recomendado para fotos chicas. Puede tardar un par de minutos en el celular.</p>}
          {error && <p className="aviso error">{error}</p>}
          {paso ? (
            <div className="columna" role="status">
              <span>{paso.texto}…</span>
              <div className="progreso">
                <i style={{ width: `${Math.round(paso.fraccion * 100)}%` }} />
              </div>
            </div>
          ) : (
            <button className="boton principal" disabled={!img || !artista.trim()} onClick={() => void recortar()}>
              Recortar el fondo
            </button>
          )}
        </div>
      </div>
    </>
  )
}

function IconoFigura({ figura, color = 'currentColor' }: { figura: Figura; color?: string }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const x = ref.current!.getContext('2d')!
    x.clearRect(0, 0, 48, 48)
    x.save()
    x.translate(24, 24)
    x.scale(19, 19)
    x.fillStyle = color === 'currentColor' ? '#4a2b4f' : color
    x.fill(trazoFigura(figura))
    x.restore()
  }, [figura, color])
  return <canvas ref={ref} width={48} height={48} style={{ width: 24, height: 24 }} aria-hidden="true" />
}

const NOMBRE_FORMA: Record<DisenoBase['forma'], string> = { ovalo: 'Óvalo', pastilla: 'Pastilla', nube: 'Nube', corazon: 'Corazón', flor: 'Flor', estrella: 'Estrella' }
const COLORES_ADORNO = ['#ff8fb8', '#ffe38a', '#a8e6cf', '#c9b6ff', '#ffffff', '#4a2b4f']

function Editor({ disenoId, ir }: { disenoId: string; ir: (v: Vista) => void }) {
  const [ajustes] = useAjustes()
  const [d, setD] = useState<Diseno | null>(null)
  const [rec, setRec] = useState<Recorte | null>(null)
  const [img, setImg] = useState<HTMLImageElement | null>(null)
  const [pincel, setPincel] = useState<{ figura: Figura; color: string } | null>(null)
  const [ocupado, setOcupado] = useState('')
  const [mensaje, setMensaje] = useState('')
  const [cantidad, setCantidad] = useState(1)
  const tapete = useRef<HTMLDivElement>(null)
  const caja = useRef({ x: 0, y: 0, w: 1, h: 1, ancho: 1 })
  const pidioIa = useRef(false)
  const [sueltos, setSueltos] = useState(0)

  useEffect(() => {
    let vivo = true
    void (async () => {
      const dis = await leer('disenos', disenoId)
      if (!dis || !vivo) return
      const r = await leer('recortes', dis.recorteId)
      if (!r || !vivo) return
      const i = await imagenDeBlob(r.blob)
      if (!vivo) return
      setD(dis)
      setRec(r)
      setImg(i)
    })()
    return () => {
      vivo = false
    }
  }, [disenoId])

  // Vista previa: se vuelve a dibujar con cada cambio.
  useEffect(() => {
    if (!d || !img || !tapete.current) return
    const marco = requestAnimationFrame(() => {
      const v = vistaArmada(d, img, 560, ajustes.foamMm)
      caja.current = { ...v.caja, ancho: v.lienzo.width }
      setSueltos(v.sueltos)
      const viejo = tapete.current!.querySelector('canvas')
      v.lienzo.style.cursor = pincel ? 'copy' : 'default'
      viejo ? viejo.replaceWith(v.lienzo) : tapete.current!.prepend(v.lienzo)
    })
    return () => cancelAnimationFrame(marco)
  }, [d, img, ajustes.foamMm, pincel])

  // Guardado automático, con miniatura para Guardados y el catálogo.
  useEffect(() => {
    if (!d || !img) return
    const t = setTimeout(async () => {
      const mini = vistaArmada(d, img, 300, ajustes.foamMm).lienzo
      await guardar('disenos', { ...d, miniatura: await lienzoABlob(mini, 'image/png') })
    }, 600)
    return () => clearTimeout(t)
  }, [d, img, ajustes.foamMm])

  const cambiar = (c: Partial<Diseno>) => setD((x) => (x ? { ...x, ...c } : x))
  const cambiarBase = (c: Partial<DisenoBase>) => setD((x) => (x ? { ...x, base: { ...x.base, origen: 'manual', nota: undefined, ...c } } : x))

  async function personalizarBase() {
    if (!d || !img) return
    const a = await leerAjustes()
    const colores = paletaDeLienzo(aLienzo(img))
    if (!a.claveAnthropic) {
      const color = colores[0] ?? d.base.color
      cambiarBase({ color, color2: colores[1] ?? mezclar(color, '#ffffff', 0.5), colorTexto: tintaSobre(color), origen: 'foto' })
      return
    }
    setOcupado('La IA está diseñando la base')
    setMensaje('')
    try {
      const base = await disenarBase(a.claveAnthropic, d.artista, colores)
      setD((x) => (x ? { ...x, base } : x))
    } catch (e) {
      setMensaje(mensajeDeError(e))
    }
    setOcupado('')
  }

  // Con API key, la base de un diseño recién creado se personaliza sola una vez.
  useEffect(() => {
    if (!d || !img || pidioIa.current || !ajustes.claveAnthropic) return
    pidioIa.current = true
    if (d.base.origen === 'foto' && Date.now() - d.creado < 15000) void personalizarBase()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [d, img, ajustes.claveAnthropic])

  async function mejorarResolucion() {
    if (!rec || !img || !d) return
    setOcupado('Mejorando la resolución al doble')
    try {
      const grande = await escalarX2(aLienzo(img))
      const nuevo: Recorte = { ...rec, blob: await lienzoABlob(grande, 'image/png'), ancho: grande.width, alto: grande.height }
      await guardar('recortes', nuevo)
      setRec(nuevo)
      setImg(await imagenDeBlob(nuevo.blob))
    } catch (e) {
      setMensaje(`No se pudo mejorar la resolución: ${e instanceof Error ? e.message : 'error desconocido'}`)
    }
    setOcupado('')
  }

  function tocar(e: React.PointerEvent) {
    if (!pincel || !d) return
    const lienzo = tapete.current?.querySelector('canvas')
    if (!lienzo || e.target !== lienzo) return
    const r = lienzo.getBoundingClientRect()
    const escala = caja.current.ancho / r.width
    const x = ((e.clientX - r.left) * escala - caja.current.x) / caja.current.w
    const y = ((e.clientY - r.top) * escala - caja.current.y) / caja.current.h
    if (x < -0.3 || x > 1.3 || y < -0.2 || y > 1.1) return
    cambiar({ adornos: [...d.adornos, { figura: pincel.figura, color: pincel.color, x, y, tam: 0.045, rot: (Math.random() - 0.5) * 0.7 }] })
  }

  if (!d || !rec || !img) return <p className="suave">Abriendo el diseño…</p>

  const info = PRODUCTOS[d.producto]
  const ppp = Math.round(rec.alto / ((d.altoCm * 10) / 25.4))
  const esFigura = d.producto !== 'pin'

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>{d.artista}</h1>
          <p>
            {info.nombre} de {d.altoCm} cm. Los cambios se guardan solos.
          </p>
        </div>
        <div className="fila">
          <label className="campo" style={{ width: 86 }}>
            Piezas
            <input type="number" min={1} max={99} value={cantidad} onChange={(e) => setCantidad(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <button
            className="boton principal"
            style={{ alignSelf: 'end' }}
            onClick={async () => {
              await agregarAHoja(d.id, cantidad)
              setMensaje(`Se agregaron ${cantidad} a la hoja de impresión.`)
            }}
          >
            Agregar a la hoja
          </button>
          <button className="boton" style={{ alignSelf: 'end' }} onClick={() => ir('hoja')}>
            Ver hoja
          </button>
        </div>
      </header>

      <div className="dos">
        <div className="pegado columna">
          <div className="tapete" ref={tapete} onPointerDown={tocar}>
            <span className="regla">
              {d.producto === 'pin' ? `${d.altoCm} cm de diámetro` : `${d.altoCm} cm de alto`}
              {d.producto === 'standee' && ` · foamicell de ${ajustes.foamMm} mm`}
            </span>
          </div>
          {mensaje && (
            <p className="aviso" role="status">
              {mensaje}
            </p>
          )}
          {ocupado && (
            <p className="aviso ia" role="status">
              {ocupado}…
            </p>
          )}
          {sueltos > 0 && esFigura && (
            <p className="aviso">
              {sueltos === 1 ? 'Hay un adorno separado' : `Hay ${sueltos} adornos separados`} de la figura: se cortaría como pieza aparte. Acércalo hasta que su borde toque el de la figura.
            </p>
          )}
          {ppp < 150 && (
            <div className="aviso fila">
              <span style={{ flex: '1 1 200px' }}>
                A {d.altoCm} cm esta foto se imprime a {ppp} puntos por pulgada y puede verse borrosa. Baja el tamaño o mejora la resolución.
              </span>
              {Math.max(rec.ancho, rec.alto) <= LADO_MAXIMO_ESCALABLE && (
                <button className="boton chico" disabled={!!ocupado} onClick={() => void mejorarResolucion()}>
                  Mejorar resolución
                </button>
              )}
            </div>
          )}
        </div>

        <div className="columna">
          <section className="calco columna">
            <h2>Producto y tamaño</h2>
            <div className="fichas">
              {(Object.keys(PRODUCTOS) as Producto[]).map((p) => (
                <button key={p} className="ficha" aria-pressed={d.producto === p} onClick={() => cambiar({ producto: p, altoCm: PRODUCTOS[p].altos.includes(d.altoCm) ? d.altoCm : PRODUCTOS[p].altos[1] })}>
                  {PRODUCTOS[p].nombre}
                </button>
              ))}
            </div>
            <p className="suave">{info.ayuda}.</p>
            <div className="fichas">
              {info.altos.map((a) => (
                <button key={a} className="ficha" aria-pressed={d.altoCm === a} onClick={() => cambiar({ altoCm: a })}>
                  {a} cm
                </button>
              ))}
            </div>
          </section>

          <section className="calco columna">
            <h2>Borde</h2>
            <div className="fila">
              <label className="campo">
                Color
                <input type="color" value={d.colorBorde} onChange={(e) => cambiar({ colorBorde: e.target.value, colorBorde2: d.colorBorde === d.colorBorde2 ? e.target.value : d.colorBorde2 })} />
              </label>
              <label className="campo">
                Degradado hacia
                <input type="color" value={d.colorBorde2} onChange={(e) => cambiar({ colorBorde2: e.target.value })} />
              </label>
              <button className="boton chico" style={{ alignSelf: 'end' }} onClick={() => cambiar({ colorBorde: '#ffffff', colorBorde2: '#ffffff' })}>
                Blanco
              </button>
              <button className="boton chico" style={{ alignSelf: 'end' }} onClick={() => cambiar({ colorBorde: d.base.color, colorBorde2: d.base.color2 })}>
                Igual que la base
              </button>
            </div>
            {esFigura && (
              <>
                <label className="campo">
                  Ancho del borde: {d.bordeMm} mm
                  <input type="range" min={1.5} max={6} step={0.5} value={d.bordeMm} onChange={(e) => cambiar({ bordeMm: Number(e.target.value) })} />
                </label>
                <label className="campo">
                  Contorno fácil de cortar con cutter
                  <input type="range" min={0} max={1.6} step={0.1} value={d.suavizado} onChange={(e) => cambiar({ suavizado: Number(e.target.value) })} />
                </label>
              </>
            )}
          </section>

          <section className="calco columna">
            <h2>Adornos</h2>
            <p className="suave">{pincel ? 'Toca la figura donde quieras ponerlo.' : 'Elige un adorno y luego toca la figura para colocarlo.'}</p>
            <div className="fichas">
              {FIGURAS.map((f) => (
                <button key={f} className="ficha icono" aria-pressed={pincel?.figura === f} aria-label={f} onClick={() => setPincel(pincel?.figura === f ? null : { figura: f, color: pincel?.color ?? COLORES_ADORNO[0] })}>
                  <IconoFigura figura={f} />
                </button>
              ))}
            </div>
            {pincel && (
              <div className="fichas">
                {COLORES_ADORNO.map((c) => (
                  <button key={c} className="ficha icono" aria-pressed={pincel.color === c} aria-label={`Color ${c}`} onClick={() => setPincel({ ...pincel, color: c })}>
                    <span style={{ width: 22, height: 22, borderRadius: '50%', background: c, border: '2px solid #d9b3c6' }} />
                  </button>
                ))}
              </div>
            )}
            {d.adornos.length > 0 && (
              <>
                <label className="campo">
                  Tamaño de los adornos
                  <input type="range" min={0.02} max={0.1} step={0.005} value={d.adornos[0].tam} onChange={(e) => cambiar({ adornos: d.adornos.map((a) => ({ ...a, tam: Number(e.target.value) })) })} />
                </label>
                <div className="fila">
                  <button className="boton chico" onClick={() => cambiar({ adornos: d.adornos.slice(0, -1) })}>
                    Quitar el último
                  </button>
                  <button className="boton chico" onClick={() => cambiar({ adornos: [] })}>
                    Quitar todos ({d.adornos.length})
                  </button>
                </div>
              </>
            )}
          </section>

          {d.producto === 'standee' && (
            <section className="calco columna">
              <h2>Base con ranura</h2>
              {d.base.nota && <p className="aviso ia">{d.base.nota}</p>}
              <div className="fila">
                <button className="boton menta chico" disabled={!!ocupado} onClick={() => void personalizarBase()}>
                  {ajustes.claveAnthropic ? 'Personalizar con IA según el artista' : 'Tomar colores de la foto'}
                </button>
                {!ajustes.claveAnthropic && <span className="suave">Con una API key en Ajustes, la IA la diseña según de quién es.</span>}
              </div>
              <label className="campo">
                Nombre en la base
                <input value={d.base.texto} maxLength={18} onChange={(e) => cambiarBase({ texto: e.target.value })} />
              </label>
              <div className="fichas">
                {FORMAS_BASE.map((f) => (
                  <button key={f} className="ficha" aria-pressed={d.base.forma === f} onClick={() => cambiarBase({ forma: f })}>
                    {NOMBRE_FORMA[f]}
                  </button>
                ))}
              </div>
              <div className="fila">
                <label className="campo">
                  Color
                  <input type="color" value={d.base.color} onChange={(e) => cambiarBase({ color: e.target.value })} />
                </label>
                <label className="campo">
                  Degradado hacia
                  <input type="color" value={d.base.color2} onChange={(e) => cambiarBase({ color2: e.target.value })} />
                </label>
                <label className="campo">
                  Nombre
                  <input type="color" value={d.base.colorTexto} onChange={(e) => cambiarBase({ colorTexto: e.target.value })} />
                </label>
              </div>
              <div className="fichas">
                {FIGURAS.map((f) => (
                  <button key={f} className="ficha icono" aria-pressed={d.base.motivo === f} aria-label={`Motivo ${f}`} onClick={() => cambiarBase({ motivo: f })}>
                    <IconoFigura figura={f} />
                  </button>
                ))}
              </div>
            </section>
          )}

          <section className="calco columna">
            <h2>Datos</h2>
            <label className="campo">
              Nombre del diseño
              <input
                value={d.artista}
                onChange={(e) => {
                  // Si la base todavía llevaba el nombre anterior, se actualiza junto con él.
                  const igual = d.base.texto === d.artista.slice(0, 18)
                  cambiar({ artista: e.target.value, ...(igual ? { base: { ...d.base, texto: e.target.value.slice(0, 18) } } : {}) })
                }}
              />
            </label>
            <p className="suave">
              Foto: {rec.fuente.origen === 'propia' ? 'subida por ti' : rec.fuente.origen}
              {rec.fuente.licencia ? `, ${rec.fuente.licencia}` : ''}
              {rec.fuente.autor ? `, de ${rec.fuente.autor}` : ''}.{' '}
              {rec.fuente.pagina && (
                <a href={rec.fuente.pagina} target="_blank" rel="noreferrer">
                  Ver origen
                </a>
              )}
            </p>
          </section>
        </div>
      </div>
    </>
  )
}
