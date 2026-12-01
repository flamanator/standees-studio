import { openDB, type IDBPDatabase } from 'idb'
import { useEffect, useState, useSyncExternalStore } from 'react'
import { AJUSTES_INICIALES, type Ajustes, type Diseno, type Pedido, type Recorte, type RenglonHoja } from './types'

type Tablas = { recortes: Recorte; disenos: Diseno; pedidos: Pedido }
type Tabla = keyof Tablas

let promesa: Promise<IDBPDatabase> | null = null
function bd() {
  promesa ??= openDB('standees-studio', 1, {
    upgrade(d) {
      d.createObjectStore('recortes', { keyPath: 'id' })
      d.createObjectStore('disenos', { keyPath: 'id' })
      d.createObjectStore('pedidos', { keyPath: 'id' })
      d.createObjectStore('kv')
    },
  })
  return promesa
}

const oyentes = new Set<() => void>()
let version = 0
function avisar() {
  version++
  oyentes.forEach((f) => f())
}
function suscribir(f: () => void) {
  oyentes.add(f)
  return () => oyentes.delete(f)
}

export const nuevoId = () => crypto.randomUUID()

export async function guardar<T extends Tabla>(tabla: T, valor: Tablas[T]) {
  await (await bd()).put(tabla, valor)
  avisar()
}
export async function borrar(tabla: Tabla, id: string) {
  await (await bd()).delete(tabla, id)
  avisar()
}
export async function leer<T extends Tabla>(tabla: T, id: string): Promise<Tablas[T] | undefined> {
  return (await bd()).get(tabla, id)
}
export async function todos<T extends Tabla>(tabla: T): Promise<Tablas[T][]> {
  const filas = (await (await bd()).getAll(tabla)) as Tablas[T][]
  return filas.sort((a, b) => b.creado - a.creado)
}

/** Lista viva de una tabla: se vuelve a leer cada vez que algo cambia. */
export function useTabla<T extends Tabla>(tabla: T): Tablas[T][] {
  const v = useSyncExternalStore(suscribir, () => version)
  const [filas, setFilas] = useState<Tablas[T][]>([])
  useEffect(() => {
    let vivo = true
    todos(tabla).then((f) => vivo && setFilas(f))
    return () => {
      vivo = false
    }
  }, [tabla, v])
  return filas
}

async function leerKv<T>(clave: string, inicial: T): Promise<T> {
  const v = await (await bd()).get('kv', clave)
  return v === undefined ? inicial : (v as T)
}
async function escribirKv<T>(clave: string, valor: T) {
  await (await bd()).put('kv', valor, clave)
  avisar()
}

/** Valor suelto persistente (ajustes, hoja en curso). */
export function useKv<T>(clave: string, inicial: T): [T, (v: T) => void, boolean] {
  const v = useSyncExternalStore(suscribir, () => version)
  const [valor, setValor] = useState<T>(inicial)
  const [listo, setListo] = useState(false)
  useEffect(() => {
    let vivo = true
    leerKv(clave, inicial).then((x) => {
      if (!vivo) return
      setValor(x)
      setListo(true)
    })
    return () => {
      vivo = false
    }
    // `inicial` es constante por clave
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, v])
  return [
    valor,
    (nuevo: T) => {
      setValor(nuevo)
      void escribirKv(clave, nuevo)
    },
    listo,
  ]
}

export function useAjustes(): [Ajustes, (a: Ajustes) => void, boolean] {
  const [a, set, listo] = useKv<Ajustes>('ajustes', AJUSTES_INICIALES)
  return [{ ...AJUSTES_INICIALES, ...a }, set, listo]
}
export const leerAjustes = async (): Promise<Ajustes> => ({ ...AJUSTES_INICIALES, ...(await leerKv('ajustes', AJUSTES_INICIALES)) })

export function useHoja() {
  return useKv<RenglonHoja[]>('hoja', [])
}
export async function agregarAHoja(disenoId: string, cantidad = 1) {
  const hoja = await leerKv<RenglonHoja[]>('hoja', [])
  const r = hoja.find((x) => x.disenoId === disenoId)
  if (r) r.cantidad += cantidad
  else hoja.push({ disenoId, cantidad })
  await escribirKv('hoja', hoja)
}
