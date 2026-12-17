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
export type ResultadoTfidf = { palabra: string; columnas: string[]; terminos: Termino[]; sinReconocer?: string; crudo: string };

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
  };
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
  const minimo = paginas.length >= 3 ? 2 : 1;
  let terminos = [...cuenta.entries()]
    .filter(([, c]) => c.paginas >= minimo)
    .sort((a, b) => b[1].paginas - a[1].paginas || (pesos.get(b[0]) ?? 0) - (pesos.get(a[0]) ?? 0) || b[1].veces - a[1].veces);
  // Si una frase larga ya incluye otra igual de frecuente, sobra la corta (p. ej. «barras» dentro de «barras y brillos»)
  terminos = terminos.filter(
    ([t, c]) => !terminos.some(([o, oc]) => o !== t && o.includes(t) && oc.paginas >= c.paginas && oc.veces >= c.veces * 0.8)
  );
  return terminos.slice(0, 150).map(([termino, c]): Termino => ({
    termino,
    valores: pesos.size ? { páginas: c.paginas, peso: Math.round((pesos.get(termino) ?? 0) * 1000) / 1000, veces: c.veces } : { páginas: c.paginas, veces: c.veces },
  }));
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

export function leerTfidf(palabra: string, json: unknown): ResultadoTfidf {
  const crudo = (estructura(json) + "\n\n" + JSON.stringify(json, null, 1)).slice(0, 20_000);
  const propios = tfidfDinorank(palabra, json);
  if (propios) return { palabra, columnas: Object.keys(propios[0]?.valores ?? { páginas: 0, veces: 0 }), terminos: propios, crudo };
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
