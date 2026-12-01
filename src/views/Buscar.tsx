import { useRef, useState } from 'react'
import type { Trabajo } from '../App'
import { elegirMejores, mensajeDeError, planearBusqueda } from '../lib/ai/claude'
import { revisarCuerpo } from '../lib/ai/pose'
import { buscarCommons, buscarOpenverse, buscarWeb, esUtil, unir } from '../lib/buscar'
import { leerAjustes } from '../lib/db'
import { altoImprimibleCm, cargarImagen } from '../lib/imagenes'
import type { Candidata } from '../lib/types'

const SUGERENCIAS = ['Jungkook', 'Lisa BLACKPINK', 'Stray Kids Felix', 'Karina aespa', 'MrBeast', 'Bad Bunny']

function orden(c: Candidata) {
  if (c.elegida) return 0
  if (c.cuerpo?.completo) return 1
  if (!c.cuerpo) return 2
  return 3
}

export default function Buscar({ abrir }: { abrir: (t: Trabajo) => void }) {
  const [texto, setTexto] = useState('')
  const [artista, setArtista] = useState('')
  const [resultados, setResultados] = useState<Candidata[]>([])
  const [estado, setEstado] = useState<'inicio' | 'buscando' | 'listo'>('inicio')
  const [revisando, setRevisando] = useState('')
  const [nota, setNota] = useState('')
  const [errores, setErrores] = useState<string[]>([])
  const [soloCompletas, setSoloCompletas] = useState(true)
  const turno = useRef(0)
  const archivo = useRef<HTMLInputElement>(null)

  async function buscar(q: string) {
    q = q.trim()
    if (!q) return
    const mio = ++turno.current
    setTexto(q)
    setEstado('buscando')
    setResultados([])
    setErrores([])
    setNota('')
    setRevisando('')
    const a = await leerAjustes()
    const fallos: string[] = []
    let libres = [q]
    let web = [`${q} full body`]
    let nombre = q

    if (a.claveAnthropic) {
      try {
        const plan = await planearBusqueda(a.claveAnthropic, q)
        libres = plan.consultas_libres.slice(0, 3)
        web = plan.consultas_web.slice(0, 2)
        nombre = plan.artista || q
        setNota(plan.nota)
      } catch (e) {
        fallos.push(`Búsqueda inteligente: ${mensajeDeError(e)} Se usó la búsqueda normal.`)
      }
    }
    setArtista(nombre)

    const tareas: Promise<Candidata[]>[] = []
    const intentar = (p: Promise<Candidata[]>, fuente: string) =>
      tareas.push(
        p.catch((e) => {
          fallos.push(`${fuente}: ${e instanceof Error ? e.message : 'sin respuesta'}`)
          return []
        }),
      )
    for (const c of libres) {
      intentar(buscarCommons(c), 'Wikimedia Commons')
      intentar(buscarOpenverse(c), 'Openverse')
    }
    if (a.claveGoogle && a.cxGoogle) for (const c of web) intentar(buscarWeb(c, a.claveGoogle, a.cxGoogle), 'Buscador web')

    let lista = unir(await Promise.all(tareas)).filter(esUtil).slice(0, 60)
    if (mio !== turno.current) return
    setResultados(lista)
    setErrores([...new Set(fallos)])
    setEstado('listo')

    // Segunda pasada, en el dispositivo: ¿se ve la persona de cabeza a pies?
    const actualizar = (id: string, cambio: Partial<Candidata>) => {
      lista = lista.map((c) => (c.id === id ? { ...c, ...cambio } : c))
      if (mio === turno.current) setResultados(lista)
    }
    let poseDisponible = true
    for (let i = 0; i < lista.length && poseDisponible; i++) {
      if (mio !== turno.current) return
      setRevisando(`Revisando cuerpo completo: ${i + 1} de ${lista.length}`)
      const c = lista[i]
      try {
        const img = await cargarImagen(c.miniatura)
        actualizar(c.id, { cuerpo: await revisarCuerpo(img) })
      } catch (e) {
        // Si falla la carga de una miniatura seguimos; si falla el modelo, se deja de intentar.
        if (!(e instanceof Error && e.message.includes('cargar la imagen'))) {
          poseDisponible = false
          setErrores((x) => [...x, 'No se pudo cargar el detector de cuerpo completo; se muestran todas las fotos.'])
        }
      }
    }
    setRevisando('')

    if (a.claveAnthropic && mio === turno.current) {
      const finalistas = lista.filter((c) => c.cuerpo?.completo !== false)
      setRevisando('La IA está eligiendo las mejores fotos')
      try {
        const elegidas = await elegirMejores(a.claveAnthropic, q, finalistas)
        elegidas.forEach((razon, id) => actualizar(id, { elegida: razon }))
      } catch (e) {
        setErrores((x) => [...x, `Selección con IA: ${mensajeDeError(e)}`])
      }
      setRevisando('')
    }
  }

  function subir(f: File | undefined) {
    if (!f) return
    const url = URL.createObjectURL(f)
    const nombre = artista || texto || f.name.replace(/\.\w+$/, '')
    abrir({ tipo: 'foto', artista: nombre, candidata: { id: `propia-${Date.now()}`, miniatura: url, url, ancho: 0, alto: 0, titulo: f.name, fuente: { origen: 'propia' } } })
  }

  const hayRevisadas = resultados.some((c) => c.cuerpo)
  const visibles = [...resultados].sort((a, b) => orden(a) - orden(b)).filter((c) => !soloCompletas || !hayRevisadas || c.cuerpo?.completo !== false)
  const ocultas = resultados.length - visibles.length

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>¿De quién hacemos el standee?</h1>
          <p>Escribe un artista, idol, youtuber o influencer. Se muestran primero las fotos donde sale de cabeza a pies.</p>
        </div>
      </header>

      <form
        className="calco fila"
        onSubmit={(e) => {
          e.preventDefault()
          void buscar(texto)
        }}
      >
        <label className="campo" style={{ flex: '1 1 240px' }}>
          Artista o descripción
          <input value={texto} onChange={(e) => setTexto(e.target.value)} placeholder="Jungkook con traje negro" enterKeyHint="search" />
        </label>
        <button className="boton principal" disabled={estado === 'buscando' || !texto.trim()} style={{ alignSelf: 'end' }}>
          {estado === 'buscando' ? 'Buscando…' : 'Buscar fotos'}
        </button>
        <button type="button" className="boton" style={{ alignSelf: 'end' }} onClick={() => archivo.current?.click()}>
          Subir una foto mía
        </button>
        <input ref={archivo} type="file" accept="image/*" hidden onChange={(e) => subir(e.target.files?.[0])} />
      </form>

      {estado === 'inicio' && (
        <div className="fichas" style={{ marginTop: 16 }}>
          {SUGERENCIAS.map((s) => (
            <button key={s} className="ficha" onClick={() => void buscar(s)}>
              {s}
            </button>
          ))}
        </div>
      )}

      <div className="columna" style={{ marginTop: 18 }}>
        {nota && <p className="aviso ia">{nota}</p>}
        {errores.map((e) => (
          <p key={e} className="aviso error">
            {e}
          </p>
        ))}
        {estado === 'listo' && resultados.length > 0 && (
          <div className="fila" style={{ justifyContent: 'space-between' }}>
            <label className="fila" style={{ fontWeight: 700 }}>
              <input type="checkbox" checked={soloCompletas} onChange={(e) => setSoloCompletas(e.target.checked)} />
              Solo cuerpo completo
              {ocultas > 0 && <span className="suave">({ocultas} ocultas)</span>}
            </label>
            <span className="suave" role="status">
              {revisando}
            </span>
          </div>
        )}
        {estado === 'listo' && resultados.length === 0 && (
          <div className="calco vacio">
            <p>
              No aparecieron fotos verticales de «{texto}» en los bancos libres. Prueba con el nombre real o el del grupo, sube una foto tuya, o activa el buscador web en Ajustes para buscar en toda la
              web.
            </p>
          </div>
        )}
        <div className="rejilla">
          {visibles.map((c) => (
            <button
              key={c.id}
              className={`foto ${c.cuerpo && !c.cuerpo.completo ? 'apagada' : ''}`}
              onClick={() => abrir({ tipo: 'foto', candidata: c, artista: artista || texto })}
              title={c.elegida ?? c.titulo}
            >
              <img src={c.miniatura} alt={c.titulo} loading="lazy" referrerPolicy="no-referrer" />
              <span className="pie">
                {c.elegida && <span className="etiqueta lila">Elegida por IA</span>}
                {c.cuerpo && <span className={`etiqueta ${c.cuerpo.completo ? '' : 'gris'}`}>{c.cuerpo.completo ? 'Cuerpo completo' : 'Recortada'}</span>}
                {c.alto > 0 && <span className="etiqueta rosa">hasta {altoImprimibleCm(c.alto)} cm</span>}
                {c.fuente.licencia && <span className="etiqueta gris">{c.fuente.licencia}</span>}
              </span>
            </button>
          ))}
        </div>
      </div>
    </>
  )
}
