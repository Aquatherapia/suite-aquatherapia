import { NextRequest, NextResponse } from "next/server";
import { leerConexion, NEGOCIOS, NOMBRE_NEGOCIO } from "../../../_google/cliente";
import { GET as seoSemanal } from "../../google/seo-semanal/route";
import { GET as resenasDe } from "../../google/resenas/route";
import { PESO, type RespuestaHoy, type Tarea } from "../../../hoy/tipos";

// «Hoy en la Suite», la parte de Google: caídas del panel SEO semanal y reseñas sin responder.
// Llama a Google y a DinoRANK, así que el resultado se guarda 3 horas (?refrescar=1 lo vuelve a pedir).

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const USE_KV = !!(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
const CLAVE = "hoy-google";
const VALIDO_MS = 3 * 3600_000;

type Aviso = { tipo: "caida" | "top10"; texto: string; detalle?: string[] };
type Bloque = { ok: boolean; error?: string; falta?: boolean };
type SeoNegocio = { negocio: string; nombre: string; avisos: Aviso[]; posiciones: Bloque; web: Bloque; ficha: Bloque; dinorank: Bloque | null };
type Resena = { autor: string; estrellas: number; texto: string; fecha: string; respuesta: string | null };

async function json<T>(r: Response): Promise<T & { error?: string }> {
  return r.json().catch(() => ({ error: `HTTP ${r.status}` }));
}

async function calcular(origen: string): Promise<RespuestaHoy> {
  const tareas: Tarea[] = [];
  const bien: string[] = [];

  if (!(await leerConexion())) {
    tareas.push({ id: "google-conexion", area: "Google", tono: "rojo", titulo: "La Suite no está conectada con Google", detalle: "Sin conexión no hay datos de SEO, reseñas ni posts.", href: "/conexion-google", accion: "Conectar" });
    return { generado: new Date().toISOString(), tareas, bien };
  }

  const [seo, ...resenas] = await Promise.all([
    seoSemanal(new NextRequest(`${origen}/api/google/seo-semanal`)).then(r => json<{ negocios?: SeoNegocio[] }>(r)),
    ...NEGOCIOS.map(n => resenasDe(new NextRequest(`${origen}/api/google/resenas?negocio=${n}`)).then(r => json<{ resenas?: Resena[] }>(r))),
  ]);

  // Si Google cerró la conexión, se dice una vez y arriba
  const errores = [seo.error, ...resenas.map(r => r.error)].filter(Boolean) as string[];
  const cerrada = errores.find(e => /Vuelve a conectar|no está conectada/i.test(e));
  if (cerrada) {
    tareas.push({ id: "google-conexion", area: "Google", tono: "rojo", titulo: "Hay que volver a conectar Google", detalle: cerrada, href: "/conexion-google", accion: "Conectar" });
    return { generado: new Date().toISOString(), tareas, bien };
  }

  // Panel SEO semanal: caídas del 20 % o más y palabras que salen del top 10
  if (seo.error) {
    tareas.push({ id: "seo-error", area: "SEO", tono: "gris", titulo: "No se pudo leer el panel SEO semanal", detalle: seo.error, href: "/seo-semanal", accion: "Abrir SEO semanal" });
  }
  for (const n of seo.negocios ?? []) {
    const caidas = n.avisos.filter(a => a.tipo === "caida");
    const top10 = n.avisos.filter(a => a.tipo === "top10");
    if (caidas.length) {
      tareas.push({
        id: `seo-caidas-${n.negocio}`, area: "SEO", tono: "ambar",
        titulo: `${n.nombre}: ${caidas.length === 1 ? "una cifra cae" : `${caidas.length} cifras caen`} un 20 % o más esta semana`,
        detalle: "Última semana cerrada frente a la anterior.",
        lista: caidas.map(a => a.texto),
        href: "/seo-semanal", accion: "Ver SEO semanal",
      });
    }
    for (const [i, a] of top10.entries()) {
      tareas.push({
        id: `seo-top10-${n.negocio}-${i}`, area: "SEO", tono: "ambar",
        titulo: `${n.nombre}: ${a.texto.charAt(0).toLowerCase()}${a.texto.slice(1)}`,
        lista: a.detalle?.slice(0, 8), mas: Math.max(0, (a.detalle?.length ?? 0) - 8),
        href: "/seo-semanal", accion: "Ver SEO semanal",
      });
    }
    if (!n.avisos.length && n.posiciones.ok && n.web.ok) bien.push(`${n.nombre}: sin caídas en el SEO de esta semana`);
  }

  // Reseñas sin responder (de las 50 más recientes de cada ficha)
  NEGOCIOS.forEach((negocio, i) => {
    const r = resenas[i];
    if (r.error) {
      if (!/Falta elegir la ficha/.test(r.error)) tareas.push({ id: `resenas-error-${negocio}`, area: "Reseñas", tono: "gris", titulo: `No se pudieron leer las reseñas de ${NOMBRE_NEGOCIO[negocio]}`, detalle: r.error, href: "/responder-resenas" });
      return;
    }
    const sin = (r.resenas ?? []).filter(x => !x.respuesta);
    if (!sin.length) { bien.push(`${NOMBRE_NEGOCIO[negocio]}: reseñas respondidas`); return; }
    const malas = sin.filter(x => x.estrellas > 0 && x.estrellas <= 3).length;
    tareas.push({
      id: `resenas-${negocio}`, area: "Reseñas", tono: malas ? "rojo" : "ambar",
      titulo: `${NOMBRE_NEGOCIO[negocio]}: ${sin.length === 1 ? "una reseña" : `${sin.length} reseñas`} sin responder${malas ? ` (${malas} de 3 estrellas o menos)` : ""}`,
      lista: sin.slice(0, 5).map(x => `${"★".repeat(x.estrellas)}${"☆".repeat(5 - x.estrellas)} ${x.autor || "Anónimo"} · ${new Date(x.fecha).toLocaleDateString("es-ES", { day: "numeric", month: "numeric" })}${x.texto ? ` · «${x.texto.length > 70 ? `${x.texto.slice(0, 70)}…` : x.texto}»` : ""}`),
      mas: Math.max(0, sin.length - 5),
      href: "/responder-resenas", accion: "Responder",
    });
  });

  tareas.sort((a, b) => PESO[a.tono] - PESO[b.tono]);
  return { generado: new Date().toISOString(), tareas, bien };
}

export async function GET(req: NextRequest) {
  const refrescar = req.nextUrl.searchParams.get("refrescar") === "1";
  const kv = USE_KV ? (await import("@vercel/kv")).kv : null;
  if (kv && !refrescar) {
    const guardado = await kv.get<RespuestaHoy>(CLAVE);
    if (guardado && Date.now() - new Date(guardado.generado).getTime() < VALIDO_MS) return NextResponse.json(guardado);
  }
  try {
    const r = await calcular(req.nextUrl.origin);
    if (kv && !r.tareas.some(t => t.id === "google-conexion")) await kv.set(CLAVE, r);
    return NextResponse.json(r);
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
  }
}
