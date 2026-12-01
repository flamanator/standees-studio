// Funciones opcionales con Claude: solo se usan si hay una API key guardada en Ajustes.
// La app es estática (sin servidor), así que la llamada sale del navegador con la key del propio usuario.
import Anthropic from '@anthropic-ai/sdk'
import { zodOutputFormat } from '@anthropic-ai/sdk/helpers/zod'
import { z } from 'zod'
import { FIGURAS, FORMAS_BASE } from '../figuras'
import { aLienzo, cargarImagen } from '../imagenes'
import type { Candidata, DisenoBase } from '../types'

const MODELO = 'claude-opus-5-5'

function cliente(clave: string) {
  return new Anthropic({ apiKey: clave, dangerouslyAllowBrowser: true, maxRetries: 1 })
}

export function mensajeDeError(e: unknown): string {
  if (e instanceof Anthropic.AuthenticationError) return 'La API key de Anthropic no es válida. Revísala en Ajustes.'
  if (e instanceof Anthropic.RateLimitError) return 'Se alcanzó el límite de uso de la API. Espera un momento e intenta de nuevo.'
  if (e instanceof Anthropic.APIConnectionError) return 'No hubo conexión con la API de Anthropic.'
  if (e instanceof Anthropic.APIError) return `La API respondió con un error (${e.status ?? 'sin código'}): ${e.message.slice(0, 160)}`
  return e instanceof Error ? e.message : 'Error desconocido'
}

async function pedir<T extends z.ZodType>(clave: string, esquema: T, system: string, content: Anthropic.Beta.BetaContentBlockParam[] | string) {
  const r = await cliente(clave).beta.messages.parse({
    model: MODELO,
    max_tokens: 4000,
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
    output_config: { effort: 'low', format: zodOutputFormat(esquema) },
    system,
    messages: [{ role: 'user', content }],
  })
  if (r.stop_reason === 'refusal') throw new Error('El modelo no pudo atender esta solicitud.')
  if (!r.parsed_output) throw new Error('La respuesta del modelo llegó incompleta.')
  return r.parsed_output as z.infer<T>
}

const Plan = z.object({
  artista: z.string().describe('Nombre artístico canónico, como lo escribe la propia persona o grupo'),
  grupo: z.string().describe('Grupo o canal al que pertenece; cadena vacía si no aplica'),
  consultas_libres: z.array(z.string()).describe('2 a 3 búsquedas cortas para Wikimedia Commons y Openverse: nombre y alias, sin adjetivos'),
  consultas_web: z.array(z.string()).describe('2 a 3 búsquedas para un buscador de imágenes, en inglés, que favorezcan fotos de cuerpo completo y alta resolución'),
  nota: z.string().describe('Una frase en español sobre cómo interpretaste la petición'),
})
export type PlanBusqueda = z.infer<typeof Plan>

export function planearBusqueda(clave: string, peticion: string) {
  return pedir(
    clave,
    Plan,
    'Ayudas a encontrar fotos de cuerpo completo de artistas, idols de K-pop, youtubers e influencers para hacer figuras recortables (standees). ' +
      'A partir de lo que escribe la persona, identifica de quién habla y arma búsquedas. Los bancos libres indexan por nombre, así que ahí conviene el nombre artístico, el nombre real o el grupo, sin descripciones. ' +
      'En el buscador web sí sirven términos como "full body", "airport fashion", "red carpet", "stage" o la prenda que pidieron. Si el nombre es ambiguo, elige la figura pública más conocida y dilo en la nota.',
    peticion,
  )
}

const Base = z.object({
  forma: z.enum(FORMAS_BASE as [string, ...string[]]),
  color: z.string().describe('Color principal en hexadecimal #rrggbb'),
  color2: z.string().describe('Segundo color del degradado en hexadecimal #rrggbb'),
  texto_claro: z.boolean().describe('true si el nombre debe ir en blanco, false si en tinta oscura'),
  texto: z.string().describe('Texto para la base, máximo 14 caracteres: el nombre artístico como lo escribe la persona'),
  motivo: z.enum(FIGURAS as [string, ...string[]]),
  nota: z.string().describe('Una frase en español que explique de dónde sale el diseño'),
})

export async function disenarBase(clave: string, artista: string, coloresFoto: string[]): Promise<DisenoBase> {
  const r = await pedir(
    clave,
    Base,
    'Diseñas la base de un mini standee de foamicell para fans. La base es una pieza pequeña (unos 6 × 3.5 cm) con degradado de dos colores, un motivo repetido en blanco y el nombre. ' +
      'Personalízala según de quién es: colores oficiales del artista, del grupo o del fandom, el color de su lightstick, el símbolo que lo representa o la estética de su era más reconocible. ' +
      'Si no reconoces a la persona, básate en los colores de la foto. Usa colores pastel o medios, con buen contraste para el nombre.',
    `Artista: ${artista}\nColores dominantes de la foto: ${coloresFoto.join(', ') || 'sin datos'}`,
  )
  const hex = (v: string, respaldo: string) => (/^#[0-9a-f]{6}$/i.test(v) ? v.toLowerCase() : respaldo)
  return {
    forma: r.forma as DisenoBase['forma'],
    color: hex(r.color, '#ffc2d9'),
    color2: hex(r.color2, '#c9b6ff'),
    colorTexto: r.texto_claro ? '#ffffff' : '#4a2b4f',
    texto: r.texto.slice(0, 18),
    motivo: r.motivo as DisenoBase['motivo'],
    origen: 'ia',
    nota: r.nota,
  }
}

const Seleccion = z.object({
  mejores: z
    .array(z.object({ numero: z.number().describe('Número de la foto, empezando en 1'), razon: z.string().describe('Motivo en pocas palabras, en español') }))
    .describe('Hasta 4 fotos, de mejor a peor'),
})

/** Pide al modelo que mire las miniaturas y elija las que mejor sirven para standee. */
export async function elegirMejores(clave: string, peticion: string, candidatas: Candidata[]) {
  // Las miniaturas se envían como datos (no como URL): varios bancos de fotos no dejan
  // que un servidor externo las descargue, y así la petición no depende de ellos.
  const lote: Candidata[] = []
  const contenido: Anthropic.Beta.BetaContentBlockParam[] = []
  for (const c of candidatas.slice(0, 10)) {
    try {
      const chica = aLienzo(await cargarImagen(c.miniatura), 512)
      const data = chica.toDataURL('image/jpeg', 0.8).split(',')[1]
      if (!data) continue
      lote.push(c)
      contenido.push({ type: 'text', text: `Foto ${lote.length} (${c.ancho}×${c.alto} px)` })
      contenido.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data } })
    } catch {
      // Miniatura ilegible: se deja fuera de la selección.
    }
  }
  if (lote.length < 2) return new Map<string, string>()
  contenido.push({ type: 'text', text: `Petición: ${peticion}` })
  const r = await pedir(
    clave,
    Seleccion,
    'Eliges fotos para convertirlas en standees recortados. Sirve una foto donde la persona pedida aparece sola, de cuerpo completo (de la cabeza a los pies, sin cortes), ' +
      'nítida, bien iluminada, sin objetos ni personas que la tapen y con una pose que se pueda recortar a mano. Respeta lo que pide la persona (vestuario, época, pose). Si ninguna sirve, devuelve la lista vacía.',
    contenido,
  )
  const elegidas = new Map<string, string>()
  for (const m of r.mejores) {
    const c = lote[m.numero - 1]
    if (c) elegidas.set(c.id, m.razon)
  }
  return elegidas
}

const Revision = z.object({
  fotos: z.array(
    z.object({
      numero: z.number().describe('Número de la foto, empezando en 1'),
      personas: z.number().describe('Cuántas personas aparecen como sujeto de la foto'),
      completas: z.number().describe('Cuántas de ellas se ven de la cabeza a los pies, sin cortes ni nada que las tape'),
      sirve: z.boolean().describe('true si se puede recortar un buen standee de esta foto'),
      motivo: z.string().describe('Máximo 8 palabras en español: por qué sirve o no'),
    }),
  ),
})
export interface Veredicto {
  personas: number
  completas: number
  sirve: boolean
  motivo: string
}

/**
 * Segunda opinión sobre un lote de fotos: cuenta personas de cuerpo completo y dice si sirven
 * para standee. No identifica a nadie; el nombre lo pone quien usa la app.
 */
export async function revisarLote(clave: string, fotos: { id: string; jpegBase64: string }[]): Promise<Map<string, Veredicto>> {
  const contenido: Anthropic.Beta.BetaContentBlockParam[] = []
  fotos.forEach((f, i) => {
    contenido.push({ type: 'text', text: `Foto ${i + 1}` })
    contenido.push({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: f.jpegBase64 } })
  })
  contenido.push({ type: 'text', text: `Evalúa las ${fotos.length} fotos, una entrada por foto.` })
  const r = await pedir(
    clave,
    Revision,
    'Clasificas fotos para convertirlas en standees recortados de foamicell. Para cada foto cuenta las personas que son el sujeto y cuántas se ven de cuerpo completo: ' +
      'de la cabeza a los pies, con ambos pies dentro del cuadro, sin que el borde de la foto, otra persona o un objeto les tape una parte grande del cuerpo. ' +
      'Una foto sirve si al menos una persona está de cuerpo completo, nítida y bien iluminada, y su silueta se puede separar del fondo. ' +
      'No sirven: retratos, medio cuerpo, sentadas con las piernas cortadas, fotos borrosas, collages, capturas con texto encima. No identifiques a las personas ni des nombres.',
    contenido,
  )
  const out = new Map<string, Veredicto>()
  for (const v of r.fotos) {
    const f = fotos[v.numero - 1]
    if (f) out.set(f.id, { personas: v.personas, completas: v.completas, sirve: v.sirve, motivo: v.motivo })
  }
  return out
}
