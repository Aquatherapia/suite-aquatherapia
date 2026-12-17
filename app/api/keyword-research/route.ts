// Keyword research solo con DinoRANK: métricas e ideas de una palabra (/keyword-research), términos para el texto
// (/tfidf) y si ya posicionamos por cada idea (/tracking de nuestros dominios). Cada búsqueda gasta consultas de
// DinoRANK, así que se guarda 30 días en KV y repetirla sale de la copia (salvo que se pida «Actualizar»).
import { NextRequest } from "next/server";
import { dinorankConfigurado, leerTracking, llamarDinorank } from "../../_google/dinorank";
import {
  leerCanibalizaciones,
  leerKeywordResearch,
  leerSearchConsole,
  leerTfidf,
  normalizar,
  type Canibalizacion,
  type ResultadoKR,
  type ResultadoSC,
  type ResultadoTfidf,
} from "../../_google/keyword-research";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DIAS_COPIA = 30;
// La versión cambia cuando cambia la lectura de las respuestas, para no usar copias leídas a la antigua
const VERSION = 5;
const K_BUSQUEDA = (pais: string, p: string) => `kr:v${VERSION}:busqueda:${pais}:${normalizar(p)}`;
const K_TFIDF = (pais: string, p: string, url: string) => `kr:v${VERSION}:tfidf:${pais}:${normalizar(p)}${url ? `:${url}` : ""}`;
const K_HISTORIAL = "kr:historial";
const K_LISTA = "kr:lista";
const K_FICHAS = "kr:fichas";
const K_POSICIONES = "kr:posiciones";
const K_SC = (url: string) => `kr:v${VERSION}:sc2:${url}`;
const K_CANIBAL = (dominio: string) => `kr:v${VERSION}:canibal2:${dominio}`;

// Nuestros proyectos en DinoRANK
const DOMINIOS: { dominio: string; negocio: "tienda" | "aquatherapia" }[] = [
  { dominio: "latiendadecosmeticos.com", negocio: "tienda" },
  { dominio: "spasalamanca.com", negocio: "aquatherapia" },
  { dominio: "blog.spasalamanca.com", negocio: "aquatherapia" },
];

const PAISES = ["es", "mx", "pt", "fr", "it", "de", "gb", "us"];

type Copia<T> = { fecha: string; datos: T };
export type EnHistorial = { palabra: string; pais: string; fecha: string; volumen?: number; ideas: number };
export type EnLista = {
  palabra: string;
  volumen?: number;
  dificultad?: number;
  cpc?: number;
  negocio?: "tienda" | "aquatherapia" | "";
  nota?: string;
  desde?: string; // búsqueda de la que salió
  fecha: string;
};
export type Relacionada = {
  palabra: string;
  volumen?: number;
  dificultad?: number;
  competencia?: number | string;
  cpc?: number;
  estimada?: boolean;
  /** Si sale de las búsquedas reales de la URL (Search Console vía DinoRANK) */
  impresiones?: number;
  clics?: number;
  posicion?: number;
};
/** Ficha de keyword research, como la hoja de José Carlos: keyword principal, URL, semánticas y relacionadas con competencia. */
export type Ficha = { keyword: string; url?: string; pais: string; semanticas: string[]; relacionadas: Relacionada[]; fecha: string };
export type Posicion = { pos: number | null; dominio: string; negocio: string; url?: string };

async function kv() {
  try {
    const { kv } = await import("@vercel/kv");
    return kv;
  } catch {
    return null;
  }
}

async function leer<T>(clave: string): Promise<T | null> {
  try {
    return ((await (await kv())?.get<T>(clave)) ?? null) as T | null;
  } catch {
    return null; // en local sin KV
  }
}
async function guardar(clave: string, valor: unknown, dias?: number) {
  try {
    await (await kv())?.set(clave, valor, dias ? { ex: dias * 86400 } : undefined);
  } catch {
    /* en local sin KV */
  }
}

const limpiar = (t: unknown) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 100);
const paisDe = (v: unknown) => (PAISES.includes(String(v)) ? String(v) : "es");
const error = (mensaje: string, status = 400) => Response.json({ error: mensaje }, { status });

/** Posición de cada palabra que seguimos en DinoRANK, en nuestros dominios (copia de 12 horas). */
async function posiciones(): Promise<Record<string, Posicion[]>> {
  const copia = await leer<Copia<Record<string, Posicion[]>>>(K_POSICIONES);
  if (copia) return copia.datos;
  const hoy = new Date().toISOString().slice(0, 10);
  const mes = new Date(Date.now() - 30 * 86400_000).toISOString().slice(0, 10);
  const mapa: Record<string, Posicion[]> = {};
  const resultados = await Promise.allSettled(
    DOMINIOS.map(async (d) => ({ d, datos: leerTracking(d.dominio, await llamarDinorank("tracking", { domain: d.dominio, country: "es", language: "es" }), hoy, mes) }))
  );
  for (const r of resultados) {
    if (r.status !== "fulfilled") continue;
    for (const p of r.value.datos.palabras) {
      const k = normalizar(p.palabra);
      (mapa[k] ??= []).push({ pos: p.actual, dominio: r.value.d.dominio, negocio: r.value.d.negocio, url: p.url });
    }
  }
  if (resultados.some((r) => r.status === "fulfilled")) await guardar(K_POSICIONES, { fecha: new Date().toISOString(), datos: mapa }, 0.5);
  return mapa;
}

/** Canibalizaciones de nuestros dominios (DinoRANK no gasta consultas con esto; copia de 1 día). */
async function canibalizaciones(): Promise<(Canibalizacion & { dominio: string })[]> {
  const res = await Promise.allSettled(
    DOMINIOS.map(async ({ dominio }) => {
      const copia = await leer<Copia<Canibalizacion[]>>(K_CANIBAL(dominio));
      if (copia) return copia.datos.map((g) => ({ ...g, dominio }));
      const { grupos } = leerCanibalizaciones(await llamarDinorank("canibalizaciones", { domain: dominio, country: "es", language: "es", consejos: false }, 15_000));
      await guardar(K_CANIBAL(dominio), { fecha: new Date().toISOString(), datos: grupos }, 1);
      return grupos.map((g) => ({ ...g, dominio }));
    })
  );
  return res.flatMap((r) => (r.status === "fulfilled" ? r.value : []));
}

const fechaISO = (diasAtras: number) => new Date(Date.now() - diasAtras * 86400_000).toISOString().slice(0, 10);

export async function GET() {
  const [historial, lista, fichas] = await Promise.all([leer<EnHistorial[]>(K_HISTORIAL), leer<EnLista[]>(K_LISTA), leer<Ficha[]>(K_FICHAS)]);
  return Response.json({ configurado: dinorankConfigurado(), paises: PAISES, historial: historial ?? [], lista: lista ?? [], fichas: fichas ?? [], diasCopia: DIAS_COPIA });
}

export async function POST(req: NextRequest) {
  let cuerpo: { accion?: string; palabra?: unknown; pais?: unknown; url?: unknown; forzar?: boolean };
  try {
    cuerpo = await req.json();
  } catch {
    return error("Petición sin datos");
  }
  const palabra = limpiar(cuerpo.palabra).toLowerCase();
  const pais = paisDe(cuerpo.pais);
  if (!palabra) return error("Escribe una palabra clave");
  if (!dinorankConfigurado()) return error("Falta la clave de DinoRANK: añade DINORANK_API_KEY en Vercel (DinoRANK › Perfil › API).");

  try {
    if (cuerpo.accion === "sc") {
      const url = /^https?:\/\/\S+$/.test(String(cuerpo.url ?? "").trim()) ? String(cuerpo.url).trim().slice(0, 300) : "";
      if (!url) return error("Pon la URL de tu página para ver sus búsquedas reales");
      const dominio = new URL(url).hostname.replace(/^www\./, "");
      const clave = K_SC(url);
      const copia = !cuerpo.forzar ? await leer<Copia<ResultadoSC>>(clave) : null;
      if (copia) return Response.json({ sc: copia.datos, fecha: copia.fecha, desdeCopia: true });
      // Últimos 28 días cerrados (Search Console tarda unos 3 días en tener los datos)
      const desde = fechaISO(30);
      const hasta = fechaISO(3);
      const json = await llamarDinorank("searchconsole", { domain: dominio, country: "ES", language: "es", from: desde, to: hasta, url }, 55_000);
      const sc = leerSearchConsole(url, desde, hasta, json);
      const fecha = new Date().toISOString();
      if (!sc.sinReconocer) await guardar(clave, { fecha, datos: sc }, 1);
      return Response.json({ sc, fecha, desdeCopia: false });
    }

    if (cuerpo.accion === "canibal-crudo") {
      // Para ajustar la lectura: respuesta tal cual de un dominio
      const dominio = DOMINIOS.find((d) => d.dominio === palabra)?.dominio ?? DOMINIOS[0].dominio;
      const json = await llamarDinorank("canibalizaciones", { domain: dominio, country: "es", language: "es", consejos: false }, 25_000);
      const { grupos, crudo } = leerCanibalizaciones(json);
      return Response.json({ grupos: grupos.slice(0, 20), total: grupos.length, crudo });
    }

    if (cuerpo.accion === "tfidf") {
      const url = /^https?:\/\/\S+$/.test(String(cuerpo.url ?? "").trim()) ? String(cuerpo.url).trim().slice(0, 300) : "";
      const clave = K_TFIDF(pais, palabra, url);
      const copia = !cuerpo.forzar ? await leer<Copia<ResultadoTfidf>>(clave) : null;
      if (copia) return Response.json({ tfidf: copia.datos, fecha: copia.fecha, desdeCopia: true });
      const json = await llamarDinorank("tfidf", { keyword: palabra, country: pais, language: "es", ...(url ? { url } : {}) }, 55_000);
      const tfidf = leerTfidf(palabra, json);
      const fecha = new Date().toISOString();
      if (!tfidf.sinReconocer) await guardar(clave, { fecha, datos: tfidf }, DIAS_COPIA);
      return Response.json({ tfidf, fecha, desdeCopia: false });
    }

    // Búsqueda de una palabra
    const clave = K_BUSQUEDA(pais, palabra);
    const copia = !cuerpo.forzar ? await leer<Copia<ResultadoKR>>(clave) : null;
    let resultado: ResultadoKR;
    let fecha: string;
    if (copia) {
      resultado = copia.datos;
      fecha = copia.fecha;
    } else {
      const json = await llamarDinorank("keyword-research", { keyword: palabra, country: pais, language: "es" }, 55_000);
      resultado = leerKeywordResearch(palabra, pais, json);
      fecha = new Date().toISOString();
      if (!resultado.sinReconocer) await guardar(clave, { fecha, datos: resultado }, DIAS_COPIA);
    }
    // Historial: lo último arriba, sin repetir, 40 como mucho
    if (!resultado.sinReconocer) {
      const h = (await leer<EnHistorial[]>(K_HISTORIAL)) ?? [];
      const nuevo: EnHistorial = { palabra, pais, fecha, volumen: resultado.semilla.volumen, ideas: resultado.listas.reduce((s, l) => s + l.ideas.length, 0) };
      await guardar(K_HISTORIAL, [nuevo, ...h.filter((x) => !(x.palabra === palabra && x.pais === pais))].slice(0, 40));
    }
    // Si ya posicionamos por la palabra o sus ideas (solo España, que es donde seguimos las posiciones)
    let pos: Record<string, Posicion[]> = {};
    if (pais === "es") {
      try {
        const todas = await posiciones();
        const buscadas = new Set([palabra, ...resultado.listas.flatMap((l) => l.ideas.map((i) => i.palabra))].map(normalizar));
        pos = Object.fromEntries(Object.entries(todas).filter(([k]) => buscadas.has(k)));
      } catch {
        /* sin posiciones: el panel sale igual */
      }
    }
    // Aviso de canibalización: varias URLs nuestras salen por esta búsqueda
    let canibal: (Canibalizacion & { dominio: string })[] = [];
    if (pais === "es") {
      try {
        const n = normalizar(palabra);
        canibal = (await canibalizaciones()).filter((g) => {
          const k = normalizar(g.palabra);
          return k === n || (n.length >= 6 && (k.includes(n) || n.includes(k)) && k.length >= 6);
        }).slice(0, 10);
      } catch {
        /* sin aviso */
      }
    }
    return Response.json({ resultado, fecha, desdeCopia: !!copia, posiciones: pos, canibal });
  } catch (e) {
    return error(e instanceof Error ? e.message : "Error con DinoRANK", 502);
  }
}

function limpiarFichas(fichas: unknown[]): Ficha[] {
  const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : undefined);
  const vistas = new Set<string>();
  const limpias: Ficha[] = [];
  for (const x of fichas.slice(0, 150)) {
    if (typeof x !== "object" || !x) continue;
    const o = x as Record<string, unknown>;
    const keyword = limpiar(o.keyword).toLowerCase();
    const pais = paisDe(o.pais);
    if (!keyword || vistas.has(pais + normalizar(keyword))) continue;
    vistas.add(pais + normalizar(keyword));
    const url = String(o.url ?? "").trim().slice(0, 300);
    limpias.push({
      keyword,
      url: url || undefined,
      pais,
      semanticas: (Array.isArray(o.semanticas) ? o.semanticas : []).map(limpiar).filter(Boolean).slice(0, 300),
      relacionadas: (Array.isArray(o.relacionadas) ? o.relacionadas : [])
        .filter((r): r is Record<string, unknown> => typeof r === "object" && !!r)
        .map((r) => ({
          palabra: limpiar(r.palabra).toLowerCase(),
          volumen: n(r.volumen),
          dificultad: n(r.dificultad),
          cpc: n(r.cpc),
          competencia: n(r.competencia) ?? (typeof r.competencia === "string" ? r.competencia.slice(0, 30) : undefined),
          estimada: r.estimada === true ? true : undefined,
          impresiones: n(r.impresiones),
          clics: n(r.clics),
          posicion: n(r.posicion),
        }))
        .filter((r) => r.palabra)
        .slice(0, 300),
      fecha: typeof o.fecha === "string" ? o.fecha.slice(0, 10) : new Date().toISOString().slice(0, 10),
    });
  }
  return limpias;
}

/** Guarda «Mi lista» de palabras elegidas o las fichas de keyword research (cada una, la lista entera). */
export async function PUT(req: NextRequest) {
  try {
    const { lista, fichas } = (await req.json()) as { lista?: unknown; fichas?: unknown };
    if (Array.isArray(fichas)) {
      const limpias = limpiarFichas(fichas);
      await guardar(K_FICHAS, limpias);
      return Response.json({ ok: true, fichas: limpias });
    }
    if (!Array.isArray(lista)) return error("Falta la lista");
    const n = (v: unknown) => (typeof v === "number" && isFinite(v) ? v : undefined);
    const vistas = new Set<string>();
    const limpia: EnLista[] = [];
    for (const x of lista.slice(0, 500)) {
      if (typeof x !== "object" || !x) continue;
      const o = x as Record<string, unknown>;
      const palabra = limpiar(o.palabra).toLowerCase();
      if (!palabra || vistas.has(normalizar(palabra))) continue;
      vistas.add(normalizar(palabra));
      limpia.push({
        palabra,
        volumen: n(o.volumen),
        dificultad: n(o.dificultad),
        cpc: n(o.cpc),
        negocio: o.negocio === "tienda" || o.negocio === "aquatherapia" ? o.negocio : "",
        nota: limpiar(o.nota).slice(0, 200) || undefined,
        desde: limpiar(o.desde) || undefined,
        fecha: typeof o.fecha === "string" ? o.fecha.slice(0, 10) : new Date().toISOString().slice(0, 10),
      });
    }
    await guardar(K_LISTA, limpia);
    return Response.json({ ok: true, lista: limpia });
  } catch (e) {
    return error(e instanceof Error ? e.message : "No se pudo guardar", 500);
  }
}
