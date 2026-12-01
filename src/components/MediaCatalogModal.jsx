import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

/* ------------------------------------------------------------------ */
/* Configuración                                                       */
/* ------------------------------------------------------------------ */

/** Servidor local que hace las consultas al catálogo. */
export const PROXY_URL = import.meta.env.VITE_CATALOG_PROXY_URL ?? 'http://localhost:3001'

/**
 * Dirección de búsqueda del catálogo; el término se agrega al final.
 * Ejemplo: 'https://mi-catalogo.example/search?q='
 */
export const BASE_CATALOG_URL = import.meta.env.VITE_CATALOG_BASE_URL ?? ''

/**
 * Ruta opcional del proxy que devuelve los bytes de una imagen con cabeceras CORS.
 * Se usa solo si el sitio de origen no deja descargar la foto directamente.
 * Déjala en '' si tu proxy no la tiene.
 */
export const IMAGE_PROXY_PATH = '/api/image?url='

/** Reglas de los filtros de impresión. `ratio` = alto / ancho. */
export const FILTROS = {
  todas: { nombre: 'Todas', pasa: () => true },
  photocard: { nombre: 'Photocard', pasa: (d) => d.ratio >= 1.35 && d.ratio <= 1.65 },
  standee: { nombre: 'Standee', pasa: (d) => d.ratio > 1.65 },
  poster: { nombre: 'Poster', pasa: (d) => Math.max(d.ancho, d.alto) >= 1800 },
}

/* ------------------------------------------------------------------ */
/* Contrato con el proxy                                               */
/* ------------------------------------------------------------------ */
// GET /api/search?url=…   → { results: [{ title, cover, url }] }
// GET /api/extract?url=…  → { images: ["https://…", …] }  o  [{ url, thumb }]
// Se aceptan también arreglos sueltos y los nombres alternativos de abajo.

const primero = (obj, claves) => claves.map((k) => obj?.[k]).find((v) => typeof v === 'string' && v)

export function normalizarResultados(json) {
  const lista = Array.isArray(json) ? json : (json?.results ?? json?.albums ?? json?.items ?? json?.data ?? [])
  return lista
    .map((x, i) => ({
      id: `${i}-${primero(x, ['url', 'detailUrl', 'href', 'link']) ?? ''}`,
      titulo: primero(x, ['title', 'name', 'titulo']) ?? 'Sin título',
      portada: primero(x, ['cover', 'coverUrl', 'thumbnail', 'thumb', 'image', 'img']) ?? '',
      detalle: primero(x, ['url', 'detailUrl', 'href', 'link']) ?? '',
    }))
    .filter((x) => x.detalle)
}

export function normalizarFotos(json) {
  const lista = Array.isArray(json) ? json : (json?.images ?? json?.photos ?? json?.items ?? json?.data ?? [])
  const vistas = new Set()
  return lista
    .map((x) => (typeof x === 'string' ? { url: x, miniatura: x } : { url: primero(x, ['url', 'src', 'full', 'image']), miniatura: primero(x, ['thumb', 'thumbnail', 'preview']) }))
    .filter((x) => x.url && !vistas.has(x.url) && vistas.add(x.url))
    .map((x) => ({ url: x.url, miniatura: x.miniatura ?? x.url }))
}

async function pedirJson(ruta, url, signal) {
  let r
  try {
    r = await fetch(`${PROXY_URL}${ruta}?url=${encodeURIComponent(url)}`, { signal })
  } catch (e) {
    if (e.name === 'AbortError') throw e
    throw new Error(`No hay respuesta de ${PROXY_URL}. Revisa que el servidor local esté encendido.`)
  }
  if (!r.ok) throw new Error(`El servidor local respondió ${r.status}.`)
  return r.json()
}

/**
 * Descarga la foto como Blob para poder dibujarla en un lienzo sin bloqueos de CORS.
 * Intenta directo y, si el sitio no lo permite, a través del proxy.
 */
export async function descargarComoBlob(url) {
  const intentos = [url, ...(IMAGE_PROXY_PATH ? [`${PROXY_URL}${IMAGE_PROXY_PATH}${encodeURIComponent(url)}`] : [])]
  for (const destino of intentos) {
    try {
      const r = await fetch(destino)
      if (!r.ok) continue
      const blob = await r.blob()
      if (blob.type.startsWith('image/') || blob.size > 2000) return blob
    } catch {
      // Se prueba el siguiente camino.
    }
  }
  return null
}

/* ------------------------------------------------------------------ */
/* Componente                                                          */
/* ------------------------------------------------------------------ */

const boton = 'inline-flex min-h-11 items-center justify-center rounded-full border-2 border-[#4a2b4f] px-4 font-bold shadow-[0_3px_0_#4a2b4f] transition active:translate-y-[3px] active:shadow-none disabled:cursor-not-allowed disabled:opacity-50'
const ficha = 'min-h-10 rounded-full border-2 px-4 text-sm font-bold'

/**
 * Buscador e importador de fotos desde un catálogo, en dos niveles: resultados y galería.
 *
 * @param {object} props
 * @param {boolean} props.open
 * @param {() => void} props.onClose
 * @param {(imageUrl: string, extra: { blob: Blob | null, originalUrl: string, width: number, height: number, title: string }) => void} props.onSelectImage
 *   `imageUrl` es una URL `blob:` lista para un lienzo cuando la descarga funcionó; si no, la URL original.
 * @param {string} [props.initialQuery]
 */
export default function MediaCatalogModal({ open, onClose, onSelectImage, initialQuery = '' }) {
  const [consulta, setConsulta] = useState(initialQuery)
  const [resultados, setResultados] = useState(null)
  const [album, setAlbum] = useState(null)
  const [fotos, setFotos] = useState([])
  const [medidas, setMedidas] = useState({})
  const [filtro, setFiltro] = useState('todas')
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const [importando, setImportando] = useState('')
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

  function buscar(e) {
    e?.preventDefault()
    const q = consulta.trim()
    if (!q) return
    if (!BASE_CATALOG_URL) return setError('Falta configurar BASE_CATALOG_URL al inicio de MediaCatalogModal.jsx.')
    setAlbum(null)
    void ejecutar(async (signal) => {
      setResultados(normalizarResultados(await pedirJson('/api/search', BASE_CATALOG_URL + q, signal)))
    })
  }

  function abrirAlbum(a) {
    setAlbum(a)
    setFotos([])
    setMedidas({})
    setFiltro('todas')
    void ejecutar(async (signal) => {
      setFotos(normalizarFotos(await pedirJson('/api/extract', a.detalle, signal)))
    })
  }

  // Las medidas reales se conocen cuando el navegador termina de cargar cada foto.
  const medir = (url, img) => setMedidas((m) => (m[url] ? m : { ...m, [url]: { ancho: img.naturalWidth, alto: img.naturalHeight, ratio: img.naturalHeight / img.naturalWidth } }))
  const rota = (url) => setMedidas((m) => ({ ...m, [url]: { rota: true } }))

  const visibles = useMemo(() => fotos.filter((f) => !medidas[f.url]?.rota && (filtro === 'todas' || (medidas[f.url] && FILTROS[filtro].pasa(medidas[f.url])))), [fotos, medidas, filtro])
  const cuenta = (clave) => fotos.filter((f) => medidas[f.url] && !medidas[f.url].rota && FILTROS[clave].pasa(medidas[f.url])).length
  const sinMedir = fotos.filter((f) => !medidas[f.url]).length

  async function usar(f) {
    setImportando(f.url)
    const blob = await descargarComoBlob(f.url)
    setImportando('')
    const d = medidas[f.url] ?? {}
    onSelectImage(blob ? URL.createObjectURL(blob) : f.url, { blob, originalUrl: f.url, width: d.ancho ?? 0, height: d.alto ?? 0, title: album?.titulo ?? '' })
  }

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50 flex items-stretch justify-center bg-[#4a2b4f]/45 p-0 sm:items-center sm:p-6" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" aria-labelledby="catalogo-titulo" className="flex max-h-full w-full max-w-5xl flex-col overflow-hidden bg-[#fff4f7] text-[#4a2b4f] shadow-2xl sm:max-h-[92dvh] sm:rounded-3xl">
        <header className="flex flex-wrap items-center gap-3 border-b-2 border-dashed border-[#d9b3c6] bg-white px-4 py-3 sm:px-6">
          {album && (
            <button type="button" className={`${ficha} border-[#d9b3c6] bg-white`} onClick={() => (cancelar(), setAlbum(null), setError(''))}>
              ← Resultados
            </button>
          )}
          <h2 id="catalogo-titulo" className="min-w-0 flex-1 truncate text-lg">
            {album ? album.titulo : 'Catálogo de fotos'}
          </h2>
          <button type="button" className={`${ficha} border-[#d9b3c6] bg-white`} onClick={onClose}>
            Cerrar
          </button>
        </header>

        {!album && (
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

        {album && fotos.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-4 pt-4 sm:px-6">
            {Object.entries(FILTROS).map(([clave, f]) => (
              <button key={clave} type="button" aria-pressed={filtro === clave} onClick={() => setFiltro(clave)} className={`${ficha} ${filtro === clave ? 'border-[#4a2b4f] bg-[#ffe38a]' : 'border-[#d9b3c6] bg-white'}`}>
                {f.nombre} ({clave === 'todas' ? fotos.length - fotos.filter((x) => medidas[x.url]?.rota).length : cuenta(clave)})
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
            <p className="py-10 text-center text-[#7d6283]" role="status">
              {album ? 'Cargando las fotos del set…' : 'Buscando…'}
            </p>
          )}

          {!album && !cargando && resultados === null && !error && <p className="py-10 text-center text-[#7d6283]">Escribe qué buscas. Verás los sets encontrados y, al abrir uno, sus fotos en alta resolución.</p>}
          {!album && !cargando && resultados?.length === 0 && <p className="py-10 text-center text-[#7d6283]">Sin resultados para «{consulta}». Prueba con otro nombre.</p>}

          {!album && !cargando && resultados?.length > 0 && (
            <ul className="m-0 grid list-none grid-cols-2 p-0 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {resultados.map((a) => (
                <li key={a.id}>
                  <button type="button" onClick={() => abrirAlbum(a)} className="block w-full cursor-pointer rounded-2xl bg-white p-2 text-left shadow-[0_3px_0_rgba(74,43,79,.12)] hover:shadow-[0_3px_0_#ff8fb8]">
                    {a.portada ? <img src={a.portada} alt="" loading="lazy" referrerPolicy="no-referrer" className="aspect-[3/4] w-full rounded-xl bg-[#e3f6ee] object-cover" /> : <div className="aspect-[3/4] w-full rounded-xl bg-[#e3f6ee]" />}
                    <span className="mt-2 line-clamp-2 block px-1 text-sm font-bold">{a.titulo}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {album && !cargando && fotos.length === 0 && !error && <p className="py-10 text-center text-[#7d6283]">Este set no devolvió fotos.</p>}
          {album && fotos.length > 0 && visibles.length === 0 && sinMedir === 0 && <p className="py-10 text-center text-[#7d6283]">Ninguna foto de este set cumple el filtro «{FILTROS[filtro].nombre}».</p>}

          {album && (
            <ul className="m-0 grid list-none grid-cols-2 p-0 gap-4 sm:grid-cols-3 lg:grid-cols-4">
              {/* Todas se cargan desde el inicio (aunque el filtro las oculte) para que el navegador lea su tamaño real. */}
              {fotos.map((f) => {
                const d = medidas[f.url]
                if (d?.rota) return null
                const oculta = !visibles.includes(f)
                return (
                  <li key={f.url} className={`flex flex-col rounded-2xl bg-white p-2 shadow-[0_3px_0_rgba(74,43,79,.12)] ${oculta ? 'hidden' : ''}`}>
                    <img src={f.url} alt="" referrerPolicy="no-referrer" onLoad={(e) => medir(f.url, e.currentTarget)} onError={() => rota(f.url)} className="aspect-[3/4] w-full rounded-xl bg-[#e3f6ee] object-contain" />
                    <p className="px-1 pt-2 text-xs text-[#7d6283]">{d ? `${d.ancho} × ${d.alto} px` : 'Cargando…'}</p>
                    <div className="flex flex-wrap gap-1 px-1 pt-1">
                      {d &&
                        ['photocard', 'standee', 'poster']
                          .filter((k) => FILTROS[k].pasa(d))
                          .map((k) => (
                            <span key={k} className="rounded-full bg-[#a8e6cf] px-2 text-xs font-bold">
                              {FILTROS[k].nombre}
                            </span>
                          ))}
                    </div>
                    <button type="button" disabled={!d || !!importando} onClick={() => void usar(f)} className={`${boton} mt-2 min-h-10 bg-[#ff8fb8] text-sm`}>
                      {importando === f.url ? 'Importando…' : 'Usar en diseño'}
                    </button>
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
