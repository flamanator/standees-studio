import type { Candidata } from './types'

const sinEtiquetas = (s: string | undefined) => (s ?? '').replace(/<[^>]+>/g, '').trim()

async function json(url: string) {
  const r = await fetch(url)
  if (!r.ok) throw new Error(`${new URL(url).hostname} respondió ${r.status}`)
  return r.json()
}

/** Wikimedia Commons: fotos con licencia libre, casi siempre en alta resolución. */
export async function buscarCommons(q: string): Promise<Candidata[]> {
  const p = new URLSearchParams({
    action: 'query',
    format: 'json',
    origin: '*',
    generator: 'search',
    gsrsearch: `${q} filetype:bitmap`,
    gsrnamespace: '6',
    gsrlimit: '40',
    prop: 'imageinfo',
    iiprop: 'url|size|extmetadata',
    iiurlwidth: '480',
  })
  const d = await json(`https://commons.wikimedia.org/w/api.php?${p}`)
  const paginas = Object.values(d?.query?.pages ?? {}) as any[]
  return paginas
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
}

/** Openverse: agrega Flickr y otros bancos con licencias Creative Commons. */
export async function buscarOpenverse(q: string): Promise<Candidata[]> {
  const p = new URLSearchParams({ q, page_size: '20', aspect_ratio: 'tall', mature: 'false' })
  const d = await json(`https://api.openverse.org/v1/images/?${p}`)
  return (d.results ?? []).map((x: any) => ({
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
}

/** Buscador web (Google Programmable Search): toda la web, requiere API key y un identificador de buscador. */
export async function buscarWeb(q: string, clave: string, cx: string): Promise<Candidata[]> {
  const p = new URLSearchParams({ key: clave, cx, q, searchType: 'image', imgSize: 'xlarge', num: '10', safe: 'active' })
  const d = await json(`https://www.googleapis.com/customsearch/v1?${p}`)
  return (d.items ?? []).map((x: any, i: number) => ({
    id: `web-${i}-${x.link}`,
    miniatura: x.image?.thumbnailLink ?? x.link,
    url: x.link,
    ancho: x.image?.width ?? 0,
    alto: x.image?.height ?? 0,
    titulo: x.title ?? '',
    fuente: { origen: 'web' as const, url: x.link, pagina: x.image?.contextLink, autor: x.displayLink ?? '', licencia: 'Derechos reservados' },
  }))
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
