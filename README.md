# Standees Studio

App web (PWA) para hacer mini standees de foamicell en casa: busca fotos de cuerpo completo de artistas, idols, youtubers e influencers, las recorta con IA en el propio dispositivo y arma hojas tamaño carta listas para imprimir y cortar con cutter.

## Qué hace

- **Buscar**: Wikimedia Commons y Openverse sin configurar nada; opcionalmente toda la web con Google Programmable Search. Un detector de pose (MediaPipe, en el dispositivo) marca qué fotos muestran a la persona de cabeza a pies.
- **Carga masiva**: arrastra muchas fotos o una carpeta; un detector de personas y de pose (en el dispositivo) separa las de cuerpo completo en individuales y de grupo, y las recorta en lote. En fotos de grupo puede sacar a cada integrante por separado. Con API key, Claude da una segunda revisión.
- **Recortar**: quita el fondo en el dispositivo (ONNX Runtime Web). Opcionalmente duplica la resolución antes (ESRGAN sobre TensorFlow.js).
- **Estudio**: standee con pestaña y base con ranura, sticker, llavero, pin o topper. Borde de color, contorno suavizado para cortar a mano, adornos y nombre en la base.
- **Hoja**: acomoda las piezas en carta con margen de 5 mm y exporta un PDF a 300 DPI.
- **Ventas**: costo y precio sugerido por pieza, pedidos con enlace de WhatsApp y catálogo en imagen.
- **IA opcional con Claude** (API key propia en Ajustes): interpreta búsquedas como «Jungkook con traje negro», elige las mejores fotos y diseña la base según el artista.

Todo se guarda en el navegador (IndexedDB). No hay servidor ni cuentas.

## Catálogo con servidor local (opcional)

`src/components/MediaCatalogModal.jsx` es un buscador en dos niveles (galerías → fotos) que habla con un servidor propio en `http://127.0.0.1:3000` (`server.js`, con express, cors y puppeteer; no forma parte de este repositorio):

- `GET /extract?url=…` → `{ "links": ["https://…"], "images": ["https://…"] }` de la página indicada.
- `GET /proxy-img?url=…` → los bytes de la imagen con `Access-Control-Allow-Origin: *`, para poder usarla en el lienzo.

La dirección del servidor, la de búsqueda y el filtro de galerías son las constantes `PROXY_URL`, `BASE_SEARCH_URL` y `GALLERY_PATH_FILTER` al inicio del componente. El botón «Abrir catálogo» está en la pantalla Buscar; solo funciona con el servidor encendido en la misma computadora.

## Uso

```bash
npm install
npm run dev      # http://localhost:5173, también visible en la red local
npm run build    # genera dist/, sitio estático
npm test
```

En computadora se instala como programa desde Chrome o Edge (icono de instalar en la barra de direcciones). Para instalarla como app en el celular hay que publicarla con HTTPS: `dist/` se puede subir tal cual a cualquier hospedaje de sitios estáticos (Cloudflare Pages, Netlify, Vercel…) con `npm run build` como comando y `dist` como carpeta de salida.

## Notas

- La primera vez que se recorta una foto se descarga el modelo (~90 MB) desde el CDN de la librería y queda en caché. Para servirlo desde tu propio hospedaje, copia `dist/` del paquete `@imgly/background-removal-data@1.4.5` y define `VITE_RUTA_MODELO_FONDO` con su URL al compilar.
- `@imgly/background-removal` tiene licencia AGPL: para uso propio no implica nada, pero si publicas la app para que la usen otras personas tendrás que compartir el código.
- Las API keys se guardan sin cifrar en el navegador y las llamadas salen directo del dispositivo. Úsalas solo en dispositivos propios.
- Las fotos de los bancos libres indican licencia y autor; las del buscador web tienen derechos reservados. Vender productos con la imagen de una persona famosa puede requerir permiso del fotógrafo y de la persona.
