import { useRef, useState } from 'react'
import type { Trabajo, Vista } from '../App'
import MediaCatalogModal, { BASE_CATALOG_URL } from '../components/MediaCatalogModal'
import { elegirMejores, mensajeDeError, planearBusqueda } from '../lib/ai/claude'
import { revisarCuerpo } from '../lib/ai/pose'
import { buscarCommons, buscarOpenverse, buscarWeb, categoriasCommons, enCategoria, esUtil, unir, type Pagina } from '../lib/buscar'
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

/** Una fuente de fotos que se puede seguir pidiendo página por página. */
interface Fuente {
  nombre: string
  pedir: (pagina: number) => Promise<Pagina>
  /** Las fuentes de Commons se piden una tras otra para no saturar su servicio. */
  enFila: boolean
  agotada: boolean
}

export default function Buscar({ abrir, ir }: { abrir: (t: Trabajo) => void; ir: (v: Vista) => void }) {
  const [texto, setTexto] = useState('')
  const [artista, setArtista] = useState('')
  const [resultados, setResultados] = useState<Candidata[]>([])
  const [estado, setEstado] = useState<'inicio' | 'buscando' | 'listo'>('inicio')
  const [revisando, setRevisando] = useState('')
  const [nota, setNota] = useState('')
  const [errores, setErrores] = useState<string[]>([])
  const [soloCompletas, setSoloCompletas] = useState(true)
  const [hayMas, setHayMas] = useState(false)
  const [cargandoMas, setCargandoMas] = useState(false)
  const [enlace, setEnlace] = useState('')
  const [catalogo, setCatalogo] = useState(false)
  const [fuentesActivas, setFuentesActivas] = useState('')
  const [rotas, setRotas] = useState<Set<string>>(new Set())
  const turno = useRef(0)
  const archivo = useRef<HTMLInputElement>(null)
  const sesion = useRef<{ fuentes: Fuente[]; pagina: number; lista: Candidata[]; peticion: string; clave: string }>({ fuentes: [], pagina: 0, lista: [], peticion: '', clave: '' })

  /** Pide una página a todas las fuentes que aún tienen resultados y devuelve solo las fotos nuevas. */
  async function traerPagina(pagina: number, fallos: string[]): Promise<Candidata[]> {
    const s = sesion.current
    const una = async (f: Fuente) => {
      try {
        const r = await f.pedir(pagina)
        f.agotada = !r.mas
        return r.fotos
      } catch (e) {
        f.agotada = true
        fallos.push(`${f.nombre}: ${e instanceof Error ? e.message : 'sin respuesta'}`)
        return []
      }
    }
    const vivas = s.fuentes.filter((f) => !f.agotada)
    const enFila = (async () => {
      const out: Candidata[][] = []
      for (const f of vivas.filter((x) => x.enFila)) out.push(await una(f))
      return out
    })()
    const sueltas = Promise.all(vivas.filter((x) => !x.enFila).map(una))
    const [a, b] = await Promise.all([enFila, sueltas])
    const vistos = new Set(s.lista.map((c) => c.url))
    return unir([...a, ...b]).filter((c) => esUtil(c) && !vistos.has(c.url))
  }

  /** Segunda pasada, en el dispositivo: ¿se ve la persona de cabeza a pies? */
  async function revisar(nuevas: Candidata[], mio: number) {
    const s = sesion.current
    const actualizar = (id: string, cambio: Partial<Candidata>) => {
      s.lista = s.lista.map((c) => (c.id === id ? { ...c, ...cambio } : c))
      if (mio === turno.current) setResultados(s.lista)
    }
    for (let i = 0; i < nuevas.length; i++) {
      if (mio !== turno.current) return actualizar
      setRevisando(`Revisando cuerpo completo: ${i + 1} de ${nuevas.length}`)
      try {
        const img = await cargarImagen(nuevas[i].miniatura)
        actualizar(nuevas[i].id, { cuerpo: await revisarCuerpo(img) })
      } catch (e) {
        // Si falla la carga de una miniatura seguimos; si falla el modelo, se deja de intentar.
        if (!(e instanceof Error && e.message.includes('cargar la imagen'))) {
          setErrores((x) => [...x, 'No se pudo cargar el detector de cuerpo completo; se muestran todas las fotos.'])
          break
        }
      }
    }
    setRevisando('')
    return actualizar
  }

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
    setHayMas(false)
    setRotas(new Set())
    const a = await leerAjustes()
    const fallos: string[] = []
    let libres = [q]
    let web = [`${q} full body`, `${q} 전신 HQ`]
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

    // Las categorías de Commons reúnen todas las fotos de la persona, también las que no la nombran en el archivo.
    let categorias: string[] = []
    try {
      categorias = await categoriasCommons(libres[0])
    } catch {
      // Sin categorías se sigue con la búsqueda por texto.
    }
    const fuentes: Fuente[] = []
    for (const c of categorias) fuentes.push({ nombre: 'Wikimedia Commons', enFila: true, agotada: false, pedir: (p) => buscarCommons(enCategoria(c), p) })
    for (const c of libres) {
      fuentes.push({ nombre: 'Wikimedia Commons', enFila: true, agotada: false, pedir: (p) => buscarCommons(c, p) })
      fuentes.push({ nombre: 'Openverse', enFila: false, agotada: false, pedir: (p) => buscarOpenverse(c, p) })
    }
    const webLista = !!(a.claveGoogle && a.cxGoogle)
    if (a.claveGoogle && !a.cxGoogle) fallos.push('Buscador web apagado: pusiste la API key de Google pero falta el identificador del buscador (cx). Complétalo en Ajustes.')
    if (!a.claveGoogle && a.cxGoogle) fallos.push('Buscador web apagado: falta la API key de Google en Ajustes.')
    setFuentesActivas(`Buscando en Wikimedia Commons, Openverse${webLista ? ' y toda la web (Google)' : ''}.${webLista ? '' : ' El buscador web está apagado.'}`)
    if (webLista) for (const c of web) fuentes.push({ nombre: 'Buscador web', enFila: false, agotada: false, pedir: (p) => buscarWeb(c, a.claveGoogle, a.cxGoogle, p) })
    sesion.current = { fuentes, pagina: 0, lista: [], peticion: q, clave: a.claveAnthropic }

    const nuevas = await traerPagina(0, fallos)
    if (mio !== turno.current) return
    sesion.current.lista = nuevas
    setResultados(nuevas)
    setErrores([...new Set(fallos)])
    setHayMas(fuentes.some((f) => !f.agotada))
    setEstado('listo')

    const actualizar = await revisar(nuevas, mio)
    if (a.claveAnthropic && mio === turno.current) {
      const finalistas = sesion.current.lista.filter((c) => c.cuerpo?.completo !== false)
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

  async function buscarMas() {
    const mio = turno.current
    const s = sesion.current
    setCargandoMas(true)
    const fallos: string[] = []
    const nuevas = await traerPagina(++s.pagina, fallos)
    if (mio !== turno.current) return
    s.lista = [...s.lista, ...nuevas]
    setResultados(s.lista)
    if (fallos.length) setErrores((x) => [...new Set([...x, ...fallos])])
    setHayMas(s.fuentes.some((f) => !f.agotada))
    setCargandoMas(false)
    await revisar(nuevas, mio)
  }

  /** Lee el portapapeles: sirve tanto una imagen copiada como el enlace de una imagen. */
  async function pegar() {
    try {
      for (const item of await navigator.clipboard.read()) {
        const tipo = item.types.find((t) => t.startsWith('image/'))
        if (tipo) return subir(new File([await item.getType(tipo)], 'pegada.png', { type: tipo }))
      }
      const t = (await navigator.clipboard.readText()).trim()
      if (/^https?:\/\//i.test(t)) setEnlace(t)
      else setErrores((x) => [...x, 'En el portapapeles no hay una imagen ni un enlace. Copia la imagen (o su dirección) y vuelve a intentarlo.'])
    } catch {
      setErrores((x) => [...x, 'El navegador no dejó leer el portapapeles. Pega con Ctrl+V o manteniendo presionado el campo del enlace.'])
    }
  }

  const nombreBuscado = (artista || texto).trim()
  const atajos: [string, string][] = nombreBuscado
    ? [
        ['Google Imágenes', `https://www.google.com/search?tbm=isch&tbs=isz:l&q=${encodeURIComponent(`${nombreBuscado} full body`)}`],
        ['Pinterest', `https://www.pinterest.com/search/pins/?q=${encodeURIComponent(`${nombreBuscado} full body`)}`],
        ['Kpopping', `https://www.google.com/search?tbm=isch&tbs=isz:l&q=${encodeURIComponent(`${nombreBuscado} site:kpopping.com`)}`],
        ['Prensa coreana', `https://www.google.com/search?tbm=isch&tbs=isz:l&q=${encodeURIComponent(`${nombreBuscado} 전신 공항`)}`],
      ]
    : []

  function abrirEnlace() {
    const url = enlace.trim()
    if (!/^https?:\/\//i.test(url)) return
    abrir({ tipo: 'foto', artista: artista || texto, candidata: { id: `enlace-${Date.now()}`, miniatura: url, url, ancho: 0, alto: 0, titulo: 'Foto pegada', fuente: { origen: 'web', url, licencia: 'Derechos reservados' } } })
  }

  function subir(f: File | undefined) {
    if (!f) return
    const url = URL.createObjectURL(f)
    // El nombre del archivo casi nunca dice quién es: si no se buscó a nadie, se pregunta al recortar.
    const nombre = artista || texto
    abrir({ tipo: 'foto', artista: nombre, candidata: { id: `propia-${Date.now()}`, miniatura: url, url, ancho: 0, alto: 0, titulo: f.name, fuente: { origen: 'propia' } } })
  }

  const hayRevisadas = resultados.some((c) => c.cuerpo)
  const visibles = [...resultados].sort((a, b) => orden(a) - orden(b)).filter((c) => !rotas.has(c.id) && (!soloCompletas || !hayRevisadas || c.cuerpo?.completo !== false))
  const ocultas = resultados.length - rotas.size - visibles.length

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>¿De quién hacemos el standee?</h1>
          <p>Escribe un artista, idol, youtuber o influencer. Se muestran primero las fotos donde sale de cabeza a pies.</p>
        </div>
        <div className="fila">
          {BASE_CATALOG_URL && (
            <button className="boton" onClick={() => setCatalogo(true)}>
              Abrir catálogo
            </button>
          )}
          <button className="boton menta" onClick={() => ir('lote')}>
            Carga masiva de fotos
          </button>
        </div>
        <MediaCatalogModal
          open={catalogo}
          initialQuery={artista || texto}
          onClose={() => setCatalogo(false)}
          onSelectImage={(imageUrl, extra) => {
            setCatalogo(false)
            abrir({
              tipo: 'foto',
              artista: artista || texto,
              candidata: { id: `catalogo-${Date.now()}`, miniatura: imageUrl, url: imageUrl, ancho: extra.width, alto: extra.height, titulo: extra.title, fuente: { origen: 'web', url: extra.originalUrl, pagina: extra.originalUrl, licencia: 'Derechos reservados' } },
            })
          }}
        />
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

      <div
        className="calco fila"
        style={{ marginTop: 14 }}
        onPaste={(e) => {
          const f = [...e.clipboardData.files].find((x) => x.type.startsWith('image/'))
          if (f) {
            e.preventDefault()
            subir(f)
          }
        }}
      >
        <label className="campo" style={{ flex: '1 1 240px' }}>
          ¿Encontraste la foto en otra página? Pega aquí el enlace de la imagen, o la imagen copiada
          <input value={enlace} onChange={(e) => setEnlace(e.target.value)} placeholder="https://…" inputMode="url" />
        </label>
        <button type="button" className="boton" style={{ alignSelf: 'end' }} onClick={() => void pegar()}>
          Pegar
        </button>
        <button type="button" className="boton principal" style={{ alignSelf: 'end' }} disabled={!/^https?:\/\//i.test(enlace.trim())} onClick={abrirEnlace}>
          Abrir esta foto
        </button>
        {atajos.length > 0 && (
          <div className="fila" style={{ flexBasis: '100%' }}>
            <span className="suave">Buscar «{nombreBuscado}» de cuerpo completo en:</span>
            {atajos.map(([nombre, url]) => (
              <a key={nombre} className="boton chico" href={url} target="_blank" rel="noreferrer">
                {nombre}
              </a>
            ))}
          </div>
        )}
      </div>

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
        {estado === 'listo' && <p className="suave">{fuentesActivas}</p>}
        {estado === 'listo' && resultados.length === 0 && (
          <div className="calco vacio">
            <p>
              No aparecieron fotos verticales de «{texto}» en los bancos libres. Prueba con el nombre real o el del grupo, sube una foto tuya, o búscala con los botones de arriba y pégala aquí.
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
              <img src={c.miniatura} alt={c.titulo} loading="lazy" referrerPolicy="no-referrer" onError={() => setRotas((x) => new Set(x).add(c.id))} />
              <span className="pie">
                {c.elegida && <span className="etiqueta lila">Elegida por IA</span>}
                {c.cuerpo && <span className={`etiqueta ${c.cuerpo.completo ? '' : 'gris'}`}>{c.cuerpo.completo ? 'Cuerpo completo' : 'Recortada'}</span>}
                {c.alto > 0 && <span className="etiqueta rosa">hasta {altoImprimibleCm(c.alto)} cm</span>}
                {c.fuente.licencia && <span className="etiqueta gris">{c.fuente.licencia}</span>}
              </span>
            </button>
          ))}
        </div>
        {estado === 'listo' && hayMas && (
          <button className="boton" style={{ justifySelf: 'center' }} disabled={cargandoMas || !!revisando} onClick={() => void buscarMas()}>
            {cargandoMas ? 'Buscando más…' : 'Buscar más fotos'}
          </button>
        )}
        {estado === 'listo' && hayRevisadas && visibles.length < 6 && !revisando && (
          <p className="aviso">
            Los bancos libres tienen pocas fotos de cuerpo completo de esta persona. {hayMas ? 'Prueba «Buscar más fotos», ' : 'Puedes '}
            quitar el filtro o usar los botones de arriba para buscarla en Google Imágenes, Pinterest o Kpopping y pegarla aquí.
          </p>
        )}
      </div>
    </>
  )
}
