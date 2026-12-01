// Recorte de fondo en el dispositivo (modelo ISNet con ONNX Runtime Web).
// El modelo se descarga la primera vez (~90 MB) y queda guardado en caché.
// VITE_RUTA_MODELO_FONDO permite servirlo desde otro origen (por ejemplo, una copia propia de
// @imgly/background-removal-data); sin ella se usa el CDN de la librería.
export async function quitarFondo(imagen: Blob, progreso?: (texto: string, fraccion: number) => void): Promise<Blob> {
  const { removeBackground } = await import('@imgly/background-removal')
  const ruta = import.meta.env.VITE_RUTA_MODELO_FONDO as string | undefined
  return removeBackground(imagen, {
    model: 'medium',
    ...(ruta ? { publicPath: ruta } : {}),
    output: { format: 'image/png' },
    progress: (clave, actual, total) => {
      const descargando = clave.startsWith('fetch')
      progreso?.(descargando ? 'Descargando el modelo de recorte' : 'Recortando el fondo', total ? actual / total : 0)
    },
  })
}
