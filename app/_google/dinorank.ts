// DinoRANK: posiciones diarias del módulo «Tracking de posiciones», por su API (https://api.dinorank.com/docs/docs.html).
// Solo se usa en el servidor. La clave va en la variable de entorno DINORANK_API_KEY (Vercel).
//
// La documentación no dice cómo es la respuesta de /api/v1/tracking, así que se lee de forma tolerante:
// se busca la lista de palabras clave y, en cada una, su historial de posiciones por fecha o, si no hay,
// la posición actual y la anterior. Si no se reconoce, se devuelve un trozo de la respuesta para ajustar esto.

const BASE = "https://api.dinorank.com/api/v1";

export function dinorankConfigurado() {
  return Boolean(process.env.DINORANK_API_KEY);
}

/** spasalamanca.com a partir de la propiedad de Search Console (sc-domain:… o https://www…/). */
export function dominioDeSitio(sitio?: string) {
  if (!sitio) return undefined;
  return sitio
    .replace(/^sc-domain:/, "")
    .replace(/^https?:\/\//, "")
    .replace(/^www\./, "")
    .replace(/\/.*$/, "")
    .toLowerCase();
}

export type PosicionDino = {
  palabra: string;
  url?: string;
  actual: number | null; // null: fuera del top 100 o sin dato
  anterior: number | null;
  volumen?: number;
};
export type DatosDino = {
  dominio: string;
  fecha?: string; // última fecha con dato
  fechaAnterior?: string;
  palabras: PosicionDino[];
  sinReconocer?: string; // trozo de la respuesta si no se ha sabido leer
};

type Obj = Record<string, unknown>;
const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const RE_FECHA = /^\d{4}-\d{2}-\d{2}/;

function numero(v: unknown): number | null {
  if (typeof v === "number" && isFinite(v)) return v;
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Number(v);
  return null;
}
/** 0, negativa o mayor de 100 es «no posiciona». */
function posicion(v: unknown): number | null {
  const n = numero(v);
  return n !== null && n > 0 && n <= 100 ? n : null;
}

const CLAVE_PALABRA = /^(keyword|kw|keyword_?name|palabra(_?clave)?|query|term|busqueda|search)$/i;
const CLAVE_POS = /^(pos|position|posicion|posición|rank|ranking|current_?(pos|position|rank)|pos(ition)?_?(actual|current|now|hoy)|last_?position)$/i;
const CLAVE_POS_ANT = /^(prev(ious)?_?(pos|position|rank)?|(pos|position|posicion|rank)_?(prev(ious)?|anterior|old|before|ayer|last_?week)|anterior|old_?position)$/i;
const CLAVE_VOL = /^(volume|volumen|search_?volume|vol|busquedas)$/i;
const CLAVE_URL = /^(url|landing|page|pagina)$/i;
const CLAVE_HIST = /^(history|historial|historico|evolution|evolucion|evolución|positions|posiciones|rankings|serie|series|dates|fechas|days|dias|data)$/i;

/** Busca la lista más larga de objetos que tengan un campo de palabra clave. */
function buscarLista(v: unknown, prof = 0): Obj[] | null {
  if (prof > 6) return null;
  let mejor: Obj[] | null = null;
  const considerar = (l: Obj[] | null) => {
    if (l && (!mejor || l.length > mejor.length)) mejor = l;
  };
  if (Array.isArray(v)) {
    const objs = v.filter(esObj);
    if (objs.length && objs.filter((o) => Object.keys(o).some((k) => CLAVE_PALABRA.test(k))).length >= objs.length / 2) considerar(objs);
    for (const x of v.slice(0, 5)) considerar(buscarLista(x, prof + 1));
  } else if (esObj(v)) {
    // Diccionario {«palabra»: {...}}
    const vals = Object.values(v);
    if (vals.length > 1 && vals.every(esObj) && vals.some((o) => Object.keys(o as Obj).some((k) => CLAVE_POS.test(k) || CLAVE_HIST.test(k))))
      considerar(Object.entries(v).map(([k, o]) => ({ keyword: k, ...(o as Obj) })));
    for (const x of vals) considerar(buscarLista(x, prof + 1));
  }
  return mejor;
}

/** Historial de una palabra: [{fecha, posicion}] ordenado por fecha. */
function historial(o: Obj): { fecha: string; pos: number | null }[] {
  const salida: { fecha: string; pos: number | null }[] = [];
  const leer = (h: unknown) => {
    if (Array.isArray(h)) {
      for (const x of h) {
        if (!esObj(x)) continue;
        const f = Object.entries(x).find(([k, val]) => /date|fecha|day|dia/i.test(k) && typeof val === "string" && RE_FECHA.test(val))?.[1] as string | undefined;
        const p = Object.entries(x).find(([k]) => CLAVE_POS.test(k))?.[1];
        if (f) salida.push({ fecha: f.slice(0, 10), pos: posicion(p) });
      }
    } else if (esObj(h)) {
      for (const [k, val] of Object.entries(h)) if (RE_FECHA.test(k)) salida.push({ fecha: k.slice(0, 10), pos: posicion(esObj(val) ? Object.entries(val).find(([kk]) => CLAVE_POS.test(kk))?.[1] : val) });
    }
  };
  for (const [k, val] of Object.entries(o)) if (CLAVE_HIST.test(k)) leer(val);
  // Fechas como claves directas del objeto
  if (!salida.length) for (const [k, val] of Object.entries(o)) if (RE_FECHA.test(k)) salida.push({ fecha: k.slice(0, 10), pos: posicion(val) });
  return salida.sort((a, b) => a.fecha.localeCompare(b.fecha));
}

/** Lee la respuesta de /tracking. `fin` y `finAnterior`: últimos días de cada semana (AAAA-MM-DD). */
export function leerTracking(dominio: string, json: unknown, fin: string, finAnterior: string): DatosDino {
  const lista = buscarLista(json);
  if (!lista || !lista.length) return { dominio, palabras: [], sinReconocer: JSON.stringify(json).slice(0, 1500) };
  let fecha: string | undefined;
  let fechaAnterior: string | undefined;
  const palabras: PosicionDino[] = [];
  for (const o of lista) {
    const palabra = String(Object.entries(o).find(([k]) => CLAVE_PALABRA.test(k))?.[1] ?? "").trim();
    if (!palabra) continue;
    const url = Object.entries(o).find(([k, v]) => CLAVE_URL.test(k) && typeof v === "string")?.[1] as string | undefined;
    const volumen = numero(Object.entries(o).find(([k]) => CLAVE_VOL.test(k))?.[1]) ?? undefined;
    const h = historial(o);
    let actual: number | null = null;
    let anterior: number | null = null;
    if (h.length) {
      // Último dato hasta el final de cada semana
      const hasta = (f: string) => [...h].reverse().find((x) => x.fecha <= f);
      const a = hasta(fin) ?? h[h.length - 1];
      const b = hasta(finAnterior);
      actual = a?.pos ?? null;
      anterior = b?.pos ?? null;
      // Si el historial no llega a esta semana pero hay posición actual suelta, vale esa
      const suelta = Object.entries(o).find(([k]) => CLAVE_POS.test(k));
      if (suelta && a && a.fecha <= finAnterior) actual = posicion(suelta[1]);
      if (a && (!fecha || a.fecha > fecha)) fecha = a.fecha;
      if (b && (!fechaAnterior || b.fecha > fechaAnterior)) fechaAnterior = b.fecha;
    } else {
      actual = posicion(Object.entries(o).find(([k]) => CLAVE_POS.test(k))?.[1]);
      anterior = posicion(Object.entries(o).find(([k]) => CLAVE_POS_ANT.test(k))?.[1]);
    }
    palabras.push({ palabra, url, actual, anterior, volumen });
  }
  if (!palabras.length) return { dominio, palabras: [], sinReconocer: JSON.stringify(json).slice(0, 1500) };
  // Hay palabras pero no se ha encontrado ninguna posición: se enseña cómo viene una para ajustar la lectura
  if (palabras.every((x) => x.actual === null && x.anterior === null)) {
    const raiz = esObj(json) ? Object.keys(json).join(", ") : Array.isArray(json) ? "lista" : typeof json;
    return { dominio, palabras: [], sinReconocer: `Raíz: ${raiz}\nPrimeras palabras: ${JSON.stringify(lista.slice(0, 2)).slice(0, 2500)}` };
  }
  palabras.sort((x, y) => (x.actual ?? 999) - (y.actual ?? 999) || x.palabra.localeCompare(y.palabra));
  return { dominio, fecha, fechaAnterior, palabras };
}

export async function trackingDinorank(dominio: string, fin: string, finAnterior: string): Promise<DatosDino> {
  // Sin espacios, saltos de línea ni comillas que se cuelen al pegarla en Vercel
  const clave = process.env.DINORANK_API_KEY?.trim().replace(/^["']|["']$/g, "");
  if (!clave) throw new Error("Falta la clave de DinoRANK: añade DINORANK_API_KEY en Vercel (DinoRANK › Perfil › API).");
  const res = await fetch(`${BASE}/tracking`, {
    method: "POST",
    headers: { "X-API-Key": clave, "Content-Type": "application/json" },
    body: JSON.stringify({ domain: dominio, country: "es", language: "es" }),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  const texto = await res.text();
  let json: unknown = null;
  try {
    json = texto ? JSON.parse(texto) : null;
  } catch {
    throw new Error(`DinoRANK no ha devuelto datos legibles (HTTP ${res.status}).`);
  }
  if (!res.ok || (esObj(json) && json.ok === false)) {
    const err = esObj(json) && esObj(json.error) ? (json.error as Obj) : {};
    if (res.status === 401)
      throw new Error(
        `DinoRANK no acepta la clave (DINORANK_API_KEY)${err.message ? `: «${String(err.message)}»` : ""}. Revísala en DinoRANK › Perfil › API.`
      );
    throw new Error(`DinoRANK: ${String(err.message ?? `error ${res.status}`)}`);
  }
  return leerTracking(dominio, json, fin, finAnterior);
}
