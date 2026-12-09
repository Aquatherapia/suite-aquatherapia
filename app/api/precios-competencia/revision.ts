// Revisión automática de «Precios competencia» (Vercel Cron, ver vercel.json).
// Cada mañana revisa, una detrás de otra (nunca dos a la vez: la segunda pisaría lo guardado por la primera),
// todas las marcas que ya se habían revisado alguna vez. Cada marca es una llamada a «revisar» de
// /api/comparar-competidores, igual que el botón de la página. Las que se cortan se reintentan una vez al final.
import fs from "fs/promises";
import path from "path";

const USE_KV = !!(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
const KV_KEY = "precios-competencia-auto";
const RUTA = path.join(process.cwd(), "data", "precios-competencia-auto.json");

export type PasadaPrecios = {
  id: string;
  inicio: string;
  actualizado: string;
  fin?: string;
  marcas: { slug: string; nombre: string }[];
  hechas: string[];                               // slugs revisados bien
  fallidas: { slug: string; error: string }[];    // slugs que fallaron (en la 1.ª vuelta o ya reintentados)
  reintentadas: string[];                         // slugs que ya se han reintentado
  enCurso?: string;                               // la marca que se está revisando ahora
  origen?: "cron" | "manual";                     // la lanzó Vercel Cron o el botón «Revisar todas ahora»
  error?: string;                                 // no pudo empezar (no se leyó la lista de marcas)
};
export type EstadoPrecios = { pasada?: PasadaPrecios; anterior?: PasadaPrecios };

// Hora del cron en UTC (vercel.json): 5:10 UTC son las 6:10 en invierno y las 7:10 en verano
export const HORA_CRON_UTC = 5;
// A las 6:10 UTC vuelve a llamar por si la cadena se cortó: retoma lo que falte
export const MARGEN_ARRANQUE_MS = 30 * 60_000;
// Una marca puede tardar hasta 5 min (lo que da Vercel); sin señales en más de esto, la cadena se dio por cortada
export const PASADA_MUERTA_MS = 7 * 60_000;

export async function leerEstado(): Promise<EstadoPrecios> {
  if (USE_KV) {
    const { kv } = await import("@vercel/kv");
    return (await kv.get<EstadoPrecios>(KV_KEY)) ?? {};
  }
  try { return JSON.parse(await fs.readFile(RUTA, "utf-8")); } catch { return {}; }
}

export async function guardarEstado(e: EstadoPrecios) {
  if (USE_KV) {
    const { kv } = await import("@vercel/kv");
    await kv.set(KV_KEY, e);
    return;
  }
  await fs.mkdir(path.dirname(RUTA), { recursive: true });
  await fs.writeFile(RUTA, JSON.stringify(e, null, 2));
}

export const enMarcha = (p?: PasadaPrecios) => !!p && !p.fin && Date.now() - new Date(p.actualizado).getTime() < PASADA_MUERTA_MS;

// La siguiente marca que toca: primero las que no se han hecho; luego, una vez, las que fallaron
export function siguiente(p: PasadaPrecios): string | null {
  const hecho = new Set([...p.hechas, ...p.fallidas.map(f => f.slug)]);
  const nueva = p.marcas.find(m => !hecho.has(m.slug));
  if (nueva) return nueva.slug;
  const reintento = p.fallidas.find(f => !p.reintentadas.includes(f.slug));
  return reintento?.slug ?? null;
}

// ── Aviso para la portada y la página ──────────────────────────────────
export type AvisoPrecios = { tono: "verde" | "ambar" | "rojo" | "gris"; titulo: string; detalle?: string };

const ZONA = "Europe/Madrid";
const diaMadrid = (d: Date) => d.toLocaleDateString("es-ES", { timeZone: ZONA });
const horaMadrid = (d: Date) => d.toLocaleTimeString("es-ES", { timeZone: ZONA, hour: "numeric", minute: "2-digit" });
export function cuando(iso: string, ahora = new Date()): string {
  const d = new Date(iso);
  const ayer = new Date(ahora.getTime() - 86_400_000);
  const dia = diaMadrid(d) === diaMadrid(ahora) ? "hoy"
    : diaMadrid(d) === diaMadrid(ayer) ? "ayer"
    : d.toLocaleDateString("es-ES", { timeZone: ZONA, day: "numeric", month: "numeric" });
  return `${dia} ${horaMadrid(d)}`;
}

function cronEsperado(ahora: Date): Date {
  const d = new Date(Date.UTC(ahora.getUTCFullYear(), ahora.getUTCMonth(), ahora.getUTCDate(), HORA_CRON_UTC, 10));
  if (ahora.getTime() < d.getTime() + 20 * 60_000) d.setUTCDate(d.getUTCDate() - 1);
  return d;
}

export function avisoPrecios(e: EstadoPrecios, ahora = new Date()): AvisoPrecios {
  const p = e.pasada;
  const esperado = cronEsperado(ahora);
  if (!p || new Date(p.inicio).getTime() < esperado.getTime() - 15 * 60_000) {
    return {
      tono: "rojo",
      titulo: "La revisión automática de precios de hoy no arrancó",
      detalle: `${p ? `La última fue ${cuando(p.inicio, ahora)}.` : "Todavía no consta ninguna."} Pulsa «Revisar todas ahora» en Precios competencia. Si se repite, revisa en Vercel que esté puesta CRON_SECRET.`,
    };
  }
  const hora = cuando(p.inicio, ahora);
  if (p.error && !p.marcas.length) {
    return { tono: "rojo", titulo: `La revisión de precios de ${hora} no pudo empezar`, detalle: `${p.error}. Se vuelve a intentar sola una hora después; si no, pulsa «Revisar todas ahora».` };
  }
  const total = p.marcas.length;
  const fallan = p.fallidas.filter(f => !p.hechas.includes(f.slug));
  if (!p.fin) {
    const avance = `${p.hechas.length} de ${total} marcas`;
    if (enMarcha(p)) return { tono: "gris", titulo: `Revisión de precios de ${hora} en marcha`, detalle: `${avance} revisadas.` };
    return { tono: "rojo", titulo: `La revisión de precios de ${hora} se cortó en ${avance}`, detalle: "Pulsa «Seguir la revisión» para continuar donde se quedó. Se retoma sola cada hora hasta las 16:10 y al abrir Precios competencia." };
  }
  if (fallan.length) {
    const nombres = fallan.map(f => p.marcas.find(m => m.slug === f.slug)?.nombre ?? f.slug);
    return { tono: "ambar", titulo: `Precios revisados ${hora}: ${p.hechas.length} de ${total} marcas`, detalle: `No se pudieron revisar (dos intentos): ${nombres.join(", ")}.` };
  }
  return { tono: "verde", titulo: `Precios revisados ${hora} · ${total} marcas · bien` };
}
