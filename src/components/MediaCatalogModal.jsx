import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

/* ------------------------------------------------------------------ */
/* Configuración                                                       */
/* ------------------------------------------------------------------ */

/** Servidor local (server.js) con las rutas /extract y /proxy-img. */
export const PROXY_URL = 'http://127.0.0.1:3000'

/** Dirección de búsqueda; el término se agrega al final. */
export const BASE_SEARCH_URL = 'https://kpopping.com/kpics/search?q='

/** Solo los enlaces que contengan esta ruta se consideran galerías. */
export const GALLERY_PATH_FILTER = '/kpics/'

/** Lado mínimo, en píxeles, para que una foto no se descarte como icono o miniatura. */
export const MIN_SIDE_PX = 400

/** Reglas de los filtros de impresión. `ratio` = alto / ancho. */
export const FILTROS = {
  todas: { nombre: 'Todas', pasa: () => true },
  photocard: { nombre: 'Photocard', pasa: (d) => d.alto > d.ancho && d.ratio >= 1.35 && d.ratio <= 1.65 },
  standee: { nombre: 'Standee', pasa: (d) => d.ratio > 1.65 },
  poster: { nombre: 'Poster', pasa: (d) => d.ancho >= 1800 || d.alto >= 1800 },
}

/* ------------------------------------------------------------------ */
/* Utilidades                                                          */
/* ------------------------------------------------------------------ */

/** Envuelve la dirección de una imagen para que pase por el proxy con cabeceras CORS. */
export const proxiedImageUrl = (imgUrl) => `${PROXY_URL}/proxy-img?url=${encodeURIComponent(imgUrl)}`

const sinAncla = (url) => url.split('#')[0]

/** Título legible a partir de la dirección de una galería: «…/kpics/240101-Mina-at-Event» → «240101 Mina At Event». */
export function tituloDesdeUrl(url) {
  try {
    const partes = new URL(url).pathname.split('/').filter(Boolean)
    const ultimo = decodeURIComponent(partes[partes.length - 1] ?? '')
    const texto = ultimo
      .replace(/\.(html?|php)$/i, '')
      .replace(/[-_+]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
    return texto ? texto.replace(/(^|\s)\p{Ll}/gu, (l) => l.toUpperCase()) : url
  } catch {
    return url
  }
}

/** De los enlaces de la página de búsqueda, deja solo las galerías, sin repetir. */
export function filtrarGalerias(links, searchUrl) {
  const rutaBusqueda = new URL(searchUrl).pathname
  const vistas = new Set()
  const galerias = []
  for (const link of Array.isArray(links) ? links : []) {
    if (typeof link !== 'string' || !link.includes(GALLERY_PATH_FILTER)) continue
    const url = sinAncla(link)
    let ruta
    try {
      ruta = new URL(url).pathname
    } catch {
      continue
    }
    // Fuera la propia búsqueda (también sus páginas y variantes) y la portada de la sección.
    if (url === sinAncla(searchUrl) || ruta === rutaBusqueda || ruta.replace(/\/$/, '') === GALLERY_PATH_FILTER.replace(/\/$/, '')) continue
    if (vistas.has(url)) continue
    vistas.add(url)
    galerias.push({ url, titulo: tituloDesdeUrl(url) })
  }
  return galerias
}

async function extraer(url, signal) {
  let r
  try {
    r = await fetch(`${PROXY_URL}/extract?url=${encodeURIComponent(url)}`, { signal })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new Error(`No hay respuesta de ${PROXY_URL}. Revisa que el servidor local esté encendido (node server.js).`)
  }
  const json = await r.json().catch(() => null)
  if (!r.ok) throw new Error(json?.error ?? `El servidor local respondió ${r.status}.`)
  return json ?? {}
}

/* ------------------------------------------------------------------ */
/* Componente                                                          */
/* ------------------------------------------------------------------ */

const boton = 'inline-flex min-h-11 items-center justify-center rounded-full border-2 border-[#4a2b4f] px-4 font-bold shadow-[0_3px_0_#4a2b4f] transition active:translate-y-[3px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-50'
const ficha = 'min-h-10 rounded-full border-2 px-4 text-sm font-bold'
const aviso = 'py-10 text-center text-[#7d6283]'

/**
 * Buscador e importador de fotos en dos niveles: galerías encontradas y fotos de la galería.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {(proxiedUrl: string, extra: { originalUrl: string, width: number, height: number, title: string }) => void} props.onSelectImage
 *   `proxiedUrl` ya viene envuelta en `/proxy-img?url=…`, lista para cargarse en un lienzo.
 * @param {string} [props.initialQuery]
 */
export default function MediaCatalogModal({ open, onClose, onSelectImage, initialQuery = '' }) {
  const [consulta, setConsulta] = useState(initialQuery)
  const [galerias, setGalerias] = useState(null)
  const [paginaVacia, setPaginaVacia] = useState('')
  const [galeria, setGaleria] = useState(null)
  const [fotos, setFotos] = useState([])
  const [medidas, setMedidas] = useState({})
  const [filtro, setFiltro] = useState('todas')
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const peticion = useRef(null)
  const campo = useRef(null)

  const cancelar = () => peticion.current?.abort()

  useEffect(() => {
    if (!open) return
    setConsulta(initialQuery)
    campo.current?.focus()
    const tecla = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', tecla)
    return () => {
      window.removeEventListener('keydown', tecla)
      cancelar()
    }
  }, [open, initialQuery, onClose])

  const ejecutar = useCallback(async (tarea) => {
    cancelar()
    const control = new AbortController()
    peticion.current = control
    setCargando(true)
    setError('')
    try {
      await tarea(control.signal)
    } catch (e) {
      if (e.name !== 'AbortError') setError(e.message)
    } finally {
      if (peticion.current === control) setCargando(false)
    }
  }, [])

  // Nivel 1: galerías que devuelve la búsqueda.
  function buscar(e) {
    e?.preventDefault()
    const q = consulta.trim()
    if (!q) return
    setGaleria(null)
    void ejecutar(async (signal) => {
      const searchUrl = BASE_SEARCH_URL + q
      const json = await extraer(searchUrl, signal)
      const encontradas = filtrarGalerias(json.links, searchUrl)
      setPaginaVacia(encontradas.length ? '' : (json.title ?? ''))
      setGalerias(encontradas)
    })
  }

  // Nivel 2: fotos de la galería elegida.
  function abrirGaleria(g) {
    setGaleria(g)
    setFotos([])
    setMedidas({})
    setFiltro('todas')
    void ejecutar(async (signal) => {
      const json = await extraer(g.url, signal)
      const urls = (Array.isArray(json.images) ? json.images : []).filter((u) => typeof u === 'string' && /^https?:/i.test(u))
      setFotos([...new Set(urls)].map((url) => ({ url, proxied: proxiedImageUrl(url) })))
    })
  }

  function volver() {
    cancelar()
    setGaleria(null)
    setFotos([])
    setError('')
    setCargando(false)
  }

  // Las medidas reales se conocen cuando el navegador termina de cargar cada foto.
  const medir = (url, img) => {
    const ancho = img.naturalWidth
    const alto = img.naturalHeight
    setMedidas((m) => (m[url] ? m : { ...m, [url]: { ancho, alto, ratio: alto / ancho, valida: ancho >= MIN_SIDE_PX && alto >= MIN_SIDE_PX } }))
  }
  const descartar = (url) => setMedidas((m) => ({ ...m, [url]: { valida: false } }))

  const validas = useMemo(() => fotos.filter((f) => medidas[f.url]?.valida), [fotos, medidas])
  const sinMedir = fotos.filter((f) => !medidas[f.url]).length
  const cuenta = (clave) => validas.filter((f) => FILTROS[clave].pasa(medidas[f.url])).length
  const visibles = cuenta(filtro)

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-[#4a2b4f]/45 p-0 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="catalogo-titulo" className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden bg-[#fff4f7] text-[#4a2b4f] shadow-2xl sm:max-h-[92dvh] sm:rounded-3xl">
        <header className="flex flex-wrap items-center gap-3 border-b-2 border-dashed border-[#d9b3c6] bg-white px-4 py-3 sm:px-6">
          {galeria && (
            <button type="button" className={`${ficha} border-[#d9b3c6] bg-white`} onClick={volver}>
              ← Galerías
            </button>
          )}
          <h2 id="catalogo-titulo" className="min-w-0 flex-1 truncate text-lg">
            {galeria ? galeria.titulo : 'Catálogo de fotos'}
          </h2>
          <button type="button" className={`${ficha} border-[#d9b3c6] bg-white`} onClick={onClose}>
            Cerrar
          </button>
        </header>

        {!galeria && (
          <form onSubmit={buscar} className="flex flex-wrap gap-3 px-4 pt-4 sm:px-6">
            <input
              ref={campo}
              value={consulta}
              onChange={(e) => setConsulta(e.target.value)}
              placeholder="Artista, grupo o evento"
              aria-label="Buscar en el catálogo"
              enterKeyHint="search"
              className="min-h-11 min-w-0 flex-1 rounded-2xl border-2 border-[#d9b3c6] bg-white px-4"
            />
            <button className={`${boton} bg-[#ff8fb8]`} disabled={cargando || !consulta.trim()}>
              {cargando ? 'Buscando…' : 'Buscar'}
            </button>
          </form>
        )}

        {galeria && fotos.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 sm:px-6">
            {Object.entries(FILTROS).map(([clave, f]) => (
              <button key={clave} type="button" aria-pressed={filtro === clave} onClick={() => setFiltro(clave)} className={`${ficha} ${filtro === clave ? 'border-[#4a2b4f] bg-[#ffe38a]' : 'border-[#d9b3c6] bg-white'}`}>
                {f.nombre} ({cuenta(clave)})
              </button>
            ))}
            {sinMedir > 0 && (
              <span className="text-sm text-[#7d6283]" role="status">
                Midiendo {sinMedir} foto(s)…
              </span>
            )}
          </div>
        )}

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6">
          {error && <p className="mb-4 rounded-2xl bg-[#ffd3d3] px-4 py-3 text-sm">{error}</p>}
          {cargando && (
            <p className={aviso} role="status">
              {galeria ? 'Abriendo la galería…' : 'Buscando galerías…'} Puede tardar unos segundos.
            </p>
          )}

          {/* Nivel 1: galerías */}
          {!galeria && !cargando && galerias === null && !error && <p className={aviso}>Escribe qué buscas. Verás las galerías encontradas y, al abrir una, sus fotos.</p>}
          {!galeria && !cargando && galerias?.length === 0 && !error && (
            <p className={aviso}>
              Sin galerías para «{consulta}».
              {paginaVacia && <> La página que respondió se titula «{paginaVacia}»; si no es la de resultados, el sitio pudo haber bloqueado la consulta.</>}
            </p>
          )}
          {!galeria && !cargando && galerias?.length > 0 && (
            <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-2 lg:grid-cols-3">
              {galerias.map((g) => (
                <li key={g.url}>
                  <button type="button" onClick={() => abrirGaleria(g)} title={g.url} className="block h-full w-full cursor-pointer rounded-2xl border-0 bg-white p-4 text-left text-[#4a2b4f] shadow-[0_3px_0_rgba(74,43,79,.12)] hover:shadow-[0_3px_0_#ff8fb8]">
                    <span className="line-clamp-2 block font-bold">{g.titulo}</span>
                    <span className="mt-1 block truncate text-xs text-[#7d6283]">{new URL(g.url).pathname}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {/* Nivel 2: fotos */}
          {galeria && !cargando && !error && fotos.length === 0 && <p className={aviso}>Esta galería no devolvió fotos.</p>}
          {galeria && fotos.length > 0 && sinMedir === 0 && visibles === 0 && <p className={aviso}>{validas.length === 0 ? `Ninguna foto de esta galería mide al menos ${MIN_SIDE_PX} px por lado.` : `Ninguna foto cumple el filtro «${FILTROS[filtro].nombre}».`}</p>}

          {galeria && fotos.length > 0 && (
            <ul className="m-0 grid list-none grid-cols-2 gap-4 p-0 sm:grid-cols-3 lg:grid-cols-4">
              {/* Todas se cargan desde el inicio (aunque queden ocultas) para que el navegador lea su tamaño real. */}
              {fotos.map((f) => {
                const d = medidas[f.url]
                const oculta = !d?.valida || !FILTROS[filtro].pasa(d)
                return (
                  <li key={f.url} className={`flex flex-col rounded-2xl bg-white p-2 shadow-[0_3px_0_rgba(74,43,79,.12)] ${oculta ? 'hidden' : ''}`}>
                    <img src={f.proxied} crossOrigin="anonymous" alt="" decoding="async" onLoad={(e) => medir(f.url, e.currentTarget)} onError={() => descartar(f.url)} className="aspect-[3/4] w-full rounded-xl bg-[#e3f6ee] object-contain" />
                    {d?.valida && (
                      <>
                        <p className="px-1 pt-2 text-xs text-[#7d6283]">
                          {d.ancho}x{d.alto}
                        </p>
                        <div className="flex flex-wrap gap-1 px-1 pt-1">
                          {['photocard', 'standee', 'poster']
                            .filter((k) => FILTROS[k].pasa(d))
                            .map((k) => (
                              <span key={k} className="rounded-full bg-[#a8e6cf] px-2 text-xs font-bold">
                                {FILTROS[k].nombre}
                              </span>
                            ))}
                        </div>
                        <button type="button" onClick={() => onSelectImage(f.proxied, { originalUrl: f.url, width: d.ancho, height: d.alto, title: galeria.titulo })} className={`${boton} mt-auto min-h-10 bg-[#ff8fb8] text-sm`}>
                          Usar en diseño
                        </button>
                      </>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  )
}
