// Keyword research con DinoRANK: lectura de las respuestas de /api/v1/keyword-research y /api/v1/tfidf.
// La documentación de DinoRANK (https://api.dinorank.com/docs/docs.html) solo dice que la respuesta trae
// «la keyword consultada, el país, el idioma, la fuente y el bloque data con el análisis», sin el detalle de los campos.
// Por eso se lee de forma tolerante: se buscan las métricas por el nombre del campo (volumen, dificultad, CPC…) y
// cualquier lista de palabras que venga dentro. Lo que no se reconoce se enseña tal cual en el panel para ajustarlo.

type Obj = Record<string, unknown>;
const esObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);

export type Mes = { mes: string; valor: number };
export type Idea = {
  palabra: string;
  volumen?: number;
  dificultad?: number;
  cpc?: number;
  competencia?: number | string;
  intencion?: string;
  tendencia?: Mes[];
  /** Parecido con la palabra buscada (score de DinoRANK, 0-1) */
  relevancia?: number;
  /** Dificultad estimada por la Suite (0-100) según quién sale en el top 10 de Google */
  dificultadEstimada?: number;
  dificultadDetalle?: string;
};
export type Lista = { clave: string; titulo: string; ideas: Idea[] };
export type Serp = { posicion?: number; url: string; titulo?: string; dominio: string };
export type ResultadoKR = {
  palabra: string;
  pais: string;
  fuente?: string;
  semilla: Idea;
  /** Otros datos sueltos de la palabra que la Suite no conoce (se enseñan tal cual) */
  otros: { nombre: string; valor: string }[];
  listas: Lista[];
  serp: Serp[];
  /** Si no se ha encontrado nada útil, trozo de la respuesta para ajustar la lectura */
  sinReconocer?: string;
  /** Respuesta completa recortada, para «Ver respuesta de DinoRANK» */
  crudo: string;
};
export type Termino = { termino: string; valores: Record<string, number> };
export type ResultadoTfidf = {
  palabra: string;
  columnas: string[];
  terminos: Termino[];
  /** Si DinoRANK ha analizado también nuestra página (la URL que se manda): cada término lleva «tuya» (veces que la usa) */
  conNuestra?: boolean;
  /** Tamaño de cada página analizada (la nuestra con nuestra: true) */
  paginas?: PaginaAnalizada[];
  sinReconocer?: string;
  crudo: string;
};
export type PaginaAnalizada = { url: string; titulo?: string; palabras?: number; encabezados?: number; vecesKeyword?: number; nuestra?: boolean };
export type FilaSC = { palabra: string; clics?: number; impresiones?: number; posicion?: number; ctr?: number; url?: string };
export type ResultadoSC = { url: string; desde: string; hasta: string; filas: FilaSC[]; sinReconocer?: string; crudo: string };
export type Canibalizacion = { palabra: string; impresiones?: number; urls: { url: string; clics?: number; impresiones?: number; posicion?: number; dispositivos?: string[] }[] };

const K_PALABRA = /^(keyword|keywords?_?name|kw|palabra(_?clave)?|query|term|busqueda|búsqueda|search_?term|text|texto)$/i;
const K_VOLUMEN = /^(vol|volume|volumen|search_?volume|vol_?busquedas|busquedas|búsquedas|avg_?monthly_?searches|monthly_?searches_?avg|searches|sv)$/i;
const K_DIFICULTAD = /^(kd|difficulty|dificultad|keyword_?difficulty|seo_?difficulty|dif|dificultad_?seo)$/i;
const K_CPC = /^(cpc|cost_?per_?click|cpc_?(eur|usd|medio|avg)?)$/i;
const K_COMPETENCIA = /^(competition|competencia|competition_?(index|level)|comp|competencia_?sem)$/i;
const K_INTENCION = /^(intent|intencion|intención|search_?intent|tipo_?intencion)$/i;
const K_TENDENCIA = /^(trend|trends|tendencia|monthly_?searches|history|historico|histórico|evolution|evolucion|evolución|meses|months|estacionalidad|seasonality)$/i;
const K_URL = /^(url|link|landing|enlace)$/i;
const K_POS = /^(pos|position|posicion|posición|rank|rank_?absolute|ranking)$/i;
const K_TITULO = /^(title|titulo|título|name)$/i;
const K_TERMINO = /^(term|termino|término|word|palabra|keyword|token|ngram|n_?gram|lemma|concepto|text)$/i;
const RE_MES = /^\d{4}-\d{2}/;

const TITULOS: [RegExp, string][] = [
  [/relac|related/i, "Palabras relacionadas"],
  [/sugeren|suggest|autocomplet/i, "Sugerencias de Google"],
  [/pregunt|question|faq|paa/i, "Preguntas que hace la gente"],
  [/long_?tail|cola/i, "Long tail"],
  [/idea|items|keywords|results|resultados/i, "Ideas"],
  [/similar|semant/i, "Palabras similares"],
];

/** Número a partir de 1200, "1.200", "0,45", "1,2K"… null si no es un número. */
export function aNumero(v: unknown): number | null {
  if (typeof v === "number") return isFinite(v) ? v : null;
  if (typeof v !== "string") return null;
  let t = v.trim().replace(/\s|€|\$|%/g, "");
  if (!t) return null;
  const mult = /k$/i.test(t) ? 1000 : /m$/i.test(t) ? 1_000_000 : 1;
  t = t.replace(/[km]$/i, "");
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); // 1.200 (miles)
  else if (/^-?\d+,\d+$/.test(t)) t = t.replace(",", "."); // 0,45 (decimal)
  else if (/^-?\d{1,3}(,\d{3})+$/.test(t)) t = t.replace(/,/g, ""); // 1,200 (miles en inglés)
  if (!/^-?\d+(\.\d+)?$/.test(t)) return null;
  return Number(t) * mult;
}

const campo = (o: Obj, re: RegExp) => Object.entries(o).find(([k]) => re.test(k));
const num = (o: Obj, re: RegExp) => {
  const c = campo(o, re);
  return c ? aNumero(c[1]) ?? undefined : undefined;
};
const texto = (o: Obj, re: RegExp) => {
  const c = campo(o, re);
  if (!c) return undefined;
  if (typeof c[1] === "string" && c[1].trim()) return c[1].trim();
  if (Array.isArray(c[1]) && c[1].every((x) => typeof x === "string")) return (c[1] as string[]).join(", ");
  return undefined;
};

/** Serie mensual: [12, 30…], [{month, volume}…] o {"2026-01": 120…}. */
function leerTendencia(v: unknown): Mes[] | undefined {
  const salida: Mes[] = [];
  // DinoRANK: "20;30;20;…" (12 meses, del más antiguo al último mes cerrado)
  if (typeof v === "string" && /^\s*\d+(\.\d+)?(\s*[;,]\s*\d+(\.\d+)?)+\s*$/.test(v)) {
    const valores = v.split(/[;,]/).map((x) => Number(x.trim()));
    const hoy = new Date();
    valores.forEach((valor, i) => {
      const d = new Date(Date.UTC(hoy.getUTCFullYear(), hoy.getUTCMonth() - (valores.length - i), 15));
      salida.push({ mes: d.toISOString().slice(0, 7), valor });
    });
    return salida.length >= 2 ? salida : undefined;
  }
  if (Array.isArray(v)) {
    v.forEach((x, i) => {
      const n = aNumero(x);
      if (n !== null) return salida.push({ mes: String(i + 1), valor: n });
      if (!esObj(x)) return;
      const año = aNumero(campo(x, /^(year|año|anio|ano)$/i)?.[1]);
      const mesNum = aNumero(campo(x, /^(month|mes)$/i)?.[1]);
      const fecha = Object.values(x).find((y) => typeof y === "string" && RE_MES.test(y)) as string | undefined;
      const valor =
        num(x, K_VOLUMEN) ?? num(x, /^(value|valor|count|total)$/i) ?? Object.values(x).map(aNumero).find((n) => n !== null && n > 31 && n < 1900) ?? undefined;
      if (valor === undefined) return;
      const mes = fecha ? fecha.slice(0, 7) : año && mesNum ? `${año}-${String(mesNum).padStart(2, "0")}` : String(campo(x, /^(month|mes|date|fecha)$/i)?.[1] ?? i + 1);
      salida.push({ mes, valor });
    });
  } else if (esObj(v)) {
    for (const [k, val] of Object.entries(v)) {
      const n = aNumero(esObj(val) ? num(val, K_VOLUMEN) : val);
      if (n !== null && n !== undefined) salida.push({ mes: k, valor: n });
    }
  }
  if (salida.length < 2) return undefined;
  if (salida.every((x) => RE_MES.test(x.mes))) salida.sort((a, b) => a.mes.localeCompare(b.mes));
  return salida;
}

function leerIdea(o: Obj): Idea | null {
  const palabra = texto(o, K_PALABRA);
  if (!palabra || palabra.length > 120) return null;
  const comp = campo(o, K_COMPETENCIA)?.[1];
  const compNum = aNumero(comp);
  const tend = campo(o, K_TENDENCIA)?.[1];
  // DinoRANK: cuántos de los 10 primeros resultados de Google son de compra o de información
  const trans = aNumero(o.transaccionales);
  const info = aNumero(o.informativas);
  const intencion =
    texto(o, K_INTENCION) ??
    (trans !== null && info !== null && trans + info > 0 ? `${trans >= info ? "Transaccional" : "Informativa"} (${trans} resultados de compra y ${info} informativos)` : undefined);
  return {
    palabra,
    volumen: num(o, K_VOLUMEN),
    dificultad: num(o, K_DIFICULTAD),
    cpc: num(o, K_CPC),
    // La competencia de DinoRANK (la de Google Ads) va de 0 a 1: se pasa a 0-100
    competencia: compNum !== null ? Math.round(compNum <= 1 ? compNum * 100 : compNum) : typeof comp === "string" && comp.trim() ? comp.trim() : undefined,
    intencion,
    tendencia: tend !== undefined ? leerTendencia(tend) : undefined,
    ...dificultadSerp(leerSerpDinorank(o.serp), palabra),
  };
}

// Webs grandes: si salen en el top 10, cuesta más entrar
const GRANDES =
  /(^|\.)(amazon|elcorteingles|druni|primor|sephora|douglas|notino|lookfantastic|perfumesclub|promofarma|miravia|aliexpress|ebay|carrefour|mercadona|dosfarma|atida|mifarma|arenal|maquillalia|youtube|wikipedia|tiktok|instagram|facebook|pinterest|tripadvisor|booking|groupon|treatwell|elle|vogue|telva|hola|cosmopolitan|marie-claire|ocu)\./;

/**
 * Dificultad estimada (0-100) a partir del top 10 de Google: cada web grande suma 10, cada web de la propia marca 9 y
 * cada web pequeña 4. Con 10 tiendas pequeñas sale 40; con 10 webs grandes o de la marca, 90-100.
 */
export function dificultadSerp(serp: Serp[], palabra: string): { dificultadEstimada?: number; dificultadDetalle?: string } {
  const top = serp.filter((x) => (x.posicion ?? 99) <= 10).slice(0, 10);
  if (top.length < 3) return {};
  const marcas = normalizar(palabra)
    .split(" ")
    .filter((w) => w.length >= 5);
  let grandes = 0;
  let deMarca = 0;
  let suma = 0;
  for (const r of top) {
    const d = r.dominio.toLowerCase();
    if (GRANDES.test("." + d)) {
      grandes++;
      suma += 10;
    } else if (marcas.some((m) => d.replace(/[^a-z0-9]/g, "").includes(m))) {
      deMarca++;
      suma += 9;
    } else suma += 4;
  }
  const partes = [grandes ? `${grandes} ${grandes === 1 ? "web grande" : "webs grandes"}` : "", deMarca ? `${deMarca} de la marca` : "", `${top.length - grandes - deMarca} pequeñas`].filter(Boolean);
  return { dificultadEstimada: Math.min(100, suma), dificultadDetalle: `Top 10 de Google: ${partes.join(", ")}` };
}

const TIPOS: Record<string, string> = {
  relacionada: "Relacionadas",
  relacionadas: "Relacionadas",
  concordancia_amplia: "Concordancia amplia",
  concordancia_exacta: "Concordancia exacta",
  concordancia_frase: "Concordancia de frase",
  pregunta: "Preguntas",
  preguntas: "Preguntas",
  sugerencia: "Sugerencias",
};
const tituloTipo = (t: string) => TIPOS[t.toLowerCase()] ?? t.charAt(0).toUpperCase() + t.slice(1).replace(/_/g, " ");

function tituloLista(ruta: string[]): string {
  const k = ruta.filter((x) => !/^\d+$/.test(x) && !/^data$/i.test(x)).join(" ");
  for (const [re, t] of TITULOS) if (re.test(k)) return t;
  const ultimo = ruta.filter((x) => !/^\d+$/.test(x)).pop() ?? "Palabras";
  return ultimo.charAt(0).toUpperCase() + ultimo.slice(1).replace(/_/g, " ");
}

const dominioDe = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/.*$/, "");
  }
};

/** Recorre la respuesta y recoge las listas de palabras y la lista de resultados de Google. */
function recorrer(v: unknown, ruta: string[], listas: Lista[], serps: Serp[][], prof = 0) {
  if (prof > 7) return;
  if (Array.isArray(v)) {
    const objs = v.filter(esObj);
    const clave = ruta[ruta.length - 1] ?? "";
    // Lista de palabras sueltas: ["crema facial", "crema hidratante"…]
    if (v.length >= 2 && v.every((x) => typeof x === "string" && x.length <= 120 && !/^https?:/.test(x)) && !K_TENDENCIA.test(clave) && !K_URL.test(clave)) {
      listas.push({ clave: ruta.join("."), titulo: tituloLista(ruta), ideas: (v as string[]).map((palabra) => ({ palabra: palabra.trim() })) });
      return;
    }
    if (objs.length) {
      const conPalabra = objs.filter((o) => campo(o, K_PALABRA));
      const conUrl = objs.filter((o) => {
        const u = campo(o, K_URL)?.[1];
        return typeof u === "string" && /^https?:\/\//.test(u);
      });
      if (conUrl.length >= objs.length / 2 && conUrl.length >= 2 && conPalabra.length < objs.length / 2) {
        serps.push(
          conUrl.map((o, i) => {
            const url = String(campo(o, K_URL)![1]);
            return { posicion: num(o, K_POS) ?? i + 1, url, titulo: texto(o, K_TITULO), dominio: dominioDe(url) };
          })
        );
        return;
      }
      if (conPalabra.length >= objs.length / 2 && !K_TENDENCIA.test(clave)) {
        const ideas = conPalabra.map(leerIdea).filter((x): x is Idea => !!x);
        if (ideas.length) listas.push({ clave: ruta.join("."), titulo: tituloLista(ruta), ideas });
        // Puede haber listas dentro de cada palabra (p. ej. sus preguntas): se miran las primeras
      }
    }
    // Dentro de cada elemento puede haber más listas (p. ej. las ideas dentro de la palabra buscada)
    v.slice(0, 30).forEach((x, i) => {
      if (esObj(x)) recorrer(x, [...ruta, String(i)], listas, serps, prof + 1);
    });
  } else if (esObj(v)) {
    // Diccionario {«palabra»: {volume…}}
    const vals = Object.entries(v);
    // Diccionario {id: {keyword, vol, tipo…}} (formato de DinoRANK): una lista por «tipo»
    const conPalabra = vals.filter(([, x]) => esObj(x) && campo(x as Obj, K_PALABRA));
    const clavesId = vals.filter(([k]) => /^\d+$/.test(k)).length >= vals.length / 2;
    if (vals.length >= 2 && (clavesId || vals.length >= 3) && conPalabra.length >= vals.length / 2) {
      const porTipo = new Map<string, Idea[]>();
      for (const [, x] of conPalabra) {
        const idea = leerIdea(x as Obj);
        if (!idea) continue;
        const tipo = typeof (x as Obj).tipo === "string" ? String((x as Obj).tipo) : "";
        const score = aNumero((x as Obj).score);
        (porTipo.get(tipo) ?? porTipo.set(tipo, []).get(tipo)!).push(score !== null ? { ...idea, relevancia: score } : idea);
      }
      for (const [tipo, ideas] of porTipo)
        listas.push({ clave: [...ruta, tipo].join("."), titulo: tipo ? tituloTipo(tipo) : tituloLista(ruta), ideas });
      return;
    }
    if (vals.length >= 2 && vals.every(([, x]) => esObj(x) && campo(x as Obj, K_VOLUMEN) && !campo(x as Obj, K_PALABRA))) {
      const ideas = vals.map(([k, x]) => leerIdea({ keyword: k, ...(x as Obj) })).filter((x): x is Idea => !!x);
      listas.push({ clave: ruta.join("."), titulo: tituloLista(ruta), ideas });
      return;
    }
    for (const [k, x] of vals) if (!K_TENDENCIA.test(k)) recorrer(x, [...ruta, k], listas, serps, prof + 1);
  }
}

/** El objeto con las métricas de la palabra buscada: el primero (de arriba abajo) que tenga volumen o dificultad. */
function buscarSemilla(json: unknown, palabra: string): Obj | null {
  const cola: { v: unknown; prof: number }[] = [{ v: json, prof: 0 }];
  const norm = normalizar(palabra);
  let primero: Obj | null = null;
  while (cola.length) {
    const { v, prof } = cola.shift()!;
    if (esObj(v)) {
      const tieneMetricas = Object.entries(v).some(([k, x]) => (K_VOLUMEN.test(k) || K_DIFICULTAD.test(k)) && aNumero(x) !== null);
      if (tieneMetricas) {
        const p = texto(v, K_PALABRA);
        if (!p || normalizar(p) === norm) return v;
        primero ??= v;
      }
      if (prof < 7) for (const x of Object.values(v)) cola.push({ v: x, prof: prof + 1 });
    } else if (Array.isArray(v) && prof < 7) {
      for (const x of v.slice(0, 3)) cola.push({ v: x, prof: prof + 1 });
    }
  }
  return primero;
}

export const normalizar = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();

const CONOCIDOS = [K_PALABRA, K_VOLUMEN, K_DIFICULTAD, K_CPC, K_COMPETENCIA, K_INTENCION, K_TENDENCIA, /^(id|tipo|score|serp|informativas|transaccionales)$/i];

/** SERP de DinoRANK: texto JSON {"1": url, "2": url…} dentro de la palabra. */
function leerSerpDinorank(v: unknown): Serp[] {
  let o: unknown = v;
  if (typeof v === "string") {
    try {
      o = JSON.parse(v);
    } catch {
      return [];
    }
  }
  if (!esObj(o)) return [];
  return Object.entries(o)
    .filter(([k, u]) => /^\d+$/.test(k) && typeof u === "string" && /^https?:\/\//.test(u))
    .map(([k, u]) => {
      const url = String(u).replace(/&amp;/g, "&").replace(/[?&]srsltid=[^&]*/, "").replace(/\?$/, "");
      return { posicion: Number(k), url, dominio: dominioDe(url) };
    })
    .sort((a, b) => a.posicion - b.posicion);
}

export function leerKeywordResearch(palabra: string, pais: string, json: unknown): ResultadoKR {
  const crudo = JSON.stringify(json, null, 1).slice(0, 12_000);
  const raiz = esObj(json) ? json : {};
  const fuente = typeof raiz.source === "string" ? raiz.source : typeof raiz.fuente === "string" ? raiz.fuente : undefined;
  const so = buscarSemilla(json, palabra);
  const semilla: Idea = (so && leerIdea({ keyword: palabra, ...so })) || { palabra };
  semilla.palabra = palabra;
  // Datos sueltos de la semilla que no son métricas conocidas (p. ej. «estacionalidad», «resultados»)
  const otros: { nombre: string; valor: string }[] = [];
  if (so)
    for (const [k, v] of Object.entries(so)) {
      if (CONOCIDOS.some((re) => re.test(k))) continue;
      if (typeof v === "number" || (typeof v === "string" && v.length <= 60 && v.trim())) otros.push({ nombre: k.replace(/_/g, " "), valor: String(v) });
    }
  const listas: Lista[] = [];
  const serps: Serp[][] = [];
  recorrer(json, [], listas, serps);
  // Sin repetir la semilla ni palabras repetidas dentro de cada lista; las listas vacías fuera
  const limpias = listas
    .map((l) => {
      const vistas = new Set<string>([normalizar(palabra)]);
      return {
        ...l,
        ideas: l.ideas.filter((i) => {
          const k = normalizar(i.palabra);
          if (!k || vistas.has(k)) return false;
          vistas.add(k);
          return true;
        }),
      };
    })
    .filter((l) => l.ideas.length);
  const serpSemilla = so ? leerSerpDinorank(so.serp) : [];
  const serp = serpSemilla.length ? serpSemilla : serps.sort((a, b) => b.length - a.length)[0] ?? [];
  const nada = !so && !limpias.length && !serp.length;
  if (semilla.dificultadEstimada === undefined && serp.length) Object.assign(semilla, dificultadSerp(serp, palabra));
  return {
    palabra,
    pais,
    fuente,
    semilla,
    otros: otros.slice(0, 12),
    listas: limpias,
    serp: serp.slice(0, 20),
    sinReconocer: nada ? crudo.slice(0, 3000) : undefined,
    crudo,
  };
}

// Palabras vacías que no sirven solas como término semántico
const VACIAS = new Set(
  (
    "a al algo ante como con contra cual de del desde donde el ella en entre era es esa ese eso esta este esto ha hay la las le lo los mas me mi mis muy no nos o para pero por que se sin sobre su sus te tu tus un una uno unos y ya yo the and of to in for on with you your is are by at from or it this that more all our we be as an www com es html http https " +
    // Textos de tienda online que no dicen nada del tema
    "ademas aqui ahora cada compra comprar condiciones contacto cookies cuenta devoluciones envio envios cambios encontrar especial estilo fino gratis inicio mejores mas nuestra nuestras nuestros nuevo nuevos ofrece online pedido pedidos politica precio precios privacidad productos resultados sesion tienda tipos todo todos ver vida web"
  ).split(" ")
);

/**
 * Formato de DinoRANK (visto el 17/12/2026): data.analysis.absolutos = { url: { palabras: {«término»: veces},
 * palabras2: {…}, palabras3: {…}, encabezados, vecesKeyword, nPalabras } } por cada página que sale en Google.
 * Las semánticas son los términos que usan varias de esas páginas: se cuenta en cuántas sale cada uno.
 */
function tfidfDinorank(palabra: string, json: unknown): Termino[] | null {
  let absolutos: Obj | null = null;
  const buscar = (v: unknown, prof: number) => {
    if (absolutos || prof > 5 || !esObj(v)) return;
    if (esObj(v.absolutos)) absolutos = v.absolutos;
    else Object.values(v).forEach((x) => buscar(x, prof + 1));
  };
  buscar(json, 0);
  if (!absolutos) return null;
  // «urlCompara» es nuestra página (la URL que se manda), no una de la competencia
  const paginas = Object.entries(absolutos as Obj)
    .filter(([k, v]) => k !== "urlCompara" && esObj(v))
    .map(([, v]) => v as Obj);
  if (!paginas.length) return null;
  const cuenta = new Map<string, { paginas: number; veces: number }>();
  const semilla = new Set(normalizar(palabra).split(" "));
  for (const p of paginas) {
    for (const bloque of ["palabras", "palabras2", "palabras3"]) {
      const dic = p[bloque];
      if (!esObj(dic)) continue;
      for (const [t, n] of Object.entries(dic)) {
        const termino = t.trim().toLowerCase();
        const partes = normalizar(termino).split(" ").filter(Boolean);
        if (!partes.length || termino.length < 3 || termino.length > 60) continue;
        if (/^\d+$/.test(normalizar(termino))) continue;
        // Fuera los que empiezan o acaban en palabra vacía, los que son solo palabras vacías y las repeticiones («crema … crema»)
        if (VACIAS.has(partes[0]) || VACIAS.has(partes[partes.length - 1])) continue;
        if (new Set(partes).size < partes.length) continue;
        if (partes.every((x) => semilla.has(x))) continue;
        const c = cuenta.get(termino) ?? { paginas: 0, veces: 0 };
        c.paginas += 1;
        c.veces += aNumero(n) ?? 1;
        cuenta.set(termino, c);
      }
    }
  }
  // Peso medio WDF*IDF de DinoRANK (analysis.wdfdf.media.{palabras,palabras2,palabras3}), si viene
  const pesos = new Map<string, number>();
  let analisis: Obj | null = null;
  const buscarAnalisis = (v: unknown, prof: number) => {
    if (analisis || prof > 5 || !esObj(v)) return;
    if (esObj(v.wdfdf)) analisis = v;
    else Object.values(v).forEach((x) => buscarAnalisis(x, prof + 1));
  };
  buscarAnalisis(json, 0);
  const media = analisis && esObj((analisis as Obj).wdfdf) ? ((analisis as Obj).wdfdf as Obj).media : null;
  if (esObj(media))
    for (const bloque of Object.values(media))
      if (esObj(bloque))
        for (const [t, n] of Object.entries(bloque)) {
          const v = aNumero(n);
          if (v !== null) pesos.set(t.trim().toLowerCase(), v);
        }
  // Nuestra página (urlCompara): qué términos usa ya
  const nuestra = (absolutos as Obj).urlCompara;
  const tuyos = new Map<string, number>();
  if (esObj(nuestra))
    for (const bloque of ["palabras", "palabras2", "palabras3"]) {
      const dic = nuestra[bloque];
      if (esObj(dic)) for (const [t, n] of Object.entries(dic)) tuyos.set(normalizar(t), aNumero(n) ?? 1);
    }
  const vecesTuyas = (t: string) => {
    const k = normalizar(t);
    if (tuyos.has(k)) return tuyos.get(k)!;
    // Frases que no vienen como tal: valen si están todas sus palabras
    const partes = k.split(" ");
    return partes.length > 1 && partes.every((x) => tuyos.has(x)) ? Math.min(...partes.map((x) => tuyos.get(x)!)) : 0;
  };
  const minimo = paginas.length >= 3 ? 2 : 1;
  let terminos = [...cuenta.entries()]
    .filter(([, c]) => c.paginas >= minimo)
    .sort((a, b) => b[1].paginas - a[1].paginas || (pesos.get(b[0]) ?? 0) - (pesos.get(a[0]) ?? 0) || b[1].veces - a[1].veces);
  // Si una frase larga ya incluye otra igual de frecuente, sobra la corta (p. ej. «barras» dentro de «barras y brillos»)
  terminos = terminos.filter(
    ([t, c]) => !terminos.some(([o, oc]) => o !== t && o.includes(t) && oc.paginas >= c.paginas && oc.veces >= c.veces * 0.8)
  );
  return terminos.slice(0, 150).map(([termino, c]): Termino => {
    const valores: Record<string, number> = { páginas: c.paginas };
    if (pesos.size) valores.peso = Math.round((pesos.get(termino) ?? 0) * 1000) / 1000;
    valores.veces = c.veces;
    // Veces que la usa de media cada página de la competencia que la usa
    valores.media = Math.round((c.veces / c.paginas) * 10) / 10;
    if (esObj(nuestra)) valores.tuya = vecesTuyas(termino);
    return { termino, valores };
  });
}

/** Resumen de la estructura de la respuesta (claves y tamaños), para ajustar la lectura sin la respuesta entera. */
function estructura(v: unknown, prof = 0, max = 6): string {
  const sangria = "  ".repeat(prof);
  if (Array.isArray(v)) return `[${v.length}]` + (v.length && prof < max ? "\n" + sangria + "  0: " + estructura(v[0], prof + 1, max) : "");
  if (!esObj(v)) return typeof v === "string" ? `"${v.slice(0, 40)}"` : String(v);
  const ents = Object.entries(v);
  if (prof >= max) return `{${ents.length} claves}`;
  // Diccionarios largos (URLs, términos): solo la primera
  const muestra = ents.length > 8 ? ents.slice(0, 3) : ents;
  return (
    `{${ents.length}}` +
    muestra.map(([k, x]) => `\n${sangria}  ${k.slice(0, 60)}: ${estructura(x, prof + 1, max)}`).join("") +
    (ents.length > muestra.length ? `\n${sangria}  … ${ents.length - muestra.length} más` : "")
  );
}

/** Palabras, encabezados y veces que sale la keyword en cada página que analiza el TF-IDF de DinoRANK. */
function paginasTfidf(json: unknown, urlNuestra?: string): PaginaAnalizada[] {
  let absolutos: Obj | null = null;
  const buscar = (v: unknown, prof: number) => {
    if (absolutos || prof > 5 || !esObj(v)) return;
    if (esObj(v.absolutos)) absolutos = v.absolutos;
    else Object.values(v).forEach((x) => buscar(x, prof + 1));
  };
  buscar(json, 0);
  if (!absolutos) return [];
  return Object.entries(absolutos as Obj)
    .filter(([, v]) => esObj(v))
    .map(([k, v]) => {
      const o = v as Obj;
      const enc = esObj(o.encabezados) ? o.encabezados : null;
      const h = enc && Array.isArray(enc.h) ? enc.h.length : undefined;
      return {
        url: k === "urlCompara" ? urlNuestra || "Tu página" : k,
        titulo: enc && typeof enc.title === "string" ? enc.title.slice(0, 120) : undefined,
        palabras: aNumero(o.nPalabras) ?? undefined,
        encabezados: h,
        vecesKeyword: aNumero(o.vecesKeyword) ?? undefined,
        nuestra: k === "urlCompara" || undefined,
      };
    });
}

export function leerTfidf(palabra: string, json: unknown, urlNuestra?: string): ResultadoTfidf {
  const crudo = (estructura(json) + "\n\n" + JSON.stringify(json, null, 1)).slice(0, 20_000);
  const propios = tfidfDinorank(palabra, json);
  if (propios)
    return {
      palabra,
      columnas: Object.keys(propios[0]?.valores ?? { páginas: 0, veces: 0 }),
      terminos: propios,
      conNuestra: propios.some((t) => "tuya" in t.valores),
      paginas: paginasTfidf(json, urlNuestra),
      crudo,
    };
  // La lista más larga de objetos con un término y algún número
  let mejor: Obj[] = [];
  let sueltos: string[] = [];
  const mirar = (v: unknown, prof: number) => {
    if (prof > 6) return;
    if (Array.isArray(v)) {
      const objs = v.filter(esObj).filter((o) => campo(o, K_TERMINO) && Object.values(o).some((x) => aNumero(x) !== null));
      if (objs.length > mejor.length) mejor = objs;
      if (v.length > sueltos.length && v.every((x) => typeof x === "string" && x.length <= 60)) sueltos = v as string[];
      v.slice(0, 50).forEach((x) => mirar(x, prof + 1));
    } else if (esObj(v)) {
      // Diccionario {«término»: peso}
      const ents = Object.entries(v);
      if (ents.length >= 5 && ents.every(([, x]) => aNumero(x) !== null)) {
        const objs = ents.map(([k, x]) => ({ term: k, peso: x }) as Obj);
        if (objs.length > mejor.length) mejor = objs;
      }
      ents.forEach(([, x]) => mirar(x, prof + 1));
    }
  };
  mirar(json, 0);
  if (!mejor.length && sueltos.length) return { palabra, columnas: [], terminos: sueltos.map((t) => ({ termino: t, valores: {} })), crudo };
  if (!mejor.length) return { palabra, columnas: [], terminos: [], sinReconocer: crudo.slice(0, 3000), crudo };
  const columnas: string[] = [];
  for (const o of mejor.slice(0, 10))
    for (const [k, x] of Object.entries(o)) if (!K_TERMINO.test(k) && aNumero(x) !== null && !columnas.includes(k)) columnas.push(k);
  const terminos = mejor
    .map((o) => {
      const valores: Record<string, number> = {};
      for (const c of columnas.slice(0, 4)) {
        const n = aNumero(o[c]);
        if (n !== null) valores[c] = n;
      }
      return { termino: String(campo(o, K_TERMINO)![1]).trim(), valores };
    })
    .filter((t) => t.termino);
  return { palabra, columnas: columnas.slice(0, 4), terminos: terminos.slice(0, 150), crudo };
}

// ── Search Console (a través de DinoRANK) ──
const K_CLICS = /^(clicks?|clics?)$/i;
const K_IMPR = /^(impressions?|impresiones?)$/i;
const K_POS_SC = /^(position|posicion|posición|pos|avg_?position|posicion_?media)$/i;
const K_CTR = /^ctr$/i;

/** Busca la lista (o diccionario) más larga de objetos con búsqueda e impresiones o clics. */
function listaConMetricas(json: unknown): Obj[] {
  let mejor: Obj[] = [];
  const mirar = (v: unknown, prof: number) => {
    if (prof > 7) return;
    const candidatos = Array.isArray(v) ? v : esObj(v) ? Object.entries(v).map(([k, x]) => (esObj(x) && !campo(x, K_PALABRA) ? { keyword: k, ...x } : x)) : [];
    // Las filas por día («2026-07-07») no son búsquedas
    const objs = candidatos
      .filter(esObj)
      .filter((o) => campo(o, K_PALABRA) && !/^\d{4}-\d{2}-\d{2}$/.test(String(campo(o, K_PALABRA)![1])) && (campo(o, K_IMPR) || campo(o, K_CLICS)));
    if (objs.length > mejor.length) mejor = objs;
    (Array.isArray(v) ? v.slice(0, 20) : esObj(v) ? Object.values(v) : []).forEach((x) => mirar(x, prof + 1));
  };
  mirar(json, 0);
  return mejor;
}

export function leerSearchConsole(url: string, desde: string, hasta: string, json: unknown): ResultadoSC {
  // Estructura de cada bloque de «data» por separado (el de días ocupa mucho y tapa el resto)
  const data = esObj(json) && esObj(json.data) ? json.data : json;
  const bloques = esObj(data) ? Object.entries(data).map(([k, v]) => `${k}: ${estructura(v, 1, 4)}`).join("\n") : estructura(json);
  const sinDias = esObj(data) ? Object.fromEntries(Object.entries(data).filter(([k]) => k !== "global")) : data;
  const crudo = (bloques + "\n\n" + JSON.stringify(sinDias, null, 1)).slice(0, 12_000);
  const filas: FilaSC[] = listaConMetricas(json)
    .map((o) => {
      const ctr = num(o, K_CTR);
      return {
        palabra: String(campo(o, K_PALABRA)![1]).trim().toLowerCase(),
        clics: num(o, K_CLICS),
        impresiones: num(o, K_IMPR),
        posicion: num(o, K_POS_SC),
        ctr,
        url: typeof campo(o, K_URL)?.[1] === "string" ? String(campo(o, K_URL)![1]) : undefined,
      };
    })
    .filter((f) => f.palabra);
  // Sin repetir (la misma búsqueda puede venir por día o por URL): se suman clics e impresiones
  const juntas = new Map<string, FilaSC>();
  for (const f of filas) {
    const k = normalizar(f.palabra);
    const ya = juntas.get(k);
    if (!ya) juntas.set(k, { ...f });
    else {
      const imp = (ya.impresiones ?? 0) + (f.impresiones ?? 0);
      if (ya.posicion !== undefined && f.posicion !== undefined && imp > 0)
        ya.posicion = (ya.posicion * (ya.impresiones ?? 0) + f.posicion * (f.impresiones ?? 0)) / imp;
      ya.impresiones = imp;
      ya.clics = (ya.clics ?? 0) + (f.clics ?? 0);
    }
  }
  const lista = [...juntas.values()].sort((a, b) => (b.impresiones ?? 0) - (a.impresiones ?? 0) || (b.clics ?? 0) - (a.clics ?? 0));
  return { url, desde, hasta, filas: lista.slice(0, 300), sinReconocer: lista.length ? undefined : crudo.slice(0, 3000), crudo };
}

// ── Canibalizaciones (DinoRANK, a partir de Search Console) ──
/** Grupos «búsqueda → varias URLs nuestras». */
export function leerCanibalizaciones(json: unknown): { grupos: Canibalizacion[]; crudo: string } {
  const crudo = (estructura(json) + "\n\n" + JSON.stringify(json, null, 1)).slice(0, 8_000);
  // Formato real de DinoRANK: data.arrayCanibaliza { "búsqueda-#-MOBILE": { urls: { url: posición } } }
  const data = esObj(json) && esObj(json.data) ? json.data : null;
  if (data && esObj(data.arrayCanibaliza)) {
    const sinParametros = (u: string) => u.split(/[?#]/)[0];
    const porPalabra = new Map<string, Map<string, { url: string; posicion?: number; dispositivos: string[] }>>();
    for (const [clave, v] of Object.entries(data.arrayCanibaliza)) {
      const [palabra, dispositivo = ""] = clave.split("-#-");
      const urls = esObj(v) && esObj(v.urls) ? v.urls : esObj(v) ? v : {};
      const mapa = porPalabra.get(palabra.trim().toLowerCase()) ?? new Map();
      for (const [u, pos] of Object.entries(urls)) {
        if (!/^https?:\/\//.test(u)) continue;
        const limpia = sinParametros(u);
        const p = aNumero(pos) ?? undefined;
        const ya = mapa.get(limpia) ?? { url: limpia, posicion: p, dispositivos: [] };
        if (p !== undefined && (ya.posicion === undefined || p < ya.posicion)) ya.posicion = p;
        const d = dispositivo.toLowerCase();
        const nombre = d === "mobile" ? "móvil" : d === "desktop" ? "ordenador" : d === "tablet" ? "tablet" : d;
        if (nombre && !ya.dispositivos.includes(nombre)) ya.dispositivos.push(nombre);
        mapa.set(limpia, ya);
      }
      porPalabra.set(palabra.trim().toLowerCase(), mapa);
    }
    const grupos: Canibalizacion[] = [];
    // arrayKeywords: { "búsqueda-#-MOBILE": impresiones }
    const impr = new Map<string, number>();
    if (esObj(data.arrayKeywords))
      for (const [clave, n] of Object.entries(data.arrayKeywords)) {
        const k = clave.split("-#-")[0].trim().toLowerCase();
        impr.set(k, (impr.get(k) ?? 0) + (aNumero(n) ?? 0));
      }
    for (const [palabra, mapa] of porPalabra)
      // Solo si son páginas distintas (la misma con parámetros de campaña no cuenta)
      if (mapa.size >= 2)
        grupos.push({
          palabra,
          impresiones: impr.get(palabra),
          urls: [...mapa.values()]
            .sort((a, b) => (a.posicion ?? 999) - (b.posicion ?? 999))
            .slice(0, 10)
            .map((x) => ({ url: x.url, posicion: x.posicion, dispositivos: x.dispositivos })),
        });
    return { grupos, crudo };
  }
  const grupos: Canibalizacion[] = [];
  const urlsDe = (v: unknown): Canibalizacion["urls"] => {
    const lista = Array.isArray(v) ? v : esObj(v) ? Object.entries(v).map(([k, x]) => (/^https?:/.test(k) ? (esObj(x) ? { url: k, ...x } : { url: k }) : x)) : [];
    return lista
      .map((x) => {
        if (typeof x === "string" && /^https?:\/\//.test(x)) return { url: x };
        if (!esObj(x)) return null;
        const u = Object.values(x).find((y) => typeof y === "string" && /^https?:\/\//.test(y)) as string | undefined;
        return u ? { url: u, clics: num(x, K_CLICS), impresiones: num(x, K_IMPR), posicion: num(x, K_POS_SC) } : null;
      })
      .filter((x): x is Canibalizacion["urls"][number] => !!x);
  };
  const mirar = (v: unknown, clave: string, prof: number) => {
    if (prof > 7) return;
    if (esObj(v)) {
      const palabra = texto(v, K_PALABRA) ?? (clave && !/^\d+$/.test(clave) && !/^https?:/.test(clave) ? clave : undefined);
      // Un grupo: una búsqueda y una lista de dos o más URLs
      const listaUrls = Object.values(v)
        .map(urlsDe)
        .sort((a, b) => b.length - a.length)[0];
      if (palabra && listaUrls && listaUrls.length >= 2 && palabra.length <= 120) {
        grupos.push({ palabra: palabra.trim().toLowerCase(), urls: listaUrls.slice(0, 10) });
        return;
      }
      for (const [k, x] of Object.entries(v)) mirar(x, k, prof + 1);
    } else if (Array.isArray(v)) v.slice(0, 3000).forEach((x) => mirar(x, "", prof + 1));
  };
  mirar(json, "", 0);
  return { grupos: grupos.slice(0, 3000), crudo };
}
