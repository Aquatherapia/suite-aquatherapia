// Panel SEO semanal: posiciones (Search Console), visitas orgánicas (GA4) y llamadas y WhatsApp
// (ficha de Google y eventos de la web), los últimos 7 días frente a los 7 anteriores, para los dos negocios.
import { NextRequest } from "next/server";
import { dinorankConfigurado, dominioDeSitio, trackingDinorank } from "../../../_google/dinorank";
import {
  AjustesNegocio,
  haceDias,
  isoDia,
  leerAjustes,
  llamarGoogle,
  Negocio,
  negocioDe,
  NEGOCIOS,
  NOMBRE_NEGOCIO,
  periodos,
  respuestaError,
} from "../../../_google/cliente";

export const dynamic = "force-dynamic";

const K_PALABRAS = "seo-semanal-palabras";

// Palabras de partida (se cambian desde el panel). Sacadas de la auditoría SEO del 25/11.
const PALABRAS_INICIO: Record<Negocio, string[]> = {
  aquatherapia: ["spa salamanca", "masajes salamanca", "circuito termal salamanca", "centro de estetica salamanca", "tarjeta regalo spa salamanca", "aquatherapia"],
  tienda: ["la tienda de cosmeticos", "tienda de cosmeticos salamanca", "cosmetica profesional", "cosmetica profesional online"],
};

// Dominio de cada negocio en DinoRANK si no hay propiedad de Search Console elegida
const DOMINIO: Record<Negocio, string> = { tienda: "latiendadecosmeticos.com", aquatherapia: "spasalamanca.com" };

async function kv() {
  const { kv } = await import("@vercel/kv");
  return kv;
}

async function leerPalabras(): Promise<Record<Negocio, string[]>> {
  try {
    const g = (await (await kv()).get<Partial<Record<Negocio, string[]>>>(K_PALABRAS)) ?? {};
    return { tienda: g.tienda ?? PALABRAS_INICIO.tienda, aquatherapia: g.aquatherapia ?? PALABRAS_INICIO.aquatherapia };
  } catch {
    return PALABRAS_INICIO; // en local sin KV
  }
}

type Rango = { inicio: string; fin: string };
type Par = { actual: number | null; anterior: number | null };
type Bloque<T> = { ok: true; datos: T } | { ok: false; error: string; falta?: boolean };

async function bloque<T>(fn: () => Promise<T>): Promise<Bloque<T>> {
  try {
    return { ok: true, datos: await fn() };
  } catch (e) {
    const msg = e instanceof Error ? e.message : "Error con Google";
    return { ok: false, error: msg, falta: msg.startsWith("Falta elegir") };
  }
}

// ───────────── Search Console: posiciones ─────────────
type FilaSC = { keys?: string[]; clicks: number; impressions: number; ctr: number; position: number };
const MIN_IMPRESIONES = 100; // con menos, la posición media no es una señal (regla de marketing)

async function consultaSC(sitio: string, cuerpo: Record<string, unknown>) {
  const r = await llamarGoogle<{ rows?: FilaSC[] }>(
    "sc",
    `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(sitio)}/searchAnalytics/query`,
    { method: "POST", body: { dataState: "final", ...cuerpo } }
  );
  return r.rows ?? [];
}

const normalizar = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\s+/g, " ")
    .trim();

const pos = (f?: FilaSC) => (f && f.impressions >= MIN_IMPRESIONES ? Math.round(f.position * 10) / 10 : null);

async function datosPosiciones(a: AjustesNegocio, p: { actual: Rango; anterior: Rango }, palabras: string[]) {
  if (!a.sitio) throw new Error("Falta elegir la propiedad de Search Console en «Conexión con Google».");
  const sitio = a.sitio;
  const rango = (x: Rango) => ({ startDate: x.inicio, endDate: x.fin });
  const [tot, totAnt, qAct, qAnt, qPag] = await Promise.all([
    consultaSC(sitio, rango(p.actual)),
    consultaSC(sitio, rango(p.anterior)),
    consultaSC(sitio, { ...rango(p.actual), dimensions: ["query"], rowLimit: 5000 }),
    consultaSC(sitio, { ...rango(p.anterior), dimensions: ["query"], rowLimit: 5000 }),
    consultaSC(sitio, { ...rango(p.actual), dimensions: ["query", "page"], rowLimit: 5000 }),
  ]);

  // Por búsqueda, sin acentos ni mayúsculas: «estética» y «estetica» se suman en la misma fila
  const agrupar = (filas: FilaSC[]) => {
    const m = new Map<string, FilaSC>();
    for (const f of filas) {
      const k = normalizar(f.keys![0]);
      const x = m.get(k);
      if (!x) m.set(k, { ...f, keys: [k] });
      else {
        const imp = x.impressions + f.impressions;
        x.position = (x.position * x.impressions + f.position * f.impressions) / (imp || 1);
        x.clicks += f.clicks;
        x.impressions = imp;
        x.ctr = imp ? x.clicks / imp : 0;
      }
    }
    return m;
  };
  const act = agrupar(qAct);
  const ant = agrupar(qAnt);

  const seguidas = palabras.map((pal) => {
    const k = normalizar(pal);
    const fa = act.get(k);
    const fb = ant.get(k);
    return {
      palabra: pal,
      posicion: { actual: pos(fa), anterior: pos(fb) },
      clics: { actual: fa?.clicks ?? 0, anterior: fb?.clicks ?? 0 },
      impresiones: { actual: fa?.impressions ?? 0, anterior: fb?.impressions ?? 0 },
    };
  });

  // Las que más se mueven, solo con impresiones suficientes las dos semanas
  const movidas = [...act.values()]
    .map((fa) => ({ fa, fb: ant.get(fa.keys![0]) }))
    .filter(({ fa, fb }) => fb && fa.impressions >= MIN_IMPRESIONES && fb.impressions >= MIN_IMPRESIONES)
    .map(({ fa, fb }) => ({
      palabra: fa.keys![0],
      actual: Math.round(fa.position * 10) / 10,
      anterior: Math.round(fb!.position * 10) / 10,
      clics: fa.clicks,
      impresiones: fa.impressions,
    }))
    .filter((x) => Math.abs(x.actual - x.anterior) >= 0.5);
  const suben = [...movidas].filter((x) => x.actual < x.anterior).sort((x, y) => x.actual - x.anterior - (y.actual - y.anterior)).slice(0, 5);
  const bajan = [...movidas].filter((x) => x.actual > x.anterior).sort((x, y) => y.actual - y.anterior - (x.actual - x.anterior)).slice(0, 5);

  const top = [...act.values()]
    .sort((x, y) => y.clicks - x.clicks)
    .slice(0, 10)
    .map((fa) => {
      const fb = ant.get(fa.keys![0]);
      return {
        palabra: fa.keys![0],
        posicion: { actual: pos(fa), anterior: pos(fb) },
        clics: { actual: fa.clicks, anterior: fb?.clicks ?? 0 },
        impresiones: { actual: fa.impressions, anterior: fb?.impressions ?? 0 },
      };
    });

  // Oportunidades: búsquedas en el puesto 4–15 con impresiones suficientes. Subir al top 3 es lo que más clics da,
  // y es más fácil desde ahí que desde la segunda página. Se dice qué página sale para saber cuál tocar.
  const paginaDe = new Map<string, { pagina: string; imp: number }>();
  for (const f of qPag) {
    const k = normalizar(f.keys![0]);
    const x = paginaDe.get(k);
    if (!x || f.impressions > x.imp) paginaDe.set(k, { pagina: f.keys![1], imp: f.impressions });
  }
  const oportunidades = [...act.values()]
    .filter((f) => f.impressions >= MIN_IMPRESIONES && f.position >= 3.5 && f.position < 15.5)
    .sort((x, y) => y.impressions - x.impressions)
    .slice(0, 12)
    .map((f) => ({
      palabra: f.keys![0],
      posicion: Math.round(f.position * 10) / 10,
      impresiones: f.impressions,
      clics: f.clicks,
      pagina: paginaDe.get(f.keys![0])?.pagina ?? null,
    }));

  const t = tot[0];
  const ta = totAnt[0];
  return {
    clics: { actual: t?.clicks ?? 0, anterior: ta?.clicks ?? 0 } as Par,
    impresiones: { actual: t?.impressions ?? 0, anterior: ta?.impressions ?? 0 } as Par,
    posicionMedia: { actual: pos(t), anterior: pos(ta) } as Par,
    seguidas,
    top,
    suben,
    bajan,
    oportunidades,
  };
}

// ───────────── GA4: visitas orgánicas y contactos desde la web ─────────────
type InformeGA = {
  dimensionHeaders?: { name: string }[];
  metricHeaders?: { name: string }[];
  rows?: { dimensionValues?: { value: string }[]; metricValues?: { value: string }[] }[];
};

function filasGA(r: InformeGA) {
  const dims = (r.dimensionHeaders ?? []).map((h) => h.name);
  const mets = (r.metricHeaders ?? []).map((h) => h.name);
  return (r.rows ?? []).map((row) => {
    const o: Record<string, string | number> = {};
    dims.forEach((d, i) => (o[d] = row.dimensionValues?.[i]?.value ?? ""));
    mets.forEach((m, i) => (o[m] = Number(row.metricValues?.[i]?.value ?? 0)));
    return o;
  });
}

// Eventos de la web que son una llamada o un WhatsApp (el nombre lo pone quien configuró GA4)
const RE_WHATSAPP = /whats|wa_|wa\.me/i;
const RE_LLAMADA = /llamad|telef|phone|call|(^|_)tel($|_)/i;

async function datosWeb(a: AjustesNegocio, p: { actual: Rango; anterior: Rango }, negocio: Negocio) {
  if (!a.propiedad) throw new Error("Falta elegir la propiedad de Analytics en «Conexión con Google».");
  const url = `https://analyticsdata.googleapis.com/v1beta/${a.propiedad}:runReport`;
  const rangos = [
    { startDate: p.actual.inicio, endDate: p.actual.fin, name: "actual" },
    { startDate: p.anterior.inicio, endDate: p.anterior.fin, name: "anterior" },
  ];
  const tienda = negocio === "tienda";
  const [organico, eventos, salientes] = await Promise.all([
    llamarGoogle<InformeGA>("ga", url, {
      method: "POST",
      body: {
        dateRanges: rangos,
        dimensions: [{ name: "sessionDefaultChannelGroup" }],
        metrics: [{ name: "sessions" }, { name: "activeUsers" }, { name: "keyEvents" }, ...(tienda ? [{ name: "purchaseRevenue" }] : [])],
        dimensionFilter: { filter: { fieldName: "sessionDefaultChannelGroup", stringFilter: { matchType: "EXACT", value: "Organic Search" } } },
      },
    }),
    llamarGoogle<InformeGA>("ga", url, {
      method: "POST",
      body: {
        dateRanges: rangos,
        dimensions: [{ name: "eventName" }],
        metrics: [{ name: "eventCount" }],
        dimensionFilter: {
          filter: {
            fieldName: "eventName",
            stringFilter: { matchType: "PARTIAL_REGEXP", value: "whats|wa_|llamad|telef|phone|call|tel", caseSensitive: false },
          },
        },
        limit: 50,
      },
    }),
    // La medición mejorada de GA4 guarda los clics a otras webs (evento «click» con su enlace): los de wa.me o
    // api.whatsapp.com son WhatsApp aunque la web no tenga un evento propio. Los «tel:» solo salen si alguien los etiqueta.
    llamarGoogle<InformeGA>("ga", url, {
      method: "POST",
      body: {
        dateRanges: rangos,
        dimensions: [{ name: "linkUrl" }],
        metrics: [{ name: "eventCount" }],
        dimensionFilter: {
          andGroup: {
            expressions: [
              { filter: { fieldName: "eventName", stringFilter: { matchType: "EXACT", value: "click" } } },
              { filter: { fieldName: "linkUrl", stringFilter: { matchType: "PARTIAL_REGEXP", value: "wa\\.me|whatsapp|^tel:", caseSensitive: false } } },
            ],
          },
        },
        limit: 50,
      },
    }).catch(() => ({}) as InformeGA),
  ]);

  const fo = filasGA(organico);
  const v = (rango: string, m: string) => {
    const f = fo.find((x) => x.dateRange === rango);
    return f ? Number(f[m] ?? 0) : 0;
  };
  const par = (m: string): Par => ({ actual: v("actual", m), anterior: v("anterior", m) });

  const porEvento = new Map<string, { actual: number; anterior: number }>();
  for (const f of filasGA(eventos)) {
    const n = String(f.eventName);
    if (!RE_WHATSAPP.test(n) && !RE_LLAMADA.test(n)) continue;
    const x = porEvento.get(n) ?? { actual: 0, anterior: 0 };
    if (f.dateRange === "anterior") x.anterior += Number(f.eventCount);
    else x.actual += Number(f.eventCount);
    porEvento.set(n, x);
  }
  const lista: { evento: string; tipo: string; actual: number; anterior: number; medicionMejorada?: boolean }[] = [...porEvento.entries()].map(
    ([evento, x]) => ({ evento, tipo: RE_WHATSAPP.test(evento) ? "whatsapp" : "llamada", ...x })
  );
  // Clics salientes a WhatsApp o al teléfono (medición mejorada). Solo cuentan si la web no tiene ya un evento propio
  // de ese tipo, para no sumar dos veces el mismo clic.
  const porTipoSaliente = { whatsapp: { actual: 0, anterior: 0 }, llamada: { actual: 0, anterior: 0 } };
  for (const f of filasGA(salientes)) {
    const enlace = String(f.linkUrl ?? "");
    const tipo = /^tel:/i.test(enlace) ? "llamada" : "whatsapp";
    const x = porTipoSaliente[tipo];
    if (f.dateRange === "anterior") x.anterior += Number(f.eventCount);
    else x.actual += Number(f.eventCount);
  }
  for (const tipo of ["whatsapp", "llamada"] as const) {
    const x = porTipoSaliente[tipo];
    const yaHay = lista.some((e) => e.tipo === tipo && (e.actual > 0 || e.anterior > 0));
    if (!yaHay && (x.actual > 0 || x.anterior > 0))
      lista.push({ evento: tipo === "whatsapp" ? "click (enlace a WhatsApp)" : "click (enlace tel:)", tipo, ...x, medicionMejorada: true });
  }
  const suma = (tipo: string): Par =>
    lista.filter((e) => e.tipo === tipo).reduce((s, e) => ({ actual: s.actual! + e.actual, anterior: s.anterior! + e.anterior }), { actual: 0, anterior: 0 } as Par);

  return {
    sesiones: par("sessions"),
    usuarios: par("activeUsers"),
    eventosClave: par("keyEvents"),
    ingresos: tienda ? par("purchaseRevenue") : null,
    llamadasWeb: suma("llamada"),
    whatsappWeb: suma("whatsapp"),
    eventos: lista.sort((x, y) => y.actual - x.actual),
  };
}

// ───────────── Ficha de Google: llamadas, WhatsApp, web, cómo llegar ─────────────
const METRICAS_FICHA = ["CALL_CLICKS", "MESSAGING_CLICKS", "WEBSITE_CLICKS", "BUSINESS_DIRECTION_REQUESTS"] as const;

function fechaParams(url: URL, prefijo: string, iso: string) {
  const [y, m, d] = iso.split("-").map(Number);
  url.searchParams.set(`${prefijo}.year`, String(y));
  url.searchParams.set(`${prefijo}.month`, String(m));
  url.searchParams.set(`${prefijo}.day`, String(d));
}

async function datosFicha(a: AjustesNegocio, p: { actual: Rango; anterior: Rango }) {
  if (!a.ficha) throw new Error("Falta elegir la ficha en «Conexión con Google».");
  const ubicacion = a.ficha.split("/").slice(2).join("/");
  const url = new URL(`https://businessprofileperformance.googleapis.com/v1/${ubicacion}:fetchMultiDailyMetricsTimeSeries`);
  for (const m of METRICAS_FICHA) url.searchParams.append("dailyMetrics", m);
  fechaParams(url, "dailyRange.startDate", p.anterior.inicio);
  fechaParams(url, "dailyRange.endDate", p.actual.fin);
  type Serie = {
    dailyMetric: string;
    timeSeries?: { datedValues?: { date: { year: number; month: number; day: number }; value?: string }[] };
  };
  const r = await llamarGoogle<{ multiDailyMetricTimeSeries?: { dailyMetricTimeSeries?: Serie[] }[] }>("ficha", url.toString());
  const tot: Record<string, { actual: number; anterior: number }> = {};
  for (const b of r.multiDailyMetricTimeSeries ?? [])
    for (const s of b.dailyMetricTimeSeries ?? []) {
      const x = (tot[s.dailyMetric] ??= { actual: 0, anterior: 0 });
      for (const dv of s.timeSeries?.datedValues ?? []) {
        const f = `${dv.date.year}-${String(dv.date.month).padStart(2, "0")}-${String(dv.date.day).padStart(2, "0")}`;
        const n = Number(dv.value ?? 0);
        if (f >= p.actual.inicio && f <= p.actual.fin) x.actual += n;
        else if (f >= p.anterior.inicio && f <= p.anterior.fin) x.anterior += n;
      }
    }
  const par = (m: string): Par => ({ actual: tot[m]?.actual ?? 0, anterior: tot[m]?.anterior ?? 0 });
  return {
    llamadas: par("CALL_CLICKS"),
    whatsapp: par("MESSAGING_CLICKS"),
    clicsWeb: par("WEBSITE_CLICKS"),
    comoLlegar: par("BUSINESS_DIRECTION_REQUESTS"),
  };
}

// ───────────── Avisos: lo que ha caído y conviene mirar ─────────────
const CAIDA = 0.2; // −20 % o más
const MIN_BASE = 10; // con menos de 10 la semana anterior, un −20 % es ruido

type Aviso = { tipo: "caida" | "top10"; texto: string; detalle?: string[] };

function avisosDe(
  posiciones: Bloque<Awaited<ReturnType<typeof datosPosiciones>>>,
  web: Bloque<Awaited<ReturnType<typeof datosWeb>>>,
  ficha: Bloque<Awaited<ReturnType<typeof datosFicha>>>,
  dinorank: Bloque<Awaited<ReturnType<typeof trackingDinorank>>> | null
): Aviso[] {
  const avisos: Aviso[] = [];
  const pct = (x: number) => `${Math.round(x * 100).toLocaleString("es-ES")} %`;
  const num = (x: number, eur?: boolean) => (eur ? `${Math.round(x).toLocaleString("es-ES")} €` : Math.round(x).toLocaleString("es-ES"));
  const caida = (nombre: string, par: Par | null | undefined, eur?: boolean) => {
    if (!par || par.anterior === null || par.actual === null || par.anterior < MIN_BASE) return;
    const c = (par.actual - par.anterior) / par.anterior;
    if (c <= -CAIDA) avisos.push({ tipo: "caida", texto: `${nombre}: ${num(par.anterior, eur)} → ${num(par.actual, eur)} (${pct(c)})` });
  };
  if (ficha.ok) {
    caida("Clics en «Llamar» de la ficha de Google", ficha.datos.llamadas);
    caida("Clics en WhatsApp de la ficha de Google", ficha.datos.whatsapp);
  }
  if (web.ok) {
    caida("Clics en el teléfono de la web", web.datos.llamadasWeb);
    caida("Clics en WhatsApp de la web", web.datos.whatsappWeb);
    caida("Visitas a la web desde Google (sesiones)", web.datos.sesiones);
    caida("Ventas de visitas desde Google (ingresos orgánicos)", web.datos.ingresos, true);
  }
  if (posiciones.ok) {
    caida("Clics en los resultados de Google", posiciones.datos.clics);
    const fuera = posiciones.datos.seguidas.filter(
      (f) => f.posicion.anterior !== null && f.posicion.anterior <= 10 && f.posicion.actual !== null && f.posicion.actual > 10
    );
    if (fuera.length)
      avisos.push({
        tipo: "top10",
        texto: `${fuera.length === 1 ? "Una palabra que seguimos sale" : `${fuera.length} palabras que seguimos salen`} del top 10 en Search Console`,
        detalle: fuera.map((f) => `${f.palabra}: ${f.posicion.anterior!.toLocaleString("es-ES")} → ${f.posicion.actual!.toLocaleString("es-ES")}`),
      });
  }
  if (dinorank?.ok) {
    const d = dinorank.datos;
    const fuera = d.palabras
      .filter((f) => f.anterior !== null && f.anterior <= 10 && (f.actual === null || f.actual > 10))
      .sort((x, y) => (y.volumen ?? 0) - (x.volumen ?? 0));
    if (fuera.length)
      avisos.push({
        tipo: "top10",
        texto: `${fuera.length === 1 ? "Una palabra sale" : `${fuera.length} palabras salen`} del top 10 en DinoRANK${d.fechaAnterior ? ` desde el ${d.fechaAnterior.slice(8, 10)}/${d.fechaAnterior.slice(5, 7)}` : ""}`,
        detalle: fuera
          .slice(0, 10)
          .map((f) => `${f.palabra}${f.grupo ? ` (${f.grupo})` : ""}: ${f.anterior} → ${f.actual ?? "+100"}${f.volumen ? ` · ${f.volumen.toLocaleString("es-ES")} búsq./mes` : ""}`),
      });
  }
  return avisos;
}

// ───────────── Rutas ─────────────
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  // semanas=0 es la última semana; 1, la anterior a esa… (para mirar atrás)
  const atras = Math.min(12, Math.max(0, Number(q.get("semanas")) || 0));
  const elegidos = q.get("negocio") ? [negocioDe(q.get("negocio"))] : NEGOCIOS;
  try {
    const [ajustes, palabras] = await Promise.all([leerAjustes(), leerPalabras()]);
    // Search Console y la ficha tardan unos días en cerrar las cifras: la semana termina hace 3 días
    const p = periodos(7, 3 + atras * 7);
    // DinoRANK mide cada día: hoy (o el día de la semana elegida) frente a 7 días antes
    const finDino = isoDia(haceDias(atras * 7));
    const finDinoAnt = isoDia(haceDias(atras * 7 + 7));
    const negocios = await Promise.all(
      elegidos.map(async (n) => {
        const a = ajustes[n] ?? {};
        const dominio = dominioDeSitio(a.sitio) ?? DOMINIO[n];
        const [posiciones, web, ficha, dinorank] = await Promise.all([
          bloque(() => datosPosiciones(a, p, palabras[n])),
          bloque(() => datosWeb(a, p, n)),
          bloque(() => datosFicha(a, p)),
          dinorankConfigurado() ? bloque(() => trackingDinorank(dominio, finDino, finDinoAnt)) : Promise.resolve(null),
        ]);
        const avisos = avisosDe(posiciones, web, ficha, dinorank);
        return { negocio: n, nombre: NOMBRE_NEGOCIO[n], palabras: palabras[n], avisos, posiciones, web, ficha, dinorank };
      })
    );
    return Response.json({
      periodo: p,
      dinorank: { configurado: dinorankConfigurado(), fin: finDino, finAnterior: finDinoAnt },
      minImpresiones: MIN_IMPRESIONES,
      negocios,
    });
  } catch (e) {
    return respuestaError(e);
  }
}

// Guarda la lista de palabras clave que se siguen en un negocio
export async function PUT(req: NextRequest) {
  try {
    const cuerpo = (await req.json()) as { negocio?: string; palabras?: unknown };
    const negocio = negocioDe(cuerpo.negocio);
    if (!Array.isArray(cuerpo.palabras)) return Response.json({ error: "Faltan las palabras clave" }, { status: 400 });
    const lista = [
      ...new Set(
        cuerpo.palabras
          .map((x) => String(x).replace(/\s+/g, " ").trim().toLowerCase())
          .filter((x) => x.length > 0 && x.length <= 80)
      ),
    ].slice(0, 40);
    const k = await kv();
    const actual = (await k.get<Partial<Record<Negocio, string[]>>>(K_PALABRAS)) ?? {};
    await k.set(K_PALABRAS, { ...actual, [negocio]: lista });
    return Response.json({ ok: true, negocio, palabras: lista });
  } catch (e) {
    return respuestaError(e);
  }
}
