# Conexión con Google (fichas, Search Console y Analytics)

La Suite usa una sola cuenta de Google (la que gestiona las fichas y tiene acceso a Search Console y GA4), conectada por OAuth (fichas, Search Console, GA4 y Merchant Center) desde **Conexión con Google** (`/conexion-google`). El permiso permanente (refresh token) y qué ficha/propiedad corresponde a cada negocio se guardan en Upstash KV (`google-conexion`, `google-ajustes`).

## Qué hace
- **Datos de Google** (`/datos-google`): ficha (Business Profile Performance API), Search Console (Search Analytics) y GA4 (Data API). Por defecto 28 días comparados con los 28 anteriores. La posición media no se muestra con menos de 100 impresiones.
- **Panel SEO semanal** (`/seo-semanal`): los dos negocios a la vez, últimos 7 días (terminando hace 3) frente a los 7 anteriores, con botón para ir semanas atrás. Posiciones de las palabras clave que se siguen (Search Console; la lista se edita en el panel y se guarda en KV `seo-semanal-palabras`), las que más suben y bajan, visitas orgánicas (GA4, canal «Organic Search»), y llamadas y WhatsApp: de la ficha (`CALL_CLICKS`, `MESSAGING_CLICKS`) y de la web (eventos de GA4 cuyo nombre lleva whatsapp, llamada, teléfono, phone o call). Cada bloque falla por separado. Posiciones de DinoRANK (módulo Tracking, `app/_google/dinorank.ts`): `POST https://api.dinorank.com/api/v1/tracking` con `X-API-Key` (variable `DINORANK_API_KEY` en Vercel; se crea en DinoRANK › Perfil › API) y el dominio de la propiedad de Search Console. Su documentación (https://api.dinorank.com/docs/docs.html) no describe la respuesta, así que se lee de forma tolerante; si no la reconoce, el panel enseña una muestra para ajustar la lectura. Arriba de cada negocio salen **avisos**: lo que cae un 20 % o más (si la semana anterior había al menos 10: llamadas y WhatsApp de ficha y web, sesiones, clics, ingresos) y las palabras que salen del top 10 (las seguidas en Search Console y las de DinoRANK). Panel **«Qué página tocar»**: búsquedas en el puesto 4–15 con 100 impresiones o más (Search Console, con la página que sale) y palabras de DinoRANK en el puesto 4–15 por búsquedas al mes. **WhatsApp y teléfono de la web**: si la web no tiene un evento propio, se cuentan los `click` de la medición mejorada de GA4 cuyo `linkUrl` es wa.me, whatsapp o `tel:`. La medición mejorada solo guarda enlaces a otras webs, así que los `tel:` necesitan una etiqueta en Tag Manager: activador «Clic: solo enlaces» con «Click URL empieza por tel:» y etiqueta «Evento de GA4» llamada `llamada_telefono` (con `link_url` = {{Click URL}}).
- **Responder reseñas de Google**: lista las reseñas reales de la ficha (My Business API v4), la IA redacta la respuesta, se edita y se publica (o se cambia/borra) en Google.
- **Post para Google Business**: el texto se puede editar y publicar como novedad en la ficha (localPosts, sin foto).

## Configuración (una vez)
1. **Google Cloud** (console.cloud.google.com), con la cuenta de la empresa: crear un proyecto «Suite Aquatherapia».
2. **APIs y servicios → Biblioteca**, activar:
   - Google Search Console API
   - Google Analytics Data API y Google Analytics Admin API
   - Merchant API (para «Comparar con la competencia»: visibilidad frente a la competencia de Merchant Center)
   - My Business Account Management API, My Business Business Information API, Business Profile Performance API y Google My Business API
3. **Pedir acceso a la API de Perfil de Empresa**: formulario «Business Profile API access» (https://support.google.com/business/contact/api_default), con el número del proyecto. Sin aprobación, las APIs de fichas tienen cuota 0. Search Console y Analytics funcionan sin esperar.
4. **Pantalla de consentimiento de OAuth** (Google Auth Platform): la cuenta no es de Google Workspace, así que el público es **Externo** y hay que pulsar **Publicar aplicación** en «Público»; en modo Prueba Google corta el permiso a los 7 días. Al conectar sale el aviso de «app no verificada»: Configuración avanzada → Ir a Suite Aquatherapia.
5. **Credenciales → Crear credenciales → ID de cliente de OAuth → Aplicación web**. URI de redirección autorizado: `https://suite-aquatherapia.vercel.app/api/google/callback` (y `http://localhost:3000/api/google/callback` para local).
6. **Vercel → Settings → Environment Variables**: `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET`. Volver a desplegar.
7. En la Suite, **Conexión con Google → Conectar con Google**, aceptar los permisos y elegir la ficha, la propiedad de Search Console y la de GA4 de cada negocio.

## Cuotas
Search Console: 1.200 consultas/min. GA4 Data API: 200.000 tokens/día por propiedad. Business Profile: 300 consultas/min una vez aprobado. Cada vista de «Datos de Google» hace entre 1 y 5 consultas: no hay riesgo con el uso normal.

## Usar la conexión desde otro apartado
`app/_google/cliente.ts` exporta `tokenDeAcceso()` (token vigente, se renueva solo) y `llamarGoogle(api, url, { method, body })`, que añade el token y traduce los errores. Si se añade un permiso nuevo a `SCOPES`, hay que volver a conectar la cuenta.

## Estado (13/11/2026)
- Proyecto de Google Cloud: **Suite Aquatherapia** (hay otro, «latienda», sin usar).
- Acceso a la API de Perfil de Empresa pedido el 13/11: caso 5-6041000041956, de 7 a 10 días hábiles.
