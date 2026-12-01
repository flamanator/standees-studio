import { useEffect, useRef, useState } from 'react'
import type { Vista } from '../App'
import { mensajeDeError, revisarLote, type Veredicto } from '../lib/ai/claude'
import { quitarFondo } from '../lib/ai/fondo'
import { contarCuerpos, type Conteo } from '../lib/ai/pose'
import { agregarAHoja, guardar, nuevoId, useAjustes } from '../lib/db'
import { aLienzo, altoImprimibleCm, imagenDeBlob, lienzoABlob, recortarAlfa, separarPersonas, tituloDeArchivo } from '../lib/imagenes'
import type { Recorte } from '../lib/types'
import { crearDiseno } from './Estudio'

type Tipo = 'individual' | 'grupo' | 'descartada' | 'pendiente'
type Filtro = 'todas' | 'individual' | 'grupo' | 'descartada'

interface Foto {
  id: string
  archivo: File
  titulo: string
  miniatura?: string
  ancho: number
  alto: number
  /** Conteo del detector de pose, en el dispositivo. */
  local?: Conteo
  /** Segunda opinión de Claude, si se pidió. */
  ia?: Veredicto
  error?: string
  elegida: boolean
  /** Cuántos recortes salieron de esta foto. */
  hechos?: number
}

/** La opinión de la IA manda sobre la del detector local cuando existe. */
function tipoDe(f: Foto): Tipo {
  if (f.error) return 'descartada'
  if (f.ia) return !f.ia.sirve || f.ia.completas === 0 ? 'descartada' : f.ia.completas >= 2 ? 'grupo' : 'individual'
  if (!f.local) return 'pendiente'
  return f.local.completas === 0 ? 'descartada' : f.local.completas >= 2 ? 'grupo' : 'individual'
}

const NOMBRE_FILTRO: Record<Filtro, string> = { todas: 'Todas', individual: 'Individuales', grupo: 'De grupo', descartada: 'Descartadas' }

export default function Lote({ ir }: { ir: (v: Vista) => void }) {
  const [ajustes] = useAjustes()
  const [fotos, setFotos] = useState<Foto[]>([])
  const [filtro, setFiltro] = useState<Filtro>('todas')
  const [nombre, setNombre] = useState('')
  const [separar, setSeparar] = useState(false)
  const [aHoja, setAHoja] = useState(false)
  const [estado, setEstado] = useState('')
  const [avisos, setAvisos] = useState<string[]>([])
  const [encima, setEncima] = useState(false)
  const lista = useRef<Foto[]>([])
  const analizando = useRef(false)
  const archivos = useRef<HTMLInputElement>(null)
  const carpeta = useRef<HTMLInputElement>(null)

  const cambiar = (id: string, c: Partial<Foto>) => {
    lista.current = lista.current.map((f) => (f.id === id ? { ...f, ...c } : f))
    setFotos(lista.current)
  }

  useEffect(() => {
    // Atributo no estándar: permite elegir una carpeta entera.
    carpeta.current?.setAttribute('webkitdirectory', '')
    return () => lista.current.forEach((f) => f.miniatura && URL.revokeObjectURL(f.miniatura))
  }, [])

  function agregar(nuevos: FileList | File[] | null | undefined) {
    const imagenes = [...(nuevos ?? [])].filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|avif)$/i.test(f.name))
    if (!imagenes.length) return
    const ya = new Set(lista.current.map((f) => `${f.archivo.name}|${f.archivo.size}`))
    const frescas = imagenes.filter((f) => !ya.has(`${f.name}|${f.size}`)).map((archivo): Foto => ({ id: nuevoId(), archivo, titulo: tituloDeArchivo(archivo.name), ancho: 0, alto: 0, elegida: false }))
    lista.current = [...lista.current, ...frescas]
    setFotos(lista.current)
    void analizar()
  }

  /** Revisa en el dispositivo, una por una, las fotos que falten. */
  async function analizar() {
    if (analizando.current) return
    analizando.current = true
    for (;;) {
      const f = lista.current.find((x) => !x.local && !x.error)
      if (!f) break
      const faltan = lista.current.filter((x) => !x.local && !x.error).length
      setEstado(`Revisando cuerpo completo: faltan ${faltan}`)
      try {
        const img = await imagenDeBlob(f.archivo)
        const chica = aLienzo(img, 640)
        const local = await contarCuerpos(chica)
        const miniatura = URL.createObjectURL(await lienzoABlob(chica, 'image/jpeg', 0.8))
        cambiar(f.id, { local, miniatura, ancho: img.naturalWidth, alto: img.naturalHeight, elegida: local.completas > 0 })
      } catch (e) {
        cambiar(f.id, { error: e instanceof Error ? e.message : 'No se pudo leer la imagen' })
      }
    }
    analizando.current = false
    setEstado('')
  }

  async function revisarConIa() {
    const pendientes = lista.current.filter((f) => f.miniatura && !f.ia)
    setAvisos([])
    try {
      for (let i = 0; i < pendientes.length; i += 8) {
        setEstado(`La IA está revisando: ${Math.min(i + 8, pendientes.length)} de ${pendientes.length}`)
        const grupo = pendientes.slice(i, i + 8)
        const datos = await Promise.all(
          grupo.map(async (f) => {
            const chica = aLienzo(await imagenDeBlob(f.archivo), 768)
            return { id: f.id, jpegBase64: chica.toDataURL('image/jpeg', 0.8).split(',')[1] }
          }),
        )
        const veredictos = await revisarLote(ajustes.claveAnthropic, datos)
        veredictos.forEach((ia, id) => cambiar(id, { ia, elegida: ia.sirve && ia.completas > 0 }))
      }
    } catch (e) {
      setAvisos([`Revisión con IA: ${mensajeDeError(e)}`])
    }
    setEstado('')
  }

  async function recortar() {
    const elegidas = lista.current.filter((f) => f.elegida && !f.hechos)
    setAvisos([])
    const fallos: string[] = []
    let piezas = 0
    for (let i = 0; i < elegidas.length; i++) {
      const f = elegidas[i]
      const etapa = `Recortando ${i + 1} de ${elegidas.length}`
      setEstado(etapa)
      try {
        const origen = aLienzo(await imagenDeBlob(f.archivo), 3200)
        const sinFondo = await quitarFondo(await lienzoABlob(origen, 'image/png'), (texto, fraccion) => setEstado(`${etapa} · ${texto.toLowerCase()} ${Math.round(fraccion * 100)} %`))
        const limpio = recortarAlfa(aLienzo(await imagenDeBlob(sinFondo)))
        const partes = separar && tipoDe(f) === 'grupo' ? separarPersonas(limpio) : [limpio]
        for (let n = 0; n < partes.length; n++) {
          const rec: Recorte = {
            id: nuevoId(),
            artista: partes.length > 1 ? `${nombre.trim()} ${n + 1}` : nombre.trim(),
            blob: await lienzoABlob(partes[n], 'image/png'),
            ancho: partes[n].width,
            alto: partes[n].height,
            fuente: { origen: 'propia' },
            creado: Date.now() + n,
          }
          await guardar('recortes', rec)
          const d = await crearDiseno(rec)
          if (aHoja) await agregarAHoja(d.id)
          piezas++
        }
        cambiar(f.id, { hechos: partes.length, elegida: false })
      } catch (e) {
        fallos.push(`${f.archivo.name}: ${e instanceof Error ? e.message : 'no se pudo recortar'}`)
      }
    }
    setEstado('')
    setAvisos([...(piezas ? [`Listo: ${piezas} standee(s) nuevos en Guardados${aHoja ? ' y en la hoja de impresión' : ''}.`] : []), ...fallos])
  }

  const cuenta = (t: Filtro) => (t === 'todas' ? fotos.length : fotos.filter((f) => tipoDe(f) === t).length)
  const visibles = fotos.filter((f) => filtro === 'todas' || tipoDe(f) === filtro)
  const elegidas = fotos.filter((f) => f.elegida && !f.hechos)
  const sinIa = fotos.filter((f) => f.miniatura && !f.ia).length
  const ocupado = !!estado
  const hayGrupo = elegidas.some((f) => tipoDe(f) === 'grupo')

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>Carga masiva</h1>
          <p>Sube de golpe las fotos que descargaste. La app separa las de cuerpo completo, individuales y de grupo, y recorta las que elijas.</p>
        </div>
        <button className="boton chico" onClick={() => ir('buscar')}>
          Volver a buscar
        </button>
      </header>

      <div
        className="calco vacio"
        style={{ outlineColor: encima ? 'var(--chicle-hondo)' : undefined, background: encima ? '#ffe6ef' : undefined }}
        onDragOver={(e) => {
          e.preventDefault()
          setEncima(true)
        }}
        onDragLeave={() => setEncima(false)}
        onDrop={(e) => {
          e.preventDefault()
          setEncima(false)
          agregar(e.dataTransfer.files)
        }}
      >
        <p>Arrastra aquí las fotos, o elígelas. Se quedan en tu dispositivo.</p>
        <div className="fila" style={{ justifyContent: 'center' }}>
          <button className="boton principal" onClick={() => archivos.current?.click()}>
            Elegir fotos
          </button>
          <button className="boton" onClick={() => carpeta.current?.click()}>
            Elegir una carpeta
          </button>
        </div>
        <input ref={archivos} type="file" accept="image/*" multiple hidden onChange={(e) => (agregar(e.target.files), (e.target.value = ''))} />
        <input ref={carpeta} type="file" multiple hidden onChange={(e) => (agregar(e.target.files), (e.target.value = ''))} />
      </div>

      {fotos.length > 0 && (
        <div className="columna" style={{ marginTop: 18 }}>
          <div className="fila" style={{ justifyContent: 'space-between' }}>
            <div className="fichas">
              {(Object.keys(NOMBRE_FILTRO) as Filtro[]).map((t) => (
                <button key={t} className="ficha" aria-pressed={filtro === t} onClick={() => setFiltro(t)}>
                  {NOMBRE_FILTRO[t]} ({cuenta(t)})
                </button>
              ))}
            </div>
            <span className="suave" role="status">
              {estado}
            </span>
          </div>

          {avisos.map((a, i) => (
            <p key={a} className={`aviso ${i === 0 && a.startsWith('Listo') ? '' : 'error'}`}>
              {a}{' '}
              {a.startsWith('Listo') && (
                <button className="boton chico" onClick={() => ir(aHoja ? 'hoja' : 'biblioteca')}>
                  {aHoja ? 'Ver la hoja' : 'Ver guardados'}
                </button>
              )}
            </p>
          ))}

          <section className="calco columna">
            <h2>Recortar las elegidas</h2>
            <div className="fila">
              <label className="campo" style={{ flex: '1 1 220px' }}>
                ¿Quién es? Este nombre va en la base de cada standee
                <input value={nombre} onChange={(e) => setNombre(e.target.value)} placeholder="Artista o grupo" />
              </label>
              <button className="boton principal" style={{ alignSelf: 'end' }} disabled={ocupado || !elegidas.length || !nombre.trim()} onClick={() => void recortar()}>
                Recortar {elegidas.length} foto(s)
              </button>
            </div>
            <div className="fila">
              <label className="fila" style={{ fontWeight: 700 }}>
                <input type="checkbox" checked={separar} onChange={(e) => setSeparar(e.target.checked)} />
                En fotos de grupo, sacar a cada integrante por separado
              </label>
              <label className="fila" style={{ fontWeight: 700 }}>
                <input type="checkbox" checked={aHoja} onChange={(e) => setAHoja(e.target.checked)} />
                Agregar a la hoja de impresión
              </label>
            </div>
            {separar && hayGrupo && <p className="suave">Los integrantes se separan cuando no se tocan entre sí en la foto; si están pegados, salen en una sola pieza.</p>}
            <div className="fila">
              <button className="boton chico" onClick={() => (lista.current = lista.current.map((f) => ({ ...f, elegida: !f.hechos && visibles.some((v) => v.id === f.id) && tipoDe(f) !== 'descartada' })), setFotos(lista.current))}>
                Elegir las que se ven aquí
              </button>
              <button className="boton chico" onClick={() => (lista.current = lista.current.map((f) => ({ ...f, elegida: false })), setFotos(lista.current))}>
                Quitar selección
              </button>
              {ajustes.claveAnthropic ? (
                <button className="boton chico menta" disabled={ocupado || !sinIa} onClick={() => void revisarConIa()}>
                  Revisar {sinIa} con IA
                </button>
              ) : (
                <span className="suave">Con una API key de Anthropic en Ajustes, la IA da una segunda revisión más fina.</span>
              )}
              <button className="boton chico plano" disabled={ocupado} onClick={() => (lista.current.forEach((f) => f.miniatura && URL.revokeObjectURL(f.miniatura)), (lista.current = []), setFotos([]), setAvisos([]))}>
                Vaciar la lista
              </button>
            </div>
          </section>

          <div className="rejilla">
            {visibles.map((f) => {
              const tipo = tipoDe(f)
              const n = f.ia ?? f.local
              return (
                <button key={f.id} className={`foto recortada ${tipo === 'descartada' ? 'apagada' : ''}`} aria-pressed={f.elegida} disabled={!!f.hechos || tipo === 'pendiente'} onClick={() => cambiar(f.id, { elegida: !f.elegida })} title={f.archivo.name} style={{ outline: f.elegida ? '3px solid var(--chicle-hondo)' : undefined }}>
                  {f.miniatura ? <img src={f.miniatura} alt={f.titulo || f.archivo.name} /> : <img alt="" />}
                  {f.titulo && <span className="nombre">{f.titulo}</span>}
                  <span className="pie">
                    {f.hechos ? <span className="etiqueta lila">{f.hechos > 1 ? `${f.hechos} recortes hechos` : 'Recortada y guardada'}</span> : null}
                    {tipo === 'pendiente' && <span className="etiqueta gris">En espera</span>}
                    {tipo === 'individual' && <span className="etiqueta">{n && n.personas > 1 ? `1 completa de ${n.personas}` : 'Individual'}</span>}
                    {tipo === 'grupo' && <span className="etiqueta">Grupo: {n?.completas} completas</span>}
                    {tipo === 'descartada' && <span className="etiqueta gris">{f.error ? 'No se pudo leer' : 'Sin cuerpo completo'}</span>}
                    {f.ia && <span className="etiqueta lila">IA: {f.ia.motivo}</span>}
                    {f.alto > 0 && <span className="etiqueta rosa">hasta {altoImprimibleCm(f.alto)} cm</span>}
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      )}
    </>
  )
}
