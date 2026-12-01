export type Producto = 'standee' | 'sticker' | 'llavero' | 'pin' | 'topper'
export type Figura = 'corazon' | 'estrella' | 'brillo' | 'flor' | 'nota' | 'luna' | 'lazo' | 'rayo' | 'corona' | 'nube'
export type FormaBase = 'ovalo' | 'nube' | 'corazon' | 'estrella' | 'flor' | 'pastilla'

export interface Fuente {
  origen: 'commons' | 'openverse' | 'web' | 'propia'
  url?: string
  pagina?: string
  autor?: string
  licencia?: string
}

/** Foto ya recortada (PNG con transparencia) guardada en el dispositivo. */
export interface Recorte {
  id: string
  artista: string
  blob: Blob
  ancho: number
  alto: number
  fuente: Fuente
  creado: number
}

export interface Adorno {
  figura: Figura
  /** Posición relativa a la figura: 0–1 dentro de su caja, puede salirse un poco. */
  x: number
  y: number
  /** Tamaño relativo a la altura de la figura. */
  tam: number
  rot: number
  color: string
}

export interface DisenoBase {
  forma: FormaBase
  color: string
  color2: string
  colorTexto: string
  texto: string
  motivo: Figura
  /** De dónde salió la propuesta, para mostrarlo en la interfaz. */
  origen: 'ia' | 'foto' | 'manual'
  nota?: string
}

export interface Diseno {
  id: string
  recorteId: string
  artista: string
  producto: Producto
  /** Altura de la figura en cm (en pines, el diámetro). */
  altoCm: number
  bordeMm: number
  colorBorde: string
  colorBorde2: string
  suavizado: number
  adornos: Adorno[]
  base: DisenoBase
  precio: number
  miniatura?: Blob
  creado: number
}

export interface RenglonHoja {
  disenoId: string
  cantidad: number
}

export type EstadoPedido = 'cotizado' | 'aprobado' | 'impreso' | 'entregado' | 'pagado'

export interface RenglonPedido {
  descripcion: string
  cantidad: number
  precio: number
}

export interface Pedido {
  id: string
  folio: string
  cliente: string
  telefono: string
  renglones: RenglonPedido[]
  anticipo: number
  entrega: string
  estado: EstadoPedido
  notas: string
  creado: number
}

export interface Ajustes {
  marca: string
  claveAnthropic: string
  claveGoogle: string
  cxGoogle: string
  /** Grosor del foamicell: define la ranura de la base y la pestaña. */
  foamMm: number
  margenMm: number
  separacionMm: number
  costoPapel: number
  costoTinta: number
  /** Costo de una placa de foamicell tamaño carta. */
  costoFoam: number
  costoHora: number
  multiplicador: number
}

export const AJUSTES_INICIALES: Ajustes = {
  marca: '',
  claveAnthropic: '',
  claveGoogle: '',
  cxGoogle: '',
  foamMm: 5,
  margenMm: 5,
  separacionMm: 3,
  costoPapel: 2,
  costoTinta: 2,
  costoFoam: 8,
  costoHora: 40,
  multiplicador: 3.5,
}

export interface Candidata {
  id: string
  miniatura: string
  url: string
  ancho: number
  alto: number
  fuente: Fuente
  titulo: string
  /** Resultado del detector de pose: undefined = sin revisar. */
  cuerpo?: { completo: boolean; cobertura: number }
  elegida?: string
}

export const PRODUCTOS: Record<Producto, { nombre: string; altos: number[]; ayuda: string }> = {
  standee: { nombre: 'Standee', altos: [8, 10, 12, 15, 18, 22], ayuda: 'Figura con pestaña y base con ranura' },
  sticker: { nombre: 'Sticker', altos: [5, 7, 9], ayuda: 'Figura con borde, sin base' },
  llavero: { nombre: 'Llavero', altos: [5, 6, 7], ayuda: 'Figura con ojal para la argolla' },
  pin: { nombre: 'Pin', altos: [3.2, 4.4, 5.8], ayuda: 'Círculo para botón; la medida es el diámetro' },
  topper: { nombre: 'Topper', altos: [8, 10, 12], ayuda: 'Figura con espiga para pegar el palito' },
}
