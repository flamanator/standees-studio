import { useEffect, useState } from 'react'
import type { Trabajo, Vista } from '../App'
import { agregarAHoja, borrar, guardar, nuevoId, useTabla } from '../lib/db'
import { PRODUCTOS } from '../lib/types'

export function Miniatura({ blob, alt }: { blob?: Blob; alt: string }) {
  const [url, setUrl] = useState('')
  useEffect(() => {
    if (!blob) return
    const u = URL.createObjectURL(blob)
    setUrl(u)
    return () => URL.revokeObjectURL(u)
  }, [blob])
  return url ? <img src={url} alt={alt} /> : <img alt={alt} />
}

export default function Biblioteca({ abrir, ir }: { abrir: (t: Trabajo) => void; ir: (v: Vista) => void }) {
  const disenos = useTabla('disenos')
  const recortes = useTabla('recortes')
  const [aviso, setAviso] = useState('')

  async function borrarRecorte(id: string) {
    const usados = disenos.filter((d) => d.recorteId === id)
    if (!confirm(usados.length ? `Este recorte se usa en ${usados.length} diseño(s). ¿Borrar el recorte y esos diseños?` : '¿Borrar este recorte?')) return
    for (const d of usados) await borrar('disenos', d.id)
    await borrar('recortes', id)
  }

  return (
    <>
      <header className="cabecera">
        <div>
          <h1>Guardados</h1>
          <p>Todo se guarda en este dispositivo: los recortes y los diseños listos para reimprimir.</p>
        </div>
      </header>
      {aviso && (
        <p className="aviso" role="status" style={{ marginBottom: 14 }}>
          {aviso}
        </p>
      )}
      {disenos.length === 0 && recortes.length === 0 && (
        <div className="calco vacio">
          <p>Todavía no hay nada guardado. Busca una foto y recórtala para crear tu primer standee.</p>
          <button className="boton principal" onClick={() => ir('buscar')}>
            Buscar fotos
          </button>
        </div>
      )}
      {disenos.length > 0 && (
        <section className="columna" style={{ marginBottom: 28 }}>
          <h2>Diseños</h2>
          <div className="rejilla">
            {disenos.map((d) => (
              <div key={d.id} className="foto recortada">
                <button style={{ all: 'unset', cursor: 'pointer', display: 'block', width: '100%' }} onClick={() => abrir({ tipo: 'diseno', disenoId: d.id })} aria-label={`Abrir ${d.artista}`}>
                  <Miniatura blob={d.miniatura} alt="" />
                  <span className="nombre">{d.artista}</span>
                </button>
                <span className="pie">
                  <span className="etiqueta lila">{PRODUCTOS[d.producto].nombre}</span>
                  <span className="etiqueta rosa">{d.altoCm} cm</span>
                </span>
                <span className="pie">
                  <button
                    className="boton chico"
                    onClick={async () => {
                      await agregarAHoja(d.id)
                      setAviso(`«${d.artista}» se agregó a la hoja.`)
                    }}
                  >
                    A la hoja
                  </button>
                  <button className="boton chico" onClick={() => void guardar('disenos', { ...d, id: nuevoId(), creado: Date.now() })}>
                    Duplicar
                  </button>
                  <button className="boton chico plano" onClick={() => confirm(`¿Borrar el diseño «${d.artista}»?`) && void borrar('disenos', d.id)}>
                    Borrar
                  </button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
      {recortes.length > 0 && (
        <section className="columna">
          <h2>Recortes</h2>
          <p className="suave">Fotos ya sin fondo. De cada una puedes sacar standee, sticker, llavero, pin o topper.</p>
          <div className="rejilla">
            {recortes.map((r) => (
              <div key={r.id} className="foto recortada">
                <Miniatura blob={r.blob} alt="" />
                <span className="nombre">{r.artista}</span>
                <span className="pie">
                  <button className="boton chico" onClick={() => abrir({ tipo: 'recorte', recorteId: r.id })}>
                    Nuevo diseño
                  </button>
                  <button className="boton chico plano" onClick={() => void borrarRecorte(r.id)}>
                    Borrar
                  </button>
                </span>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  )
}
