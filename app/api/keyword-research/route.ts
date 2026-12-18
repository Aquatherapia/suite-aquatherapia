// Keyword research solo con DinoRANK: métricas e ideas de una palabra (/keyword-research), términos para el texto
// (/tfidf) y si ya posicionamos por cada idea (/tracking de nuestros dominios). Cada búsqueda gasta consultas de
// DinoRANK, así que se guarda 30 días en KV y repetirla sale de la copia (salvo que se pida «Actualizar»).
import { NextRequest } from "next/server";
import { dinorankConfigurado, leerTracking, llamarDinorank } from "../../_google/dinorank";
import { leerConexion, llamarGoogle } from "../../_google/cliente";
import {
  leerCanibalizaciones,
  leerKeywordResearch,
  leerSearchConsole,
  leerTfidf,
  normalizar,
  type Canibalizacion,
  type ResultadoKR,
  type FilaSC,
  type ResultadoSC,
  type ResultadoTfidf,
} from "../../_google/keyword-research";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const DIAS_COPIA = 30;
// La versión cambia cuando cambia la lectura de las respuestas, para no usar copias leídas a la antigua
const VERSION = 5;
const K_BUSQUEDA = (pais: string, p: string) => `kr:v${VERSION}:busqueda:${pais}:${normalizar(p)}`;
const K_TFIDF = (pais: string, p: string, url: string) => `kr:v${VERSION}:tfidf2:${pais}:${normalizar(p)}${url ? `:${url}` : ""}`;
const K_HISTORIAL = "kr:historial";
const K_LISTA = "kr:lista";
const K_FICHAS = "kr:fichas";
const K_POSICIONES = "kr:posiciones";
const K_SC = (url: string) => `kr:v${VERSION}:sc2:${url}`;
const K_CANIBAL = (dominio: string) => `kr:v${VERSION}:canibal3:${dominio}`;
const K_SC_SITIO = (dominio: string) => `kr:v${VERSION}:scsitio:${dominio}`;
const K_HOJA = "kr:hoja";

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
  /** Seguimiento: día en que se trabajó la página y posición que tenía entonces */
  trabajada?: string;
  posInicial?: number | null;
};
/** Posición actual de una palabra de Mi lista: de DinoRANK (seguimiento) o, si no la seguimos, de Search Console vía DinoRANK */
export type PosLista = { pos: number | null; fuente: "seguimiento" | "search console"; dominio?: string };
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
  // (ordenadas por impresiones, de más a menos)
  const res = await Promise.allSettled(
    DOMINIOS.map(async ({ dominio }) => {
      const copia = await leer<Copia<Canibalizacion[]>>(K_CANIBAL(dominio));
      if (copia) return copia.datos.map((g) => ({ ...g, dominio }));
      const { grupos } = leerCanibalizaciones(await llamarDinorank("canibalizaciones", { domain: dominio, country: "es", language: "es", consejos: false }, 15_000));
      await guardar(K_CANIBAL(dominio), { fecha: new Date().toISOString(), datos: grupos }, 1);
      return grupos.map((g) => ({ ...g, dominio }));
    })
  );
  return res.flatMap((r) => (r.status === "fulfilled" ? r.value : [])).sort((a, b) => (b.impresiones ?? 0) - (a.impresiones ?? 0));
}

/** Búsquedas de todo el dominio en Search Console (vía DinoRANK), últimos 28 días cerrados. Copia de 1 día. */
async function scSitio(dominio: string, forzar = false): Promise<ResultadoSC & { dominio: string }> {
  const copia = !forzar ? await leer<Copia<ResultadoSC>>(K_SC_SITIO(dominio)) : null;
  if (copia) return { ...copia.datos, dominio };
  const desde = fechaISO(30);
  const hasta = fechaISO(3);
  const json = await llamarDinorank("searchconsole", { domain: dominio, country: "ES", language: "es", from: desde, to: hasta }, 50_000);
  const sc = leerSearchConsole(`https://${dominio}`, desde, hasta, json);
  if (!sc.sinReconocer) await guardar(K_SC_SITIO(dominio), { fecha: new Date().toISOString(), datos: { ...sc, crudo: "" } }, 1);
  return { ...sc, dominio };
}

/** Posición de hoy de cada palabra de Mi lista (solo las que se siguen a 28 días, para no gastar de más). */
async function posicionesLista(lista: EnLista[]): Promise<Record<string, PosLista>> {
  const seguidas = lista.filter((x) => x.trabajada);
  if (!seguidas.length) return {};
  const out: Record<string, PosLista> = {};
  try {
    const tr = await posiciones();
    for (const x of seguidas) {
      const p = (tr[normalizar(x.palabra)] ?? []).filter((y) => y.pos !== null).sort((a, b) => a.pos! - b.pos!)[0];
      if (p) out[normalizar(x.palabra)] = { pos: p.pos, fuente: "seguimiento", dominio: p.dominio };
    }
  } catch {
    /* sin seguimiento */
  }
  const faltan = seguidas.filter((x) => !out[normalizar(x.palabra)]);
  if (faltan.length) {
    const sitios = await Promise.allSettled(DOMINIOS.map((d) => scSitio(d.dominio)));
    for (const x of faltan) {
      const k = normalizar(x.palabra);
      let mejor: { f: FilaSC; dominio: string } | null = null;
      for (const s of sitios)
        if (s.status === "fulfilled")
          for (const f of s.value.filas)
            if (normalizar(f.palabra) === k && f.posicion !== undefined && (!mejor || f.posicion < mejor.f.posicion!)) mejor = { f, dominio: s.value.dominio };
      out[k] = mejor ? { pos: Math.round(mejor.f.posicion! * 10) / 10, fuente: "search console", dominio: mejor.dominio } : { pos: null, fuente: "search console" };
    }
  }
  return out;
}

/** Sube la ficha a una pestaña nueva de la hoja de Google (con los colores de la hoja de José Carlos). */
async function mandarAHoja(id: string, titulo: string, filas: string[][]) {
  const conexion = await leerConexion();
  if (!conexion) throw new Error("La Suite no está conectada con Google. Conéctala en «Conexión con Google».");
  if (conexion.scopes && !conexion.scopes.includes("auth/spreadsheets"))
    throw new Error("Falta el permiso de Google Sheets: vuelve a conectar Google en «Conexión con Google» (Desconectar y Conectar) y acepta el permiso de hojas de cálculo.");
  const base = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(id)}`;
  const hoja = await llamarGoogle<{ sheets?: { properties: { title: string } }[] }>("hojas", `${base}?fields=sheets.properties.title`);
  const titulos = new Set((hoja.sheets ?? []).map((x) => x.properties.title));
  let nombre = titulo.replace(/[\[\]*?:\/\\]/g, " ").trim().slice(0, 90) || "Keyword";
  for (let n = 2; titulos.has(nombre); n++) nombre = `${titulo.slice(0, 85)} (${n})`;
  const nueva = await llamarGoogle<{ replies: { addSheet: { properties: { sheetId: number } } }[] }>("hojas", `${base}:batchUpdate`, {
    method: "POST",
    body: { requests: [{ addSheet: { properties: { title: nombre } } }] },
  });
  const sheetId = nueva.replies[0].addSheet.properties.sheetId;
  await llamarGoogle("hojas", `${base}/values/${encodeURIComponent(`'${nombre}'!A1`)}?valueInputOption=RAW`, { method: "PUT", body: { values: filas } });
  const color = (hex: string) => ({ red: parseInt(hex.slice(1, 3), 16) / 255, green: parseInt(hex.slice(3, 5), 16) / 255, blue: parseInt(hex.slice(5, 7), 16) / 255 });
  const cabecera = (col: number, hex: string) => ({
    repeatCell: {
      range: { sheetId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: col, endColumnIndex: col + 1 },
      cell: { userEnteredFormat: { backgroundColor: color(hex), textFormat: { bold: true, foregroundColor: color("#ffffff") } } },
      fields: "userEnteredFormat(backgroundColor,textFormat)",
    },
  });
  await llamarGoogle("hojas", `${base}:batchUpdate`, {
    method: "POST",
    body: {
      requests: [
        cabecera(0, "#6aa84f"),
        cabecera(1, "#3c78d8"),
        cabecera(2, "#e69138"),
        cabecera(3, "#e69138"),
        { updateSheetProperties: { properties: { sheetId, gridProperties: { frozenRowCount: 1 } }, fields: "gridProperties.frozenRowCount" } },
        { autoResizeDimensions: { dimensions: { sheetId, dimension: "COLUMNS", startIndex: 0, endIndex: 4 } } },
      ],
    },
  });
  return { nombre, url: `https://docs.google.com/spreadsheets/d/${id}/edit#gid=${sheetId}` };
}

const fechaISO = (diasAtras: number) => new Date(Date.now() - diasAtras * 86400_000).toISOString().slice(0, 10);

export async function GET() {
  const [historial, lista, fichas, hoja] = await Promise.all([leer<EnHistorial[]>(K_HISTORIAL), leer<EnLista[]>(K_LISTA), leer<Ficha[]>(K_FICHAS), leer<{ id: string; url: string }>(K_HOJA)]);
  let posLista: Record<string, PosLista> = {};
  try {
    if (dinorankConfigurado()) posLista = await posicionesLista(lista ?? []);
  } catch {
    /* el panel sale igual */
  }
  return Response.json({ configurado: dinorankConfigurado(), paises: PAISES, historial: historial ?? [], lista: lista ?? [], fichas: fichas ?? [], diasCopia: DIAS_COPIA, hoja, posLista });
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

  // Mandar la ficha a la hoja de Google (no usa DinoRANK)
  if (cuerpo.accion === "hoja") {
    try {
      const c = cuerpo as unknown as { hoja?: unknown; titulo?: unknown; filas?: unknown };
      let hoja = await leer<{ id: string; url: string }>(K_HOJA);
      if (typeof c.hoja === "string" && c.hoja.trim()) {
        const id = c.hoja.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/)?.[1] ?? (/^[a-zA-Z0-9_-]{20,}$/.test(c.hoja.trim()) ? c.hoja.trim() : "");
        if (!id) return error("Pega el enlace de la hoja de Google (https://docs.google.com/spreadsheets/d/…)");
        hoja = { id, url: `https://docs.google.com/spreadsheets/d/${id}/edit` };
        await guardar(K_HOJA, hoja);
      }
      if (!hoja) return error("Pega primero el enlace de tu hoja de Google");
      if (!Array.isArray(c.filas)) return Response.json({ ok: true, hoja });
      const filas = (c.filas as unknown[]).slice(0, 400).map((f) => (Array.isArray(f) ? f.slice(0, 4).map((x) => String(x ?? "").slice(0, 300)) : []));
      const hecho = await mandarAHoja(hoja.id, limpiar(c.titulo) || "Keyword", filas);
      return Response.json({ ok: true, hoja, ...hecho });
    } catch (e) {
      return error(e instanceof Error ? e.message : "No se pudo mandar a la hoja", 502);
    }
  }

  if (!dinorankConfigurado()) return error("Falta la clave de DinoRANK: añade DINORANK_API_KEY en Vercel (DinoRANK › Perfil › API).");

  // Para toda la web (sin palabra): oportunidades rápidas y canibalizaciones
  if (cuerpo.accion === "oportunidades") {
    const res = await Promise.allSettled(DOMINIOS.map((d) => scSitio(d.dominio, !!cuerpo.forzar)));
    const sitios = res.map((x, i) => {
      const d = DOMINIOS[i];
      if (x.status !== "fulfilled") return { ...d, error: x.reason instanceof Error ? x.reason.message : "Error con DinoRANK", filas: [] as FilaSC[], total: 0 };
      const v = x.value;
      // Puestos 5 a 20 con 100 impresiones o más: las que menos cuesta subir
      const filas = v.filas.filter((f) => f.posicion !== undefined && f.posicion >= 5 && f.posicion <= 20 && (f.impresiones ?? 0) >= 100);
      return { ...d, desde: v.desde, hasta: v.hasta, filas: filas.slice(0, 100), total: v.filas.length, sinReconocer: v.sinReconocer, crudo: v.sinReconocer ? v.crudo : undefined };
    });
    return Response.json({ sitios });
  }
  if (cuerpo.accion === "canibalizaciones") {
    const grupos = await canibalizaciones();
    return Response.json({ grupos: grupos.slice(0, 2000), total: grupos.length });
  }

  if (!palabra) return error("Escribe una palabra clave");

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
      const tfidf = leerTfidf(palabra, json, url);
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
          // La misma búsqueda o una más larga que la contiene («maria galland maquillaje» → «comprar maria galland maquillaje»)
          return k === n || (n.length >= 6 && k.includes(n));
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
        trabajada: typeof o.trabajada === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.trabajada) ? o.trabajada : undefined,
        posInicial: typeof o.posInicial === "number" ? o.posInicial : o.posInicial === null ? null : undefined,
      });
    }
    // Al marcar una palabra como trabajada se apunta la posición que tiene ese día
    const nuevas = limpia.filter((x) => x.trabajada && x.posInicial === undefined);
    let posLista: Record<string, PosLista> = {};
    if (nuevas.length || limpia.some((x) => x.trabajada)) {
      try {
        posLista = await posicionesLista(limpia);
        for (const x of nuevas) x.posInicial = posLista[normalizar(x.palabra)]?.pos ?? null;
      } catch {
        for (const x of nuevas) x.posInicial = null;
      }
    }
    await guardar(K_LISTA, limpia);
    return Response.json({ ok: true, lista: limpia, posLista });
  } catch (e) {
    return error(e instanceof Error ? e.message : "No se pudo guardar", 500);
  }
}
