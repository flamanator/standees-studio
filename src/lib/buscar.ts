import type { Candidata } from './types'

const sinEtiquetas = (s: string | undefined) => (s ?? '').replace(/<[^>]+>/g, '').trim()

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))

async function json(url: string) {
  for (let intento = 0; ; intento++) {
    // Los bancos libres limitan las ráfagas. El rechazo llega como 429 o, cuando viene sin
    // cabeceras CORS, como un error de red: en ambos casos se espera y se reintenta.
    const r = await fetch(url).catch(() => null)
    if ((!r || r.status === 429) && intento < 3) {
      await esperar(2000 * (intento + 1))
      continue
    }
    if (!r) throw new Error(`${new URL(url).hostname} no respondió`)
    if (!r.ok) throw new Error(`${new URL(url).hostname} respondió ${r.status}`)
    return r.json()
  }
}

export interface Pagina {
  fotos: Candidata[]
  /** Quedan más resultados en esta fuente. */
  mas: boolean
}
export const POR_PAGINA = 50

const commons = (p: Record<string, string>) => json(`https://commons.wikimedia.org/w/api.php?${new URLSearchParams({ action: 'query', format: 'json', origin: '*', ...p })}`)

/**
 * Categorías de Commons que corresponden a la persona (por ejemplo «Lisa (Thai vocalist)»).
 * Una categoría reúne todas sus fotos, incluidas las de subcategorías por año o evento,
 * aunque el nombre del archivo no mencione a la persona.
 */
export async function categoriasCommons(q: string): Promise<string[]> {
  const d = await commons({ list: 'search', srsearch: q, srnamespace: '14', srlimit: '6' })
  return ((d?.query?.search ?? []) as { title: string }[])
    .map((x) => x.title.replace(/^Category:/, ''))
    .filter((t) => !/signatures?|logos?|albums?|discograph|audio|videos? /i.test(t))
    .slice(0, 2)
}

/** Consulta para traer todo el árbol de una categoría. */
export const enCategoria = (categoria: string) => `deepcategory:"${categoria.replace(/"/g, '')}"`

/** Wikimedia Commons: fotos con licencia libre, casi siempre en alta resolución. */
export async function buscarCommons(consulta: string, pagina = 0): Promise<Pagina> {
  const d = await commons({
    generator: 'search',
    gsrsearch: `${consulta} filetype:bitmap fileh:>700`,
    gsrnamespace: '6',
    gsrlimit: String(POR_PAGINA),
    gsroffset: String(pagina * POR_PAGINA),
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    iiurlwidth: '500',
  })
  const paginas = Object.values(d?.query?.pages ?? {}) as any[]
  const fotos = paginas
    .filter((x) => x.imageinfo?.[0]?.thumburl)
    .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
    .map((x) => {
      const i = x.imageinfo[0]
      const meta = i.extmetadata ?? {}
      return {
        id: `commons-${x.pageid}`,
        miniatura: i.thumburl,
        url: i.url,
        ancho: i.width,
        alto: i.height,
        titulo: String(x.title ?? '').replace(/^File:/, '').replace(/\.\w+$/, ''),
        fuente: {
          origen: 'commons' as const,
          url: i.url,
          pagina: i.descriptionurl,
          autor: sinEtiquetas(meta.Artist?.value),
          licencia: sinEtiquetas(meta.LicenseShortName?.value),
        },
      }
    })
  return { fotos, mas: !!d?.continue }
}

/** Openverse: agrega Flickr y otros bancos con licencias Creative Commons. */
export async function buscarOpenverse(q: string, pagina = 0): Promise<Pagina> {
  const p = new URLSearchParams({ q, page_size: '20', page: String(pagina + 1), aspect_ratio: 'tall', mature: 'false' })
  const d = await json(`https://api.openverse.org/v1/images/?${p}`)
  const fotos = (d.results ?? []).map((x: any) => ({
    id: `openverse-${x.id}`,
    miniatura: x.thumbnail ?? x.url,
    url: x.url,
    ancho: x.width ?? 0,
    alto: x.height ?? 0,
    titulo: x.title ?? '',
    fuente: {
      origen: 'openverse' as const,
      url: x.url,
      pagina: x.foreign_landing_url,
      autor: x.creator ?? '',
      licencia: `CC ${String(x.license ?? '').toUpperCase()} ${x.license_version ?? ''}`.trim(),
    },
  }))
  // Sin cuenta, Openverse solo deja avanzar unas cuantas páginas.
  return { fotos, mas: pagina + 1 < Math.min(d.page_count ?? 1, 10) }
}

/** Buscador web (Google Programmable Search): toda la web, requiere API key y un identificador de buscador. */
export async function buscarWeb(q: string, clave: string, cx: string, pagina = 0): Promise<Pagina> {
  const p = new URLSearchParams({ key: clave, cx, q, searchType: 'image', imgSize: 'xlarge', imgType: 'photo', num: '10', start: String(pagina * 10 + 1), safe: 'active' })
  // Google explica el motivo del rechazo en el cuerpo de la respuesta (API sin activar, cuota, llave inválida).
  const r = await fetch(`https://www.googleapis.com/customsearch/v1?${p}`)
  const d = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error(d?.error?.message ?? `Google respondió ${r.status}`)
  const fotos = (d.items ?? []).map((x: any) => ({
    id: `web-${x.link}`,
    miniatura: x.image?.thumbnailLink ?? x.link,
    url: x.link,
    ancho: x.image?.width ?? 0,
    alto: x.image?.height ?? 0,
    titulo: x.title ?? '',
    fuente: { origen: 'web' as const, url: x.link, pagina: x.image?.contextLink, autor: x.displayLink ?? '', licencia: 'Derechos reservados' },
  }))
  // La API de Google entrega como máximo 100 resultados por consulta.
  return { fotos, mas: !!d.queries?.nextPage && pagina < 9 }
}

/** Una foto sirve como punto de partida si es vertical y tiene resolución para imprimirse. */
export function esUtil(c: Candidata) {
  if (!c.ancho || !c.alto) return true
  return c.alto / c.ancho >= 1.15 && c.alto >= 600
}

export function unir(listas: Candidata[][]): Candidata[] {
  const vistos = new Set<string>()
  const out: Candidata[] = []
  // Intercala las fuentes para que ninguna tape a las demás.
  const largo = Math.max(0, ...listas.map((l) => l.length))
  for (let i = 0; i < largo; i++) {
    for (const l of listas) {
      const c = l[i]
      if (!c || vistos.has(c.url)) continue
      vistos.add(c.url)
      out.push(c)
    }
  }
  return out
}
