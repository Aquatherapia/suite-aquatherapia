"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { formatear, Segmentos } from "../_google/ui";
import "./kr.css";

// ── Tipos (los mismos que devuelve /api/keyword-research) ──
type Mes = { mes: string; valor: number };
type Idea = {
  palabra: string;
  volumen?: number;
  dificultad?: number;
  cpc?: number;
  competencia?: number | string;
  intencion?: string;
  tendencia?: Mes[];
  relevancia?: number;
  dificultadEstimada?: number;
  dificultadDetalle?: string;
};
type Lista = { clave: string; titulo: string; ideas: Idea[] };
type Serp = { posicion?: number; url: string; titulo?: string; dominio: string };
type ResultadoKR = {
  palabra: string;
  pais: string;
  fuente?: string;
  semilla: Idea;
  otros: { nombre: string; valor: string }[];
  listas: Lista[];
  serp: Serp[];
  sinReconocer?: string;
  crudo: string;
};
type Termino = { termino: string; valores: Record<string, number> };
type PaginaAnalizada = { url: string; titulo?: string; palabras?: number; encabezados?: number; vecesKeyword?: number; nuestra?: boolean };
type ResultadoTfidf = { palabra: string; columnas: string[]; terminos: Termino[]; conNuestra?: boolean; paginas?: PaginaAnalizada[]; sinReconocer?: string; crudo: string };
type PosLista = { pos: number | null; fuente: "seguimiento" | "search console"; dominio?: string };
type Hoja = { id: string; url: string };
type FilaSC = { palabra: string; clics?: number; impresiones?: number; posicion?: number; ctr?: number; url?: string };
type ResultadoSC = { url: string; desde: string; hasta: string; filas: FilaSC[]; sinReconocer?: string; crudo: string };
type Canibalizacion = { palabra: string; dominio: string; impresiones?: number; urls: { url: string; clics?: number; impresiones?: number; posicion?: number; dispositivos?: string[] }[] };
type Posicion = { pos: number | null; dominio: string; negocio: string; url?: string };
type EnHistorial = { palabra: string; pais: string; fecha: string; volumen?: number; ideas: number };
type NegocioLista = "tienda" | "aquatherapia" | "";
type EnLista = {
  palabra: string;
  volumen?: number;
  dificultad?: number;
  cpc?: number;
  negocio?: NegocioLista;
  nota?: string;
  desde?: string;
  fecha: string;
  trabajada?: string;
  posInicial?: number | null;
};
type Busqueda = { resultado: ResultadoKR; fecha: string; desdeCopia: boolean; posiciones: Record<string, Posicion[]>; canibal?: Canibalizacion[] };

const PAIS_NOMBRE: Record<string, string> = { es: "España", mx: "México", pt: "Portugal", fr: "Francia", it: "Italia", de: "Alemania", gb: "Reino Unido", us: "EE. UU." };
const NEGOCIO_CORTO: Record<string, string> = { tienda: "Tienda", aquatherapia: "Aquatherapia" };

const normalizar = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();

const diaMes = (f: string) => f.split("-").reverse().slice(0, 2).join("/");
const fechaHora = (iso: string) => new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Dificultad({ v, aprox, detalle }: { v?: number; aprox?: boolean; detalle?: string }) {
  if (v === undefined) return <span className="gg-gris">—</span>;
  const clase = v < 30 ? "kr-dif-facil" : v < 60 ? "kr-dif-media" : "kr-dif-dificil";
  const nivel = v < 30 ? "Fácil" : v < 60 ? "Media" : "Difícil";
  return (
    <span className={`kr-dif ${clase}`} title={aprox ? `${nivel} (estimada por la Suite). ${detalle ?? ""}` : nivel}>
      {aprox ? "≈" : ""}
      {formatear(v, "dec")}
    </span>
  );
}

/** De dónde sale cada dato */
function Fuente({ children }: { children: ReactNode }) {
  const [abierta, setAbierta] = useState(false);
  return (
    <span className="kr-fuente">
      <button type="button" className="kr-fuente-i" onClick={() => setAbierta(!abierta)} aria-expanded={abierta} aria-label="De dónde sale este dato" title="De dónde sale">
        ⓘ
      </button>
      {abierta && <span className="kr-fuente-txt">Fuente: {children}</span>}
    </span>
  );
}

/** Dificultad de DinoRANK si la da y, si no, la estimada por la Suite según quién sale en el top 10. */
const dificultadDe = (i: Idea) => i.dificultad ?? i.dificultadEstimada;
/** Lo difícil que es: la dificultad (de DinoRANK o estimada) y, si no hay, su competencia (0-100). */
const dureza = (i: Idea) => dificultadDe(i) ?? (typeof i.competencia === "number" ? i.competencia : undefined);
function DificultadIdea({ i }: { i: Idea }) {
  return i.dificultad !== undefined ? <Dificultad v={i.dificultad} /> : <Dificultad v={i.dificultadEstimada} aprox detalle={i.dificultadDetalle} />;
}

const eur = (v?: number) => (v === undefined ? "—" : v.toLocaleString("es-ES", { style: "currency", currency: "EUR", minimumFractionDigits: 2 }));
/** Números con dos decimales si son pequeños (0,38) y sin decimales si son grandes. */
const dec = (v: number) => v.toLocaleString("es-ES", { maximumFractionDigits: Math.abs(v) < 10 ? 2 : 0 });
const comp = (v?: number | string) => (v === undefined ? "—" : typeof v === "number" ? dec(v) : v);

/** Dónde salimos nosotros (de las palabras que seguimos en DinoRANK). */
function Nosotros({ p }: { p?: Posicion[] }) {
  if (!p?.length) return <span className="gg-gris">—</span>;
  return (
    <span className="kr-nos">
      {p.map((x, i) => (
        <div key={i} title={x.url ?? x.dominio}>
          {x.pos === null ? <span className="gg-gris">+100</span> : <b>{formatear(x.pos, "pos")}º</b>} <span className="gg-gris">{NEGOCIO_CORTO[x.negocio] ?? x.dominio}</span>
        </div>
      ))}
    </span>
  );
}

function Tendencia({ meses }: { meses: Mes[] }) {
  const max = Math.max(1, ...meses.map((m) => m.valor));
  const etiqueta = (m: string) =>
    /^\d{4}-\d{2}/.test(m) ? new Date(m.slice(0, 7) + "-15T12:00:00Z").toLocaleDateString("es-ES", { month: "short" }).replace(".", "") : m;
  return (
    <div className="kr-barras" role="img" aria-label="Búsquedas por mes">
      {meses.slice(-24).map((m) => (
        <div key={m.mes} className="kr-barra" title={`${m.mes}: ${formatear(m.valor, "num")} búsquedas`}>
          <span style={{ height: `${(m.valor / max) * 100}%` }} />
          <small>{etiqueta(m.mes)}</small>
        </div>
      ))}
    </div>
  );
}

function descargarCsv(nombre: string, filas: (string | number | undefined)[][]) {
  const csv = filas
    .map((f) =>
      f
        .map((c) => {
          const t = c === undefined ? "" : typeof c === "number" ? String(c).replace(".", ",") : c;
          return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
        })
        .join(";")
    )
    .join("\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" }));
  a.download = nombre;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

type Orden = { campo: "parecido" | "palabra" | "volumen" | "dificultad" | "cpc"; desc: boolean };

function TablaIdeas({
  r,
  posiciones,
  enLista,
  onLista,
  onInvestigar,
}: {
  r: ResultadoKR;
  posiciones: Record<string, Posicion[]>;
  enLista: Set<string>;
  onLista: (i: Idea) => void;
  onInvestigar: (p: string) => void;
}) {
  const [pestana, setPestana] = useState("todas");
  const [filtro, setFiltro] = useState("");
  const [volMin, setVolMin] = useState("");
  const [difMax, setDifMax] = useState("");
  const [sinNosotros, setSinNosotros] = useState(false);
  const [orden, setOrden] = useState<Orden>({ campo: "parecido", desc: true });
  const [cuantas, setCuantas] = useState(50);
  const [verRuido, setVerRuido] = useState(false);

  useEffect(() => {
    setPestana("todas");
    setCuantas(50);
    setVerRuido(false);
  }, [r.palabra, r.pais]);

  const sinLimpiar = useMemo(() => {
    if (pestana !== "todas") return r.listas.find((l) => l.clave === pestana)?.ideas ?? [];
    const vistas = new Map<string, Idea>();
    for (const l of r.listas)
      for (const i of l.ideas) {
        const k = normalizar(i.palabra);
        const ya = vistas.get(k);
        // Si la misma palabra sale en dos listas, se queda la que trae más datos
        if (!ya || Object.values(i).filter((x) => x !== undefined).length > Object.values(ya).filter((x) => x !== undefined).length) vistas.set(k, i);
      }
    return [...vistas.values()];
  }, [r, pestana]);
  // DinoRANK mete mucho ruido en «concordancia amplia»: de entrada, solo las que se parecen a la palabra buscada
  const parecidas = useMemo(() => sinLimpiar.filter((i) => pareceDeLaPalabra(i.palabra, r.palabra)), [sinLimpiar, r.palabra]);
  const todas = verRuido || !parecidas.length ? sinLimpiar : parecidas;
  const ruido = sinLimpiar.length - parecidas.length;

  const filas = useMemo(() => {
    const f = normalizar(filtro);
    const vmin = Number(volMin) || 0;
    const dmax = difMax === "" ? Infinity : Number(difMax);
    const lista = todas.filter(
      (i) =>
        (!f || f.split(" ").every((t) => normalizar(i.palabra).includes(t))) &&
        (i.volumen ?? 0) >= vmin &&
        (dmax === Infinity || (dureza(i) !== undefined && dureza(i)! <= dmax)) &&
        (!sinNosotros || !(posiciones[normalizar(i.palabra)] ?? []).some((p) => p.pos !== null && p.pos <= 10))
    );
    if (orden.campo === "parecido") {
      const p = (i: Idea) => Number(pareceDeLaPalabra(i.palabra, r.palabra));
      return lista.sort((a, b) => p(b) - p(a) || (b.volumen ?? -1) - (a.volumen ?? -1));
    }
    const campo = orden.campo;
    const val = (i: Idea) => (campo === "palabra" ? i.palabra : campo === "dificultad" ? dificultadDe(i) : i[campo]);
    return lista.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      if (x === undefined && y === undefined) return 0;
      if (x === undefined) return 1;
      if (y === undefined) return -1;
      const c = typeof x === "string" ? x.localeCompare(String(y)) : (x as number) - (y as number);
      return orden.desc ? -c : c;
    });
  }, [todas, filtro, volMin, difMax, sinNosotros, orden, posiciones]);

  const hay = (k: keyof Idea) => sinLimpiar.some((i) => i[k] !== undefined);
  const col = { volumen: hay("volumen"), dificultad: hay("dificultad") || hay("dificultadEstimada"), cpc: hay("cpc"), competencia: hay("competencia"), intencion: hay("intencion") };
  const conNosotros = Object.keys(posiciones).length > 0;
  const cab = (campo: Orden["campo"], texto: string, n = true) => (
    <th className={`kr-orden${n ? " n" : ""}`} onClick={() => setOrden((o) => ({ campo, desc: o.campo === campo ? !o.desc : campo !== "palabra" && campo !== "dificultad" }))}>
      {texto} {orden.campo === campo ? (orden.desc ? "↓" : "↑") : ""}
    </th>
  );

  function exportar() {
    const cabecera = ["Palabra clave", "Búsquedas/mes", "Dificultad", "CPC (€)", "Competencia", "Intención", "Nuestra posición"];
    descargarCsv(`keyword-research-${normalizar(r.palabra).replace(/ /g, "-")}.csv`, [
      cabecera,
      ...filas.map((i) => [
        i.palabra,
        i.volumen,
        dificultadDe(i),
        i.cpc,
        i.competencia,
        i.intencion,
        (posiciones[normalizar(i.palabra)] ?? []).map((p) => `${p.pos ?? "+100"} (${NEGOCIO_CORTO[p.negocio] ?? p.dominio})`).join(", "),
      ]),
    ]);
  }

  if (!r.listas.length) return null;
  return (
    <div className="gg-panel">
      <h2>
        Ideas de palabras clave{" "}
        <Fuente>DinoRANK · Keyword research (búsquedas, CPC, competencia, intención); dificultad con ≈: cálculo de la Suite; «Nosotros»: DinoRANK · seguimiento de posiciones</Fuente>
      </h2>
      {r.listas.length > 1 && (
        <Segmentos
          opciones={[{ valor: "todas", nombre: `Todas (${new Set(r.listas.flatMap((l) => l.ideas.map((i) => normalizar(i.palabra)))).size})` }, ...r.listas.map((l) => ({ valor: l.clave, nombre: `${l.titulo} (${l.ideas.length})` }))]}
          valor={pestana}
          onChange={(v) => (setPestana(v), setCuantas(50))}
        />
      )}
      <div className="kr-filtros">
        <input type="text" placeholder="Que contenga… (p. ej. precio, online, salamanca)" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
        {col.volumen && <input type="number" min={0} placeholder="Búsq. mín." value={volMin} onChange={(e) => setVolMin(e.target.value)} />}
        {(col.dificultad || col.competencia) && (
          <input type="number" min={0} max={100} placeholder={col.dificultad ? "Dific. máx." : "Compet. máx."} value={difMax} onChange={(e) => setDifMax(e.target.value)} />
        )}
        {conNosotros && (
          <label>
            <input type="checkbox" checked={sinNosotros} onChange={(e) => setSinNosotros(e.target.checked)} /> Solo donde no estamos en el top 10
          </label>
        )}
        <button className="gg-sec kr-peq" onClick={exportar} disabled={!filas.length}>
          Descargar CSV
        </button>
      </div>
      {ruido > 0 && parecidas.length > 0 && (
        <p className="kr-limpieza">
          {verRuido ? (
            <>
              Ves las {sinLimpiar.length} ideas, también las {ruido} que no se parecen a «{r.palabra}».{" "}
              <button className="kr-enlace" onClick={() => setVerRuido(false)}>
                Ver solo las {parecidas.length} que se parecen
              </button>
            </>
          ) : (
            <>
              Salen las {parecidas.length} que se parecen a «{r.palabra}». He escondido {ruido} que DinoRANK da pero no tienen que ver.{" "}
              <button className="kr-enlace" onClick={() => setVerRuido(true)}>
                Ver todas ({sinLimpiar.length})
              </button>
            </>
          )}
        </p>
      )}
      <div className="gg-tabla-wrap">
        <table className="gg-tabla">
          <thead>
            <tr>
              <th style={{ width: 28 }} title="Añadir a Mi lista" />
              {cab("palabra", "Palabra clave", false)}
              {col.volumen && cab("volumen", "Búsq./mes")}
              {col.dificultad && cab("dificultad", "Dificultad")}
              {col.cpc && <th className="kr-orden n kr-sec" onClick={() => setOrden((o) => ({ campo: "cpc", desc: o.campo === "cpc" ? !o.desc : true }))}>CPC {orden.campo === "cpc" ? (orden.desc ? "↓" : "↑") : ""}</th>}
              {col.competencia && <th className={`n${col.dificultad ? " kr-sec" : ""}`} title="Competencia de 0 a 100 (la de Google Ads, según DinoRANK)">Competencia</th>}
              {col.intencion && <th className="kr-sec">Intención</th>}
              {conNosotros && <th className="n">Nosotros</th>}
            </tr>
          </thead>
          <tbody>
            {filas.slice(0, cuantas).map((i) => {
              const k = normalizar(i.palabra);
              const esta = enLista.has(k);
              return (
                <tr key={k}>
                  <td>
                    <button className={`kr-icono${esta ? " on" : ""}`} onClick={() => onLista(i)} title={esta ? "Quitar de Mi lista" : "Añadir a Mi lista"} aria-label={esta ? "Quitar de Mi lista" : "Añadir a Mi lista"}>
                      {esta ? "★" : "☆"}
                    </button>
                  </td>
                  <td>
                    <button className="kr-enlace" onClick={() => onInvestigar(i.palabra)} title="Investigar esta palabra">
                      {i.palabra}
                    </button>
                  </td>
                  {col.volumen && <td className="n">{formatear(i.volumen ?? null, "num")}</td>}
                  {col.dificultad && (
                    <td className="n">
                      <DificultadIdea i={i} />
                    </td>
                  )}
                  {col.cpc && <td className="n kr-sec">{eur(i.cpc)}</td>}
                  {col.competencia && <td className={`n${col.dificultad ? " kr-sec" : ""}`}>{typeof i.competencia === "number" ? <Dificultad v={i.competencia} /> : comp(i.competencia)}</td>}
                  {col.intencion && <td className="kr-sec" title={i.intencion}>{i.intencion?.split(" (")[0] ?? "—"}</td>}
                  {conNosotros && (
                    <td className="n">
                      <Nosotros p={posiciones[k]} />
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {!filas.length && <p className="gg-gris" style={{ fontSize: 13 }}>Ninguna palabra cumple los filtros.</p>}
      {filas.length > cuantas && (
        <div className="gg-mas">
          <button className="gg-sec kr-peq" onClick={() => setCuantas(cuantas + 100)}>
            Ver más ({filas.length - cuantas})
          </button>
        </div>
      )}
      <p className="gg-panel-nota">
        Pulsa una palabra para investigarla y la estrella para guardarla en Mi lista. {col.dificultad && "La dificultad con ≈ la estima la Suite según quién sale en el top 10 de Google (webs grandes, de la marca o pequeñas). "}{conNosotros && "«Nosotros» es nuestra posición en las palabras que seguimos en DinoRANK."}
      </p>
    </div>
  );
}

type Relacionada = {
  palabra: string;
  volumen?: number;
  dificultad?: number;
  competencia?: number | string;
  cpc?: number;
  /** La dificultad es la estimada por la Suite */
  estimada?: boolean;
  /** De las búsquedas reales de la URL (Search Console vía DinoRANK) */
  impresiones?: number;
  clics?: number;
  posicion?: number;
};
type Ficha = { keyword: string; url?: string; pais: string; semanticas: string[]; relacionadas: Relacionada[]; fecha: string };

/** Marcada de entrada en la ficha si comparte con la palabra buscada todas sus palabras menos una como mucho. */
function pareceDeLaPalabra(idea: string, palabra: string) {
  const suyas = new Set(normalizar(idea).split(" "));
  const buscadas = normalizar(palabra).split(" ").filter((x) => x.length > 2);
  const comunes = buscadas.filter((x) => suyas.has(x)).length;
  return buscadas.length <= 1 ? comunes === buscadas.length : comunes >= buscadas.length - 1;
}

/** Cuántas ideas se enseñan de entrada: las que se parecen a la palabra (o todas si no se parece ninguna). */
function cuentaIdeas(r: ResultadoKR) {
  const unicas = [...new Set(r.listas.flatMap((l) => l.ideas.map((i) => i.palabra)))];
  return unicas.filter((p) => pareceDeLaPalabra(p, r.palabra)).length || unicas.length;
}

const mediana = (v: number[]) => {
  if (!v.length) return undefined;
  const o = [...v].sort((a, b) => a - b);
  const m = Math.floor(o.length / 2);
  return o.length % 2 ? o[m] : (o[m - 1] + o[m]) / 2;
};

/** 2. Tamaño de nuestra página frente a las que salen en Google (del TF-IDF de DinoRANK). */
function TamanoPagina({ paginas }: { paginas: PaginaAnalizada[] }) {
  const [ver, setVer] = useState(false);
  const nuestra = paginas.find((p) => p.nuestra);
  // Fuera las páginas casi vacías (p. ej. Instagram), que bajan la media sin ser competencia de texto
  const ellos = paginas.filter((p) => !p.nuestra && (p.palabras ?? 0) >= 100);
  if (!ellos.length) return null;
  const mPal = mediana(ellos.map((p) => p.palabras!).filter((x) => x !== undefined));
  const mEnc = mediana(ellos.map((p) => p.encabezados).filter((x): x is number => x !== undefined));
  const corta = nuestra?.palabras !== undefined && mPal !== undefined && nuestra.palabras < mPal * 0.6;
  return (
    <div className={`kr-tamano${corta ? " kr-tamano-corta" : ""}`}>
      <div className="kr-tamano-tit">
        Tamaño de tu página frente a la competencia <Fuente>DinoRANK · TF-IDF: palabras y encabezados de cada página que analiza del top 10</Fuente>
      </div>
      <p>
        {nuestra?.palabras !== undefined ? (
          <>
            Tu página tiene <b>{formatear(nuestra.palabras, "num")} palabras</b>
            {nuestra.encabezados !== undefined && <> y <b>{nuestra.encabezados} encabezados</b></>}
          </>
        ) : (
          "Pon tu URL y vuelve a sacar las semánticas para comparar tu página"
        )}
        {mPal !== undefined && (
          <>
            ; las de la competencia, <b>{formatear(Math.round(mPal), "num")} palabras</b>
            {mEnc !== undefined && <> y <b>{dec(mEnc)} encabezados</b></>} (lo normal entre {ellos.length} {ellos.length === 1 ? "página" : "páginas"}).
          </>
        )}
        {corta && " Se queda corta: conviene ampliar el texto con las semánticas que faltan."}
      </p>
      <button className="kr-enlace" onClick={() => setVer(!ver)}>
        {ver ? "Ocultar páginas" : "Ver página por página"}
      </button>
      {ver && (
        <div className="gg-tabla-wrap">
          <table className="gg-tabla">
            <thead>
              <tr>
                <th>Página</th>
                <th className="n">Palabras</th>
                <th className="n">Encabezados</th>
                <th className="n kr-sec">Veces la keyword</th>
              </tr>
            </thead>
            <tbody>
              {[...paginas]
                .sort((a, b) => Number(!!b.nuestra) - Number(!!a.nuestra))
                .map((p) => (
                  <tr key={p.url} style={p.nuestra ? { fontWeight: 600 } : undefined}>
                    <td>
                      {p.nuestra ? "Tu página" : p.url.replace(/^https?:\/\/(www\.)?/, "").slice(0, 60)}
                      {p.titulo && <div className="gg-gris" style={{ fontSize: 11, fontWeight: 400 }}>{p.titulo}</div>}
                    </td>
                    <td className="n">{p.palabras !== undefined ? formatear(p.palabras, "num") : "—"}</td>
                    <td className="n">{p.encabezados ?? "—"}</td>
                    <td className="n kr-sec">{p.vecesKeyword ?? "—"}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

/** Ideas de todas las listas, sin repetir (la que trae más datos gana), por búsquedas de mayor a menor. */
function ideasUnicas(r: ResultadoKR): Idea[] {
  const vistas = new Map<string, Idea>();
  const datos = (i: Idea) => Object.values(i).filter((x) => x !== undefined).length;
  for (const l of r.listas)
    for (const i of l.ideas) {
      const k = normalizar(i.palabra);
      const ya = vistas.get(k);
      if (!ya || datos(i) > datos(ya)) vistas.set(k, i);
    }
  // Primero las que se parecen a la palabra buscada; luego por parecido según DinoRANK y por búsquedas
  const p = (i: Idea) => Number(pareceDeLaPalabra(i.palabra, r.palabra));
  return [...vistas.values()].sort(
    (a, b) => p(b) - p(a) || (b.volumen ?? -1) - (a.volumen ?? -1) || (b.relevancia ?? 0) - (a.relevancia ?? 0) || a.palabra.localeCompare(b.palabra)
  );
}

const textoRelacionada = (i: Relacionada) => {
  if (i.impresiones !== undefined) {
    const sc = [
      `${formatear(i.impresiones, "num")} impr.`,
      i.clics !== undefined ? `${formatear(i.clics, "num")} clics` : "",
      i.posicion !== undefined ? `pos. ${dec(i.posicion)}` : "",
    ].filter(Boolean);
    return `${i.palabra} (${sc.join(" · ")})`;
  }
  const partes = [
    i.volumen !== undefined ? `${formatear(i.volumen, "num")} búsq.` : "",
    i.dificultad !== undefined ? `dificultad ${i.estimada ? "≈" : ""}${dec(i.dificultad)}` : "",
    i.competencia !== undefined ? `competencia ${comp(i.competencia)}` : "",
  ].filter(Boolean);
  return partes.length ? `${i.palabra} (${partes.join(" · ")})` : i.palabra;
};

/**
 * Ficha de keyword research con el formato de la hoja de José Carlos: palabras clave semánticas (TF-IDF de DinoRANK),
 * palabras clave relacionadas y competencia, URL y keyword principal. Se copia tal cual para pegar en Google Sheets.
 */
function PanelFicha({
  r,
  posiciones,
  guardada,
  onGuardar,
  hoja,
  onHoja,
}: {
  r: ResultadoKR;
  posiciones: Record<string, Posicion[]>;
  guardada?: Ficha;
  onGuardar: (f: Ficha) => Promise<void>;
  hoja?: Hoja | null;
  onHoja: (h: Hoja) => void;
}) {
  const [verHoja, setVerHoja] = useState(false);
  const [enlaceHoja, setEnlaceHoja] = useState("");
  const [mandando, setMandando] = useState(false);
  const [enHoja, setEnHoja] = useState<{ ok?: string; url?: string; error?: string } | null>(null);
  const todasIdeas = useMemo(() => ideasUnicas(r), [r]);
  const [verRuido, setVerRuido] = useState(false);
  const parecidasFicha = useMemo(() => todasIdeas.filter((i) => pareceDeLaPalabra(i.palabra, r.palabra)), [todasIdeas, r.palabra]);
  const ideas = verRuido || !parecidasFicha.length ? todasIdeas : parecidasFicha;
  const urlNuestra = (posiciones[normalizar(r.palabra)] ?? []).find((p) => p.url)?.url ?? "";
  const [url, setUrl] = useState(guardada?.url ?? urlNuestra);
  const [semanticas, setSemanticas] = useState<Termino[] | null>(guardada ? guardada.semanticas.map((t) => ({ termino: t, valores: {} })) : null);
  const [tfidf, setTfidf] = useState<{ tfidf: ResultadoTfidf; fecha: string; desdeCopia: boolean } | null>(null);
  const [selSem, setSelSem] = useState<Set<string>>(new Set(guardada?.semanticas ?? []));
  const [selRel, setSelRel] = useState<Set<string>>(
    new Set(guardada ? guardada.relacionadas.map((x) => normalizar(x.palabra)) : ideas.filter((i) => pareceDeLaPalabra(i.palabra, r.palabra)).map((i) => normalizar(i.palabra)))
  );
  const [ordenSem, setOrdenSem] = useState<"az" | "peso">("az");
  const [urlTfidf, setUrlTfidf] = useState("");
  // Búsquedas reales de la URL (Search Console vía DinoRANK)
  const scGuardadas: FilaSC[] = (guardada?.relacionadas ?? []).filter((x) => x.impresiones !== undefined).map((x) => ({ palabra: x.palabra, impresiones: x.impresiones, clics: x.clics, posicion: x.posicion }));
  const [verRel, setVerRel] = useState<"ideas" | "sc">(scGuardadas.length ? "sc" : "ideas");
  const [sc, setSc] = useState<{ sc: ResultadoSC; fecha: string; desdeCopia: boolean } | null>(null);
  const [selSc, setSelSc] = useState<Set<string>>(new Set(scGuardadas.map((x) => normalizar(x.palabra))));
  const [cargandoSc, setCargandoSc] = useState(false);
  const [errorSc, setErrorSc] = useState("");
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [aviso, setAviso] = useState("");
  const [guardando, setGuardando] = useState(false);

  async function sacarSemanticas(forzar = false) {
    setCargando(true);
    setError("");
    try {
      const res = await fetch("/api/keyword-research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "tfidf", palabra: r.palabra, pais: r.pais, url: url.trim(), forzar }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "No se pudieron sacar las palabras semánticas");
      setTfidf(d);
      setUrlTfidf(url.trim());
      if (!d.tfidf.sinReconocer) {
        const lista: Termino[] = d.tfidf.terminos.filter((t: Termino) => normalizar(t.termino) !== normalizar(r.palabra));
        setSemanticas(lista);
        // De entrada, las 60 que salen en más páginas
        setSelSem(new Set(lista.slice(0, 60).map((t) => t.termino)));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudieron sacar las palabras semánticas");
    } finally {
      setCargando(false);
    }
  }

  async function sacarSc(forzar = false) {
    setCargandoSc(true);
    setErrorSc("");
    try {
      const res = await fetch("/api/keyword-research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "sc", palabra: r.palabra, pais: r.pais, url: url.trim(), forzar }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "No se pudieron traer las búsquedas de Search Console");
      setSc(d);
    } catch (e) {
      setErrorSc(e instanceof Error ? e.message : "No se pudieron traer las búsquedas de Search Console");
    } finally {
      setCargandoSc(false);
    }
  }

  const peso = (t: Termino) => t.valores.peso ?? t.valores["páginas"] ?? Object.values(t.valores)[0] ?? 0;
  // Qué semánticas usa ya nuestra página (si DinoRANK la ha analizado con la URL)
  const conNuestra = !!tfidf?.tfidf.conNuestra;
  const tiene = (t: Termino) => (t.valores.tuya ?? 0) > 0;
  /** La usa, pero menos de la mitad de veces que la competencia de media */
  const pocas = (t: Termino) => tiene(t) && t.valores.media !== undefined && t.valores.tuya! < t.valores.media * 0.5;
  const faltan = conNuestra && semanticas ? semanticas.filter((t) => !tiene(t)) : [];
  const conPocas = conNuestra && semanticas ? semanticas.filter(pocas) : [];
  const veces = (n: number) => `${dec(n)} ${n === 1 ? "vez" : "veces"}`;
  const semOrdenadas = semanticas ? [...semanticas].sort((a, b) => (ordenSem === "az" ? a.termino.localeCompare(b.termino, "es") : peso(b) - peso(a))) : [];
  const semElegidas = semOrdenadas.filter((t) => selSem.has(t.termino)).map((t) => t.termino);
  const filasSc: FilaSC[] = sc && !sc.sc.sinReconocer ? sc.sc.filas : scGuardadas;
  const relIdeas: Relacionada[] = todasIdeas
    .filter((i) => selRel.has(normalizar(i.palabra)))
    .map((i) => ({
      palabra: i.palabra,
      volumen: i.volumen,
      dificultad: dificultadDe(i),
      estimada: i.dificultad === undefined && i.dificultadEstimada !== undefined ? true : undefined,
      competencia: i.competencia,
      cpc: i.cpc,
    }));
  const yaEnIdeas = new Set(relIdeas.map((i) => normalizar(i.palabra)));
  const relElegidas: Relacionada[] = [
    ...relIdeas,
    ...filasSc
      .filter((f) => selSc.has(normalizar(f.palabra)) && !yaEnIdeas.has(normalizar(f.palabra)))
      .map((f) => ({ palabra: f.palabra, impresiones: f.impresiones ?? 0, clics: f.clics, posicion: f.posicion })),
  ];

  /** Filas como la hoja: Semánticas · Relacionadas y competencia · Url · Keyword principal */
  function filas() {
    const n = Math.max(semElegidas.length, relElegidas.length, 1);
    const salida: string[][] = [["Palabras clave semanticas", "Palabras clave relacionadas y competencia", "Url", "Keyword principal"]];
    for (let i = 0; i < n; i++) salida.push([semElegidas[i] ?? "", relElegidas[i] ? textoRelacionada(relElegidas[i]) : "", i === 0 ? url.trim() : "", i === 0 ? r.palabra : ""]);
    return salida;
  }
  async function copiar() {
    const tsv = filas()
      .map((f) => f.map((c) => c.replace(/[\t\n]/g, " ")).join("\t"))
      .join("\n");
    try {
      await navigator.clipboard.writeText(tsv);
      setAviso("Copiada. En la hoja de Google, ponte en la celda de arriba a la izquierda y pega (Cmd+V).");
    } catch {
      setAviso("No se ha podido copiar: usa «Descargar CSV».");
    }
  }
  /** 6. Pestaña nueva en la hoja de Google, con las columnas y colores de la hoja de José Carlos */
  async function mandarAHoja() {
    setMandando(true);
    setEnHoja(null);
    try {
      const res = await fetch("/api/keyword-research", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "hoja", hoja: enlaceHoja.trim() || undefined, titulo: r.palabra, filas: filas() }),
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || "No se pudo mandar a la hoja");
      if (d.hoja) onHoja(d.hoja);
      setEnlaceHoja("");
      setEnHoja({ ok: `Hecho: pestaña «${d.nombre}» en tu hoja.`, url: d.url });
    } catch (e) {
      setEnHoja({ error: e instanceof Error ? e.message : "No se pudo mandar a la hoja" });
    } finally {
      setMandando(false);
    }
  }

  async function guardar() {
    setGuardando(true);
    setAviso("");
    try {
      await onGuardar({ keyword: r.palabra, url: url.trim() || undefined, pais: r.pais, semanticas: semElegidas, relacionadas: relElegidas, fecha: new Date().toISOString().slice(0, 10) });
      setAviso("Ficha guardada en «Fichas guardadas».");
    } catch (e) {
      setAviso(e instanceof Error ? e.message : "No se pudo guardar la ficha");
    } finally {
      setGuardando(false);
    }
  }
  const alternar = (set: Set<string>, k: string, fn: (s: Set<string>) => void) => {
    const s = new Set(set);
    if (s.has(k)) s.delete(k);
    else s.add(k);
    fn(s);
  };

  return (
    <div className="gg-panel kr-ficha">
      <h2>Ficha para tu hoja de keyword research</h2>
      <div className="kr-ficha-cab">
        <div>
          <div className="kr-ficha-tit kr-naranja">Keyword principal</div>
          <div className="kr-ficha-kw">{r.palabra}</div>
        </div>
        <div>
          <div className="kr-ficha-tit kr-naranja">
            Url {urlNuestra && url === urlNuestra && <Fuente>DinoRANK · seguimiento de posiciones (la página que ya sale)</Fuente>}
          </div>
          <input type="text" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://… (la página que va a posicionar esta palabra)" />
          {urlNuestra && url !== urlNuestra && (
            <button className="kr-enlace" style={{ fontSize: 12, color: "var(--azul)", marginTop: 4 }} onClick={() => setUrl(urlNuestra)}>
              Usar la que sale en DinoRANK: {urlNuestra.replace(/^https?:\/\/(www\.)?/, "")}
            </button>
          )}
        </div>
      </div>
      <div className="kr-ficha-cols">
        <div>
          <div className="kr-ficha-tit kr-verde">
            Palabras clave semánticas {semanticas && <small>({selSem.size} de {semanticas.length})</small>}{" "}
            <Fuente>DinoRANK · TF-IDF de las páginas del top 10{url.trim() ? " y de tu URL" : ""}</Fuente>
          </div>
          {!semanticas && (
            <div className="kr-ficha-vacia">
              <p>
                Las saca DinoRANK (TF-IDF) de las páginas que salen arriba en Google
                {url.trim() ? " y mira cuáles usa ya tu URL" : ". Pon antes tu URL para ver cuáles le faltan a tu página"}. Gasta una consulta.
              </p>
              <button className="kr-peq" onClick={() => sacarSemanticas()} disabled={cargando}>
                {cargando ? "Sacando…" : "Sacar las semánticas"}
              </button>
            </div>
          )}
          {error && <div className="gg-aviso gg-aviso-error" style={{ marginTop: 8 }}>{error}</div>}
          {tfidf?.tfidf.sinReconocer && (
            <>
              <div className="gg-aviso gg-aviso-error">DinoRANK ha respondido, pero la Suite no reconoce el formato. Muestra para ajustarlo:</div>
              <pre className="kr-crudo">{tfidf.tfidf.sinReconocer}</pre>
            </>
          )}
          {semanticas && (
            <>
              <div className="kr-ficha-acc">
                <Segmentos
                  opciones={[
                    { valor: "az", nombre: "A-Z" },
                    { valor: "peso", nombre: "Más importantes" },
                  ]}
                  valor={ordenSem}
                  onChange={setOrdenSem}
                />
                <button className="kr-enlace" onClick={() => setSelSem(new Set(semanticas.map((t) => t.termino)))}>Todas</button>
                <button className="kr-enlace" onClick={() => setSelSem(new Set())}>Ninguna</button>
                {conNuestra && faltan.length > 0 && (
                  <button className="kr-enlace" onClick={() => setSelSem(new Set(faltan.map((t) => t.termino)))}>Solo las que faltan</button>
                )}
                {conNuestra && faltan.length + conPocas.length > 0 && conPocas.length > 0 && (
                  <button className="kr-enlace" onClick={() => setSelSem(new Set([...faltan, ...conPocas].map((t) => t.termino)))}>Las que faltan o usas poco</button>
                )}
              </div>
              {conNuestra && (
                <div className={`gg-aviso ${faltan.length > semanticas.length / 2 ? "gg-aviso-error" : ""}`} style={{ margin: "6px 0", fontSize: 13 }}>
                  Tu página usa <b>{semanticas.length - faltan.length}</b> de {semanticas.length}. Le faltan <b>{faltan.length}</b>
                  {conPocas.length > 0 && (
                    <>
                      {" "}y usa pocas veces <b>{conPocas.length}</b>
                    </>
                  )}
                  .
                  <div className="kr-leyenda">
                    <span className="kr-uso kr-uso-ok"><i /></span> bien, no hace falta añadirla · <span className="kr-uso kr-uso-pocas"><i /></span> pocas veces, repítela alguna vez más · <span className="kr-uso kr-uso-falta"><i /></span> falta. El número es las veces que la usas tú / ellos de media.
                  </div>
                </div>
              )}
              {!conNuestra && tfidf && !tfidf.tfidf.sinReconocer && (
                <p className="gg-periodo" style={{ margin: "4px 0" }}>
                  {urlTfidf ? "DinoRANK no ha devuelto el análisis de tu URL." : "Sin URL no se puede ver cuáles le faltan a tu página."}
                </p>
              )}
              <ul className="kr-ficha-lista">
                {semOrdenadas.map((t) => (
                  <li key={t.termino}>
                    <label>
                      <input type="checkbox" checked={selSem.has(t.termino)} onChange={() => alternar(selSem, t.termino, setSelSem)} /> {t.termino}
                      {conNuestra && (
                        <span
                          className={`kr-uso kr-uso-${!tiene(t) ? "falta" : pocas(t) ? "pocas" : "ok"}`}
                          title={
                            !tiene(t)
                              ? "Falta: tu página no la usa ninguna vez"
                              : pocas(t)
                                ? "Pocas veces: la usas menos de la mitad que la competencia"
                                : "Bien: la usas como la competencia o casi"
                          }
                        >
                          <i />
                          {dec(t.valores.tuya ?? 0)}
                          {t.valores.media !== undefined && <small>/{dec(t.valores.media)}</small>}
                        </span>
                      )}
                    </label>
                  </li>
                ))}
              </ul>
              {(tfidf || guardada) && (
                <p className="gg-periodo" style={{ marginTop: 6 }}>
                  {tfidf ? `${tfidf.desdeCopia ? "Copia guardada" : "Consultado"} el ${fechaHora(tfidf.fecha)}. ` : "De la ficha guardada. "}
                  <button className="kr-enlace" style={{ color: "var(--azul)", fontSize: 12 }} onClick={() => sacarSemanticas(!!tfidf && urlTfidf === url.trim())} disabled={cargando}>
                    {cargando ? "Sacando…" : tfidf && urlTfidf !== url.trim() ? "Volver a sacar con la URL nueva" : "Volver a sacar"}
                  </button>
                </p>
              )}
            </>
          )}
        </div>
        <div>
          <div className="kr-ficha-tit kr-azul">
            Palabras clave relacionadas y competencia <small>({relElegidas.length} elegidas)</small>{" "}
            <Fuente>
              {verRel === "ideas"
                ? "DinoRANK · Keyword research (búsquedas y competencia); dificultad con ≈: cálculo de la Suite"
                : "Search Console de tu URL, a través de DinoRANK (últimos 28 días)"}
            </Fuente>
          </div>
          <Segmentos
            opciones={[
              { valor: "ideas", nombre: `Ideas de DinoRANK (${selRel.size}/${ideas.length})` },
              { valor: "sc", nombre: `Búsquedas reales de tu URL${filasSc.length ? ` (${selSc.size}/${filasSc.length})` : ""}` },
            ]}
            valor={verRel}
            onChange={setVerRel}
          />
          {verRel === "ideas" &&
            (ideas.length ? (
              <>
                <div className="kr-ficha-acc">
                  <button className="kr-enlace" onClick={() => setSelRel(new Set(ideas.map((i) => normalizar(i.palabra))))}>Todas</button>
                  <button className="kr-enlace" onClick={() => setSelRel(new Set())}>Ninguna</button>
                  <button className="kr-enlace" onClick={() => setSelRel(new Set(ideas.filter((i) => pareceDeLaPalabra(i.palabra, r.palabra)).map((i) => normalizar(i.palabra))))}>Las que se parecen</button>
                  <button className="kr-enlace" onClick={() => setSelRel(new Set(ideas.filter((i) => (i.volumen ?? 0) > 0).map((i) => normalizar(i.palabra))))}>Solo con búsquedas</button>
                  {parecidasFicha.length > 0 && parecidasFicha.length < todasIdeas.length && (
                    <button className="kr-enlace kr-ruido" onClick={() => setVerRuido(!verRuido)}>
                      {verRuido ? `Ocultar las ${todasIdeas.length - parecidasFicha.length} que no se parecen` : `Ver también las ${todasIdeas.length - parecidasFicha.length} que no se parecen`}
                    </button>
                  )}
                </div>
                <ul className="kr-ficha-lista">
                  {ideas.map((i) => {
                    const k = normalizar(i.palabra);
                    return (
                      <li key={k}>
                        <label>
                          <input type="checkbox" checked={selRel.has(k)} onChange={() => alternar(selRel, k, setSelRel)} /> <span className="kr-ficha-pal">{i.palabra}</span>
                          <span className="kr-ficha-met">
                            {i.volumen !== undefined && <span className="gg-gris">{formatear(i.volumen, "num")}</span>}
                            {dificultadDe(i) !== undefined ? <DificultadIdea i={i} /> : dureza(i) !== undefined && <Dificultad v={dureza(i)} />}
                          </span>
                        </label>
                      </li>
                    );
                  })}
                </ul>
              </>
            ) : (
              <p className="gg-gris" style={{ fontSize: 13 }}>DinoRANK no ha devuelto palabras relacionadas.</p>
            ))}
          {verRel === "sc" && (
            <>
              {!filasSc.length && !sc?.sc.sinReconocer && (
                <div className="kr-ficha-vacia">
                  <p>
                    {url.trim()
                      ? "Las búsquedas por las que Google ya enseña tu URL (Search Console a través de DinoRANK), últimos 28 días. Sirven de relacionadas reales."
                      : "Pon arriba la URL de tu página para ver por qué búsquedas sale ya en Google."}
                  </p>
                  <button className="kr-peq" onClick={() => sacarSc()} disabled={cargandoSc || !url.trim()}>
                    {cargandoSc ? "Trayendo…" : "Traer búsquedas reales"}
                  </button>
                </div>
              )}
              {errorSc && <div className="gg-aviso gg-aviso-error" style={{ marginTop: 8 }}>{errorSc}</div>}
              {sc?.sc.sinReconocer && (
                <>
                  <div className="gg-aviso gg-aviso-error">DinoRANK ha respondido, pero no trae búsquedas para esta URL o la Suite no reconoce el formato:</div>
                  <pre className="kr-crudo">{sc.sc.sinReconocer}</pre>
                </>
              )}
              {filasSc.length > 0 && (
                <>
                  <div className="kr-ficha-acc">
                    <button className="kr-enlace" onClick={() => setSelSc(new Set(filasSc.map((f) => normalizar(f.palabra))))}>Todas</button>
                    <button className="kr-enlace" onClick={() => setSelSc(new Set())}>Ninguna</button>
                    <button className="kr-enlace" onClick={() => setSelSc(new Set(filasSc.filter((f) => (f.impresiones ?? 0) >= 100).map((f) => normalizar(f.palabra))))}>Con 100 impresiones o más</button>
                  </div>
                  <ul className="kr-ficha-lista">
                    {filasSc.map((f) => {
                      const k = normalizar(f.palabra);
                      const pocas = (f.impresiones ?? 0) < 100;
                      return (
                        <li key={k}>
                          <label>
                            <input type="checkbox" checked={selSc.has(k)} onChange={() => alternar(selSc, k, setSelSc)} /> <span className="kr-ficha-pal">{f.palabra}</span>
                            <span className="kr-ficha-met">
                              <span className="gg-gris" title="Impresiones en 28 días">{formatear(f.impresiones ?? 0, "num")} impr.</span>
                              {f.clics !== undefined && <span className="gg-gris">{formatear(f.clics, "num")} clics</span>}
                              {f.posicion !== undefined && (
                                <span className={pocas ? "gg-gris" : ""} title={pocas ? "Con menos de 100 impresiones la posición media no es fiable" : "Posición media"}>
                                  pos. {dec(f.posicion)}
                                  {pocas ? "*" : ""}
                                </span>
                              )}
                            </span>
                          </label>
                        </li>
                      );
                    })}
                  </ul>
                  <p className="gg-periodo" style={{ marginTop: 6 }}>
                    {sc ? `Del ${diaMes(sc.sc.desde)} al ${diaMes(sc.sc.hasta)}. ${sc.desdeCopia ? "Copia guardada" : "Consultado"} el ${fechaHora(sc.fecha)}. ` : "De la ficha guardada. "}
                    * Con menos de 100 impresiones la posición no es fiable.{" "}
                    <button className="kr-enlace" style={{ color: "var(--azul)", fontSize: 12 }} onClick={() => sacarSc(!!sc)} disabled={cargandoSc || !url.trim()}>
                      {cargandoSc ? "Trayendo…" : "Volver a traer"}
                    </button>
                  </p>
                </>
              )}
            </>
          )}
        </div>
      </div>
      {!!tfidf?.tfidf.paginas?.length && <TamanoPagina paginas={tfidf.tfidf.paginas} />}
      <div className="gg-botones" style={{ marginTop: 14 }}>
        <button className="kr-peq" onClick={() => setVerHoja(!verHoja)}>Mandar a mi hoja de Google</button>
        <button className="gg-sec kr-peq" onClick={copiar}>Copiar para Google Sheets</button>
        <button className="gg-sec kr-peq" onClick={() => descargarCsv(`ficha-${normalizar(r.palabra).replace(/ /g, "-")}.csv`, filas())}>
          Descargar CSV
        </button>
        <button className="gg-sec kr-peq" onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando…" : guardada ? "Guardar cambios" : "Guardar ficha"}
        </button>
      </div>
      {verHoja && (
        <div className="kr-hoja">
          {hoja && !enlaceHoja ? (
            <p>
              Se crea una pestaña nueva llamada «{r.palabra}» en{" "}
              <a href={hoja.url} target="_blank" rel="noreferrer">
                tu hoja
              </a>
              , con las mismas columnas y colores.{" "}
              <button className="kr-enlace" onClick={() => setEnlaceHoja(" ")}>
                Usar otra hoja
              </button>
            </p>
          ) : (
            <label>
              Enlace de tu hoja de Google (se guarda para la próxima vez)
              <input type="text" value={enlaceHoja.trim()} onChange={(e) => setEnlaceHoja(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…" />
            </label>
          )}
          <button className="kr-peq" onClick={mandarAHoja} disabled={mandando || (!hoja && !enlaceHoja.trim())}>
            {mandando ? "Mandando…" : "Mandar ahora"}
          </button>
          {enHoja?.ok && (
            <p className="kr-hoja-ok">
              {enHoja.ok}{" "}
              {enHoja.url && (
                <a href={enHoja.url} target="_blank" rel="noreferrer">
                  Abrir la hoja
                </a>
              )}
            </p>
          )}
          {enHoja?.error && <div className="gg-aviso gg-aviso-error">{enHoja.error}</div>}
        </div>
      )}
      {aviso && <p className="gg-panel-nota" style={{ color: "var(--ink)" }}>{aviso}</p>}
      <p className="gg-panel-nota">Se copia con las mismas columnas que tu hoja: semánticas, relacionadas y competencia (con búsquedas y dificultad, o impresiones y posición si salen de Search Console), URL y keyword principal.</p>
      {tfidf && !tfidf.tfidf.sinReconocer && (
        <details style={{ marginTop: 8 }}>
          <summary className="gg-gris" style={{ fontSize: 12, cursor: "pointer" }}>
            Ver respuesta de DinoRANK (TF-IDF)
          </summary>
          <pre className="kr-crudo">{tfidf.tfidf.crudo}</pre>
        </details>
      )}
    </div>
  );
}

function FichasGuardadas({ fichas, onAbrir, onBorrar }: { fichas: Ficha[]; onAbrir: (f: Ficha) => void; onBorrar: (f: Ficha) => void }) {
  if (!fichas.length) return null;
  return (
    <div className="gg-panel">
      <h2>Fichas guardadas ({fichas.length})</h2>
      <div className="gg-tabla-wrap">
        <table className="gg-tabla">
          <thead>
            <tr>
              <th>Keyword principal</th>
              <th className="kr-sec">Url</th>
              <th className="n">Semánticas</th>
              <th className="n">Relacionadas</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {fichas.map((f) => (
              <tr key={f.pais + f.keyword}>
                <td>
                  <button className="kr-enlace" onClick={() => onAbrir(f)}>{f.keyword}</button>
                  <div className="gg-gris" style={{ fontSize: 11 }}>
                    {f.fecha.split("-").reverse().join("/")}
                    {f.pais !== "es" ? ` · ${f.pais.toUpperCase()}` : ""}
                  </div>
                </td>
                <td className="kr-sec gg-url">{f.url ? f.url.replace(/^https?:\/\/(www\.)?/, "") : "—"}</td>
                <td className="n">{f.semanticas.length}</td>
                <td className="n">{f.relacionadas.length}</td>
                <td>
                  <button className="kr-icono" onClick={() => onBorrar(f)} title="Borrar la ficha" aria-label="Borrar la ficha">✕</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const hoyISO = () => new Date().toISOString().slice(0, 10);
const diasDesde = (f: string) => Math.floor((Date.now() - new Date(f + "T00:00:00").getTime()) / 86400_000);

/** 5. Seguimiento a 28 días de una palabra trabajada */
function Seguimiento({ x, pos, onCambiar }: { x: EnLista; pos?: PosLista; onCambiar: (c: Partial<EnLista>) => void }) {
  if (!x.trabajada)
    return (
      <button className="kr-enlace kr-marcar" onClick={() => onCambiar({ trabajada: hoyISO(), posInicial: undefined })} title="Apunta hoy como el día en que se trabajó la página y la posición que tiene ahora">
        Marcar trabajada hoy
      </button>
    );
  const dias = diasDesde(x.trabajada);
  const antes = x.posInicial;
  const ahora = pos?.pos;
  const fmt = (p: number | null | undefined) => (p === undefined ? "…" : p === null ? "no sale" : `${dec(p)}º`);
  const sube = antes != null && ahora != null ? Math.round((antes - ahora) * 10) / 10 : undefined;
  return (
    <div className="kr-seg">
      <div>
        Trabajada el {diaMes(x.trabajada)}: {fmt(antes)} → {fmt(ahora)}{" "}
        {pos && <Fuente>{pos.fuente === "seguimiento" ? "DinoRANK · seguimiento de posiciones" : "Search Console a través de DinoRANK (posición media de 28 días)"}</Fuente>}
      </div>
      {dias < 28 ? (
        <span className="gg-gris">Faltan {28 - dias} días para medir</span>
      ) : sube === undefined ? (
        <span className="gg-gris">Sin posición para comparar</span>
      ) : (
        <b className={sube > 0 ? "kr-sube" : sube < 0 ? "kr-baja" : ""}>{sube > 0 ? `↑ ${dec(sube)} puestos` : sube < 0 ? `↓ ${dec(-sube)} puestos` : "Igual"} en 28 días</b>
      )}{" "}
      <button className="kr-enlace kr-quitar-seg" onClick={() => onCambiar({ trabajada: undefined, posInicial: undefined })}>
        Quitar
      </button>
    </div>
  );
}

function MiLista({ lista, onCambiar, posLista }: { lista: EnLista[]; onCambiar: (l: EnLista[]) => void; posLista: Record<string, PosLista> }) {
  const [ver, setVer] = useState<"todas" | "tienda" | "aquatherapia" | "sin">("todas");
  if (!lista.length) return null;
  const filas = lista.filter((x) => ver === "todas" || (ver === "sin" ? !x.negocio : x.negocio === ver));
  const cambiar = (palabra: string, cambio: Partial<EnLista>) => onCambiar(lista.map((x) => (x.palabra === palabra ? { ...x, ...cambio } : x)));
  return (
    <div className="gg-panel kr-lista">
      <h2>Mi lista ({lista.length})</h2>
      <div className="kr-filtros" style={{ marginTop: 0 }}>
        <Segmentos
          opciones={[
            { valor: "todas", nombre: "Todas" },
            { valor: "tienda", nombre: "La Tienda" },
            { valor: "aquatherapia", nombre: "Aquatherapia" },
            { valor: "sin", nombre: "Sin asignar" },
          ]}
          valor={ver}
          onChange={setVer}
        />
        <button
          className="gg-sec kr-peq"
          onClick={() =>
            descargarCsv("mi-lista-keywords.csv", [
              ["Palabra clave", "Búsquedas/mes", "Dificultad", "CPC (€)", "Negocio", "Nota", "Sale de", "Añadida", "Trabajada", "Posición entonces", "Posición ahora"],
              ...filas.map((x) => [
                x.palabra,
                x.volumen,
                x.dificultad,
                x.cpc,
                x.negocio ? NEGOCIO_CORTO[x.negocio] : "",
                x.nota,
                x.desde,
                x.fecha,
                x.trabajada,
                x.posInicial ?? undefined,
                posLista[normalizar(x.palabra)]?.pos ?? undefined,
              ]),
            ])
          }
        >
          Descargar CSV
        </button>
      </div>
      <div className="gg-tabla-wrap">
        <table className="gg-tabla">
          <thead>
            <tr>
              <th>Palabra clave</th>
              <th className="n">Búsq./mes</th>
              <th className="n">Dificultad</th>
              <th>Para</th>
              <th className="kr-sec">Nota</th>
              <th>Seguimiento a 28 días</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {filas.map((x) => (
              <tr key={x.palabra}>
                <td>
                  {x.palabra}
                  {x.desde && x.desde !== x.palabra && <div className="gg-gris" style={{ fontSize: 11 }}>de «{x.desde}»</div>}
                </td>
                <td className="n">{formatear(x.volumen ?? null, "num")}</td>
                <td className="n">
                  <Dificultad v={x.dificultad} />
                </td>
                <td>
                  <select className="rc-select" value={x.negocio ?? ""} onChange={(e) => cambiar(x.palabra, { negocio: e.target.value as NegocioLista })}>
                    <option value="">—</option>
                    <option value="tienda">La Tienda</option>
                    <option value="aquatherapia">Aquatherapia</option>
                  </select>
                </td>
                <td className="kr-sec">
                  <input type="text" defaultValue={x.nota ?? ""} placeholder="Página, idea…" onBlur={(e) => e.target.value !== (x.nota ?? "") && cambiar(x.palabra, { nota: e.target.value })} />
                </td>
                <td>
                  <Seguimiento x={x} pos={posLista[normalizar(x.palabra)]} onCambiar={(c) => cambiar(x.palabra, c)} />
                </td>
                <td>
                  <button className="kr-icono" onClick={() => onCambiar(lista.filter((y) => y.palabra !== x.palabra))} title="Quitar" aria-label="Quitar">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="gg-panel-nota">
        Se guarda en la Suite y la ve cualquiera que entre. «Marcar trabajada hoy» apunta la posición de ese día; a los 28 días la Suite dice cuánto ha subido o bajado.
      </p>
    </div>
  );
}

type Pestana = "ficha" | "ideas" | "tendencia" | "serp" | "oportunidades" | "canibal" | "fichas" | "lista";

type SitioOport = {
  dominio: string;
  negocio: "tienda" | "aquatherapia";
  desde?: string;
  hasta?: string;
  filas: FilaSC[];
  total: number;
  error?: string;
  sinReconocer?: string;
};

/** 3. Oportunidades rápidas: búsquedas en las que salimos entre el 5º y el 20º con 100 impresiones o más (28 días). */
function Oportunidades({ onInvestigar }: { onInvestigar: (p: string) => void }) {
  const [datos, setDatos] = useState<SitioOport[] | null>(null);
  const [error, setError] = useState("");
  const [ver, setVer] = useState("");
  const [cuantas, setCuantas] = useState(30);
  useEffect(() => {
    fetch("/api/keyword-research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "oportunidades" }) })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "No se pudieron sacar las oportunidades");
        setDatos(d.sitios);
        setVer(d.sitios.find((x: SitioOport) => x.filas.length)?.dominio ?? d.sitios[0]?.dominio ?? "");
      })
      .catch((e) => setError(e.message));
  }, []);
  const sitio = datos?.find((x) => x.dominio === ver);
  return (
    <div className="gg-panel">
      <h2>
        Oportunidades rápidas{" "}
        <Fuente>Search Console de cada web a través de DinoRANK: búsquedas de los últimos 28 días cerrados en las que salimos entre el 5º y el 20º con 100 impresiones o más</Fuente>
      </h2>
      <p className="gg-periodo" style={{ marginTop: -4 }}>
        Búsquedas en las que ya salimos entre el 5º y el 20º y que Google enseña bastante: son las que menos cuesta subir a los primeros puestos.
      </p>
      {error && <div className="gg-aviso gg-aviso-error">{error}</div>}
      {!datos && !error && <p className="gg-gris">Trayendo los datos de Search Console de las tres webs… (la primera vez tarda un poco)</p>}
      {datos && (
        <>
          <Segmentos
            opciones={datos.map((x) => ({ valor: x.dominio, nombre: `${x.dominio.replace("latiendadecosmeticos.com", "La Tienda")} (${x.filas.length})` }))}
            valor={ver}
            onChange={(v) => (setVer(v), setCuantas(30))}
          />
          {sitio?.error && <div className="gg-aviso gg-aviso-error">{sitio.error}</div>}
          {sitio?.sinReconocer && (
            <>
              <div className="gg-aviso gg-aviso-error">DinoRANK ha respondido, pero la Suite no reconoce el formato. Muestra para ajustarlo:</div>
              <pre className="kr-crudo">{sitio.sinReconocer}</pre>
            </>
          )}
          {sitio && !sitio.error && !sitio.sinReconocer && (
            <>
              {sitio.desde && (
                <p className="gg-periodo">
                  Del {diaMes(sitio.desde)} al {diaMes(sitio.hasta ?? "")}. {sitio.filas.length} oportunidades de {formatear(sitio.total, "num")} búsquedas.
                </p>
              )}
              {sitio.filas.length ? (
                <div className="gg-tabla-wrap">
                  <table className="gg-tabla">
                    <thead>
                      <tr>
                        <th>Búsqueda</th>
                        <th className="n">Impresiones</th>
                        <th className="n">Clics</th>
                        <th className="n">Posición</th>
                        <th className="kr-sec">Página</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sitio.filas.slice(0, cuantas).map((f) => (
                        <tr key={f.palabra}>
                          <td>
                            <button className="kr-enlace" onClick={() => onInvestigar(f.palabra)} title="Hacer el keyword research de esta búsqueda">
                              {f.palabra}
                            </button>
                          </td>
                          <td className="n">{formatear(f.impresiones ?? 0, "num")}</td>
                          <td className="n">{formatear(f.clics ?? 0, "num")}</td>
                          <td className="n">
                            <b>{f.posicion !== undefined ? dec(f.posicion) : "—"}</b>
                          </td>
                          <td className="kr-sec gg-url">{f.url ? f.url.replace(/^https?:\/\/(www\.)?/, "") : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="gg-gris">No hay búsquedas entre el 5º y el 20º con 100 impresiones o más en esta web.</p>
              )}
              {sitio.filas.length > cuantas && (
                <div className="gg-mas">
                  <button className="gg-sec kr-peq" onClick={() => setCuantas(cuantas + 50)}>
                    Ver más ({sitio.filas.length - cuantas})
                  </button>
                </div>
              )}
              <p className="gg-panel-nota">Pulsa una búsqueda para hacer su keyword research (gasta una consulta de DinoRANK si es nueva).</p>
            </>
          )}
        </>
      )}
    </div>
  );
}

/** 4. Todas las canibalizaciones de nuestras webs, de más a menos impresiones. */
function Canibalizaciones({ onInvestigar }: { onInvestigar: (p: string) => void }) {
  const [grupos, setGrupos] = useState<Canibalizacion[] | null>(null);
  const [error, setError] = useState("");
  const [ver, setVer] = useState("todas");
  const [filtro, setFiltro] = useState("");
  const [cuantas, setCuantas] = useState(30);
  useEffect(() => {
    fetch("/api/keyword-research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "canibalizaciones" }) })
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "No se pudieron sacar las canibalizaciones");
        setGrupos(d.grupos);
      })
      .catch((e) => setError(e.message));
  }, []);
  const dominios = grupos ? [...new Set(grupos.map((g) => g.dominio))] : [];
  const f = normalizar(filtro);
  const lista = (grupos ?? []).filter((g) => (ver === "todas" || g.dominio === ver) && (!f || normalizar(g.palabra).includes(f)));
  return (
    <div className="gg-panel">
      <h2>
        Canibalizaciones <Fuente>DinoRANK · Canibalizaciones (con los datos de Search Console de cada web)</Fuente>
      </h2>
      <p className="gg-periodo" style={{ marginTop: -4 }}>
        Búsquedas en las que Google enseña dos o más páginas nuestras. Lo normal es quedarse con la mejor colocada y que las otras enlacen a ella.
      </p>
      {error && <div className="gg-aviso gg-aviso-error">{error}</div>}
      {!grupos && !error && <p className="gg-gris">Trayendo las canibalizaciones…</p>}
      {grupos && (
        <>
          <div className="kr-filtros">
            <Segmentos
              opciones={[
                { valor: "todas", nombre: `Todas (${grupos.length})` },
                ...dominios.map((d) => ({ valor: d, nombre: `${d.replace("latiendadecosmeticos.com", "La Tienda")} (${grupos.filter((g) => g.dominio === d).length})` })),
              ]}
              valor={ver}
              onChange={(v) => (setVer(v), setCuantas(30))}
            />
            <input type="text" placeholder="Que contenga…" value={filtro} onChange={(e) => (setFiltro(e.target.value), setCuantas(30))} />
          </div>
          <ul className="kr-canibal-lista">
            {lista.slice(0, cuantas).map((g) => (
              <li key={g.dominio + g.palabra}>
                <div className="kr-canibal-cab">
                  <button className="kr-enlace" onClick={() => onInvestigar(g.palabra)} title="Hacer el keyword research de esta búsqueda">
                    <b>{g.palabra}</b>
                  </button>
                  <span className="gg-gris">
                    {g.impresiones !== undefined && `${formatear(g.impresiones, "num")} impr. · `}
                    {g.urls.length} páginas · {g.dominio.replace("latiendadecosmeticos.com", "La Tienda")}
                  </span>
                </div>
                <ol>
                  {g.urls.map((u, i) => (
                    <li key={u.url}>
                      <a href={u.url} target="_blank" rel="noreferrer">
                        {u.url.replace(/^https?:\/\/(www\.)?/, "")}
                      </a>
                      {u.posicion !== undefined && ` · pos. ${dec(u.posicion)}`}
                      {!!u.dispositivos?.length && ` (${u.dispositivos.join(", ")})`}
                      {i === 0 && <span className="kr-quedarse">quédate con esta</span>}
                    </li>
                  ))}
                </ol>
              </li>
            ))}
          </ul>
          {!lista.length && <p className="gg-gris">No hay canibalizaciones con ese filtro.</p>}
          {lista.length > cuantas && (
            <div className="gg-mas">
              <button className="gg-sec kr-peq" onClick={() => setCuantas(cuantas + 50)}>
                Ver más ({lista.length - cuantas})
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const nivel = (v: number) => (v < 30 ? "facil" : v < 60 ? "media" : "dificil");
const NIVEL: Record<string, string> = { facil: "Fácil", media: "Media", dificil: "Difícil" };

/** 1. Resumen: la nota de la palabra y por qué, con las métricas debajo. */
function Resumen({ r, nuestra, enLista, onLista }: { r: ResultadoKR; nuestra?: Posicion[]; enLista: boolean; onLista: () => void }) {
  const s = r.semilla;
  const d = dureza(s);
  const compNum = typeof s.competencia === "number" ? s.competencia : undefined;
  // Por qué: lo que más pesa en la nota
  const motivos: string[] = [];
  if (s.dificultad !== undefined) motivos.push(`DinoRANK le da ${dec(s.dificultad)} de dificultad`);
  else if (s.dificultadEstimada !== undefined && s.dificultadDetalle) motivos.push(s.dificultadDetalle.replace(/^Top 10 de Google: /, "en el top 10 hay "));
  if (compNum !== undefined) motivos.push(`competencia en Google Ads ${compNum < 30 ? "baja" : compNum < 60 ? "media" : "alta"} (${dec(compNum)})`);
  if (s.volumen !== undefined) motivos.push(`${formatear(s.volumen, "num")} búsquedas al mes`);
  const mejor = nuestra?.filter((p) => p.pos !== null).sort((a, b) => a.pos! - b.pos!)[0];
  if (mejor) motivos.push(`ya salimos el ${mejor.pos}º (${NEGOCIO_CORTO[mejor.negocio] ?? mejor.dominio})`);
  const fuenteNota =
    s.dificultad !== undefined
      ? "DinoRANK · Keyword research"
      : s.dificultadEstimada !== undefined
        ? "cálculo de la Suite según quién sale en el top 10 de Google (webs grandes, de la marca o pequeñas), con los resultados que da DinoRANK"
        : "competencia de Google Ads, según DinoRANK";
  return (
    <div className="gg-panel kr-resumen">
      <div className={`kr-nota kr-nota-${d === undefined ? "nada" : nivel(d)}`}>
        <div className="kr-nota-num">
          {d === undefined ? "—" : `${s.dificultad === undefined && s.dificultadEstimada !== undefined ? "≈" : ""}${dec(d)}`}
        </div>
        <div className="kr-nota-txt">{d === undefined ? "Sin datos" : NIVEL[nivel(d)]}</div>
      </div>
      <div className="kr-resumen-cuerpo">
        <div className="kr-resumen-tit">
          {d === undefined ? "No hay datos para saber lo difícil que es" : nivel(d) === "media" ? `Dificultad media para posicionar «${r.palabra}»` : `${NIVEL[nivel(d)]} de posicionar «${r.palabra}»`} <Fuente>{fuenteNota}</Fuente>
        </div>
        {!!motivos.length && (
          <p className="kr-resumen-por">
            {motivos.join(" · ").charAt(0).toUpperCase() + motivos.join(" · ").slice(1)}.
          </p>
        )}
        <div className="kr-metricas">
          <div>
            <span>Búsquedas/mes</span>
            <b>{formatear(s.volumen ?? null, "num")}</b>
            <Fuente>DinoRANK · Keyword research</Fuente>
          </div>
          <div>
            <span>CPC</span>
            <b>{eur(s.cpc)}</b>
            <Fuente>DinoRANK (dato de Google Ads)</Fuente>
          </div>
          {s.competencia !== undefined && (
            <div>
              <span>Competencia</span>
              <b>{compNum !== undefined ? <Dificultad v={compNum} /> : comp(s.competencia)}</b>
              <Fuente>DinoRANK (dato de Google Ads): de 0 a 100, cuántos anunciantes pujan por esta búsqueda</Fuente>
            </div>
          )}
          {s.intencion && (
            <div>
              <span>Intención</span>
              <b title={s.intencion}>{s.intencion.split(" (")[0]}</b>
              <Fuente>DinoRANK · {s.intencion.includes("(") ? s.intencion.slice(s.intencion.indexOf("(") + 1, -1) : "resultados de Google"}</Fuente>
            </div>
          )}
          {r.pais === "es" && (
            <div>
              <span>Nosotros</span>
              <b>{nuestra?.length ? <Nosotros p={nuestra} /> : <span className="gg-gris">no la seguimos</span>}</b>
              <Fuente>DinoRANK · seguimiento de posiciones</Fuente>
            </div>
          )}
        </div>
        <button className="kr-peq kr-sec-btn" onClick={onLista}>
          {enLista ? "★ En Mi lista" : "☆ Añadir a Mi lista"}
        </button>
      </div>
    </div>
  );
}

export default function KeywordResearchPage() {
  const [inicio, setInicio] = useState<{
    configurado: boolean;
    paises: string[];
    historial: EnHistorial[];
    lista: EnLista[];
    fichas: Ficha[];
    diasCopia: number;
    hoja?: Hoja | null;
    posLista?: Record<string, PosLista>;
  } | null>(null);
  const [posLista, setPosLista] = useState<Record<string, PosLista>>({});
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [abierta, setAbierta] = useState<{ ficha: Ficha; n: number } | null>(null);
  const [palabra, setPalabra] = useState("");
  const [pais, setPais] = useState("es");
  const [busqueda, setBusqueda] = useState<Busqueda | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [lista, setLista] = useState<EnLista[]>([]);
  const [errorLista, setErrorLista] = useState("");
  const [pestana, setPestana] = useState<Pestana>("oportunidades");

  useEffect(() => {
    fetch("/api/keyword-research")
      .then((r) => r.json())
      .then((d) => {
        setInicio(d);
        setLista(d.lista ?? []);
        setFichas(d.fichas ?? []);
        setPosLista(d.posLista ?? {});
      })
      .catch(() => setError("No se pudo cargar el panel"));
  }, []);

  async function buscar(p = palabra, pa = pais, forzar = false, ficha?: Ficha) {
    setAbierta(ficha ? { ficha, n: Date.now() } : null);
    setPestana((x) => (x === "fichas" || x === "lista" || x === "oportunidades" || x === "canibal" ? "ficha" : x));
    const limpia = p.replace(/\s+/g, " ").trim().toLowerCase();
    if (!limpia) return;
    setPalabra(limpia);
    setPais(pa);
    setCargando(true);
    setError("");
    try {
      const r = await fetch("/api/keyword-research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ palabra: limpia, pais: pa, forzar }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "No se pudo consultar DinoRANK");
      setBusqueda(d);
      if (!d.resultado.sinReconocer && inicio) {
        const nuevo: EnHistorial = { palabra: limpia, pais: pa, fecha: d.fecha, volumen: d.resultado.semilla.volumen, ideas: d.resultado.listas.reduce((s: number, l: Lista) => s + l.ideas.length, 0) };
        setInicio({ ...inicio, historial: [nuevo, ...inicio.historial.filter((x) => !(x.palabra === limpia && x.pais === pa))].slice(0, 40) });
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo consultar DinoRANK");
    } finally {
      setCargando(false);
    }
  }

  async function guardarFichas(nuevas: Ficha[]) {
    const r = await fetch("/api/keyword-research", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fichas: nuevas }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error || "No se pudo guardar la ficha");
    setFichas(d.fichas);
  }
  const guardarFicha = (f: Ficha) => guardarFichas([f, ...fichas.filter((x) => !(x.keyword === f.keyword && x.pais === f.pais))]);

  async function guardarLista(nueva: EnLista[]) {
    const antes = lista;
    setLista(nueva);
    setErrorLista("");
    try {
      const r = await fetch("/api/keyword-research", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ lista: nueva }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "No se pudo guardar Mi lista");
      if (Array.isArray(d.lista)) setLista(d.lista);
      if (d.posLista) setPosLista((p) => ({ ...p, ...d.posLista }));
    } catch (e) {
      setLista(antes);
      setErrorLista(e instanceof Error ? e.message : "No se pudo guardar Mi lista");
    }
  }

  const enLista = useMemo(() => new Set(lista.map((x) => normalizar(x.palabra))), [lista]);
  function alternarLista(i: Idea) {
    const k = normalizar(i.palabra);
    if (enLista.has(k)) return guardarLista(lista.filter((x) => normalizar(x.palabra) !== k));
    guardarLista([
      { palabra: i.palabra, volumen: i.volumen, dificultad: dificultadDe(i) ?? (typeof i.competencia === "number" ? i.competencia : undefined), cpc: i.cpc, negocio: "", desde: busqueda?.resultado.palabra, fecha: new Date().toISOString().slice(0, 10) },
      ...lista,
    ]);
  }

  const r = busqueda?.resultado;
  const s = r?.semilla;
  const hayR = !!r && !r.sinReconocer;
  const fichasGuardadas = (
    <FichasGuardadas
      fichas={fichas}
      onAbrir={(f) => {
        setPestana("ficha");
        buscar(f.keyword, f.pais, false, f);
      }}
      onBorrar={(f) => guardarFichas(fichas.filter((x) => x !== f)).catch((e) => setErrorLista(e.message))}
    />
  );
  const miLista = <MiLista lista={lista} onCambiar={guardarLista} posLista={posLista} />;
  const nuestra = r ? busqueda!.posiciones[normalizar(r.palabra)] : undefined;

  return (
    <div className="wrap">
      <Link href="/" className="volver-link">
        ← Volver
      </Link>
      <header>
        <h1>Keyword research</h1>
        <p className="subtitle">Busca una palabra y DinoRANK te da cuánta gente la busca, lo difícil que es posicionarla, las palabras parecidas y las semánticas. Sale la ficha con las columnas de tu hoja, lista para copiar a Google Sheets.</p>
      </header>

      {inicio && !inicio.configurado && (
        <div className="gg-aviso gg-aviso-error">
          Falta la clave de DinoRANK: añádela en Vercel como <code>DINORANK_API_KEY</code> (DinoRANK › Perfil › API).
        </div>
      )}

      <div className="gg-panel">
        <form
          className="kr-buscador"
          onSubmit={(e) => {
            e.preventDefault();
            buscar();
          }}
        >
          <div>
            <label htmlFor="kr-palabra">Palabra clave</label>
            <input id="kr-palabra" type="text" value={palabra} onChange={(e) => setPalabra(e.target.value)} placeholder="p. ej. masaje relajante salamanca, crema antiedad…" maxLength={100} autoComplete="off" />
          </div>
          <div>
            <label htmlFor="kr-pais">País</label>
            <select id="kr-pais" className="rc-select" value={pais} onChange={(e) => setPais(e.target.value)}>
              {(inicio?.paises ?? ["es"]).map((p) => (
                <option key={p} value={p}>
                  {PAIS_NOMBRE[p] ?? p.toUpperCase()}
                </option>
              ))}
            </select>
          </div>
          <button type="submit" disabled={cargando || !palabra.trim()}>
            {cargando ? "Buscando…" : "Buscar"}
          </button>
        </form>
        {!!inicio?.historial.length && (
          <div className="kr-chips" aria-label="Búsquedas recientes">
            {inicio.historial.slice(0, 15).map((h) => (
              <button key={h.pais + h.palabra} className="kr-chip" onClick={() => buscar(h.palabra, h.pais)} disabled={cargando}>
                {h.palabra}
                {h.pais !== "es" && <small>{h.pais.toUpperCase()}</small>}
                {h.volumen !== undefined && <small>{formatear(h.volumen, "num")}</small>}
              </button>
            ))}
          </div>
        )}
        <p className="gg-panel-nota">
          Cada búsqueda nueva gasta una consulta de DinoRANK. Repetir una búsqueda en {inicio?.diasCopia ?? 30} días sale de la copia guardada y no gasta nada.
        </p>
      </div>

      {error && <div className="gg-aviso gg-aviso-error">{error}</div>}
      {errorLista && <div className="gg-aviso gg-aviso-error">{errorLista}</div>}

      {r && (
        <div style={{ opacity: cargando ? 0.5 : 1, transition: "opacity .15s" }}>
          {r.sinReconocer ? (
            <div className="gg-panel">
              <h2>«{r.palabra}»</h2>
              <div className="gg-aviso gg-aviso-error">DinoRANK ha respondido, pero la Suite no reconoce el formato de los datos. Hay que ajustar la lectura con esta muestra:</div>
              <pre className="kr-crudo">{r.sinReconocer}</pre>
            </div>
          ) : (
            <>
              <div className="gg-barra" style={{ marginBottom: 10 }}>
                <h2 style={{ margin: 0, fontSize: 20 }}>«{r.palabra}»</h2>
                <span className="gg-periodo">
                  {PAIS_NOMBRE[r.pais] ?? r.pais} · {busqueda!.desdeCopia ? "copia guardada del" : "consultado el"} {fechaHora(busqueda!.fecha)}
                  {r.fuente ? ` · fuente: ${r.fuente}` : ""}
                  {busqueda!.desdeCopia && (
                    <>
                      {" · "}
                      <button className="kr-enlace" style={{ color: "var(--azul)", fontSize: 12 }} onClick={() => buscar(r.palabra, r.pais, true)} disabled={cargando}>
                        Actualizar
                      </button>
                    </>
                  )}
                </span>
              </div>
              <Resumen r={r} nuestra={nuestra} enLista={enLista.has(normalizar(r.palabra))} onLista={() => alternarLista(s!)} />
              {!!busqueda!.canibal?.length && (
                <div className="gg-aviso gg-aviso-error kr-canibal">
                  <b>Ojo, canibalización:</b> Google enseña varias páginas nuestras para esta búsqueda y compiten entre ellas. Conviene elegir una y que las otras enlacen a ella.{" "}
                  <Fuente>DinoRANK · Canibalizaciones (con datos de Search Console)</Fuente>
                  {busqueda!.canibal.map((g) => (
                    <div key={g.dominio + g.palabra} style={{ marginTop: 6 }}>
                      «{g.palabra}» en {g.dominio}:
                      <ul>
                        {g.urls.map((u) => (
                          <li key={u.url}>
                            <a href={u.url} target="_blank" rel="noreferrer">
                              {u.url.replace(/^https?:\/\/(www\.)?/, "")}
                            </a>
                            {u.impresiones !== undefined && ` · ${formatear(u.impresiones, "num")} impr.`}
                            {u.clics !== undefined && ` · ${formatear(u.clics, "num")} clics`}
                            {u.posicion !== undefined && ` · pos. ${dec(u.posicion)}`}
                            {!!u.dispositivos?.length && ` (${u.dispositivos.join(", ")})`}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                </div>
              )}
              {!!r.otros.length && (
                <div className="kr-otros">
                  {r.otros.map((o) => (
                    <span key={o.nombre}>
                      {o.nombre}: <b>{o.valor}</b>
                    </span>
                  ))}
                </div>
              )}
              <details style={{ margin: "-4px 0 16px" }}>
                <summary className="gg-gris" style={{ fontSize: 12, cursor: "pointer" }}>
                  Ver respuesta de DinoRANK
                </summary>
                <pre className="kr-crudo">{r.crudo}</pre>
              </details>
            </>
          )}
        </div>
      )}

              <div className="kr-pestanas" role="tablist">
                {(
                  [
                    ...(r && hayR
                      ? ([
                          ["ficha", "Ficha"],
                    ["ideas", `Ideas (${cuentaIdeas(r)})`],
                    ...(r.semilla.tendencia ? [["tendencia", "Búsquedas por mes"]] : []),
                    ...(r.serp.length ? [["serp", "Quién sale en Google"]] : []),
                        ] as [Pestana, string][])
                      : []),
                    ["oportunidades", "Oportunidades"],
                    ["canibal", "Canibalizaciones"],
                    ["fichas", `Mis fichas (${fichas.length})`],
                    ["lista", `Mi lista (${lista.length})`],
                  ] as [Pestana, string][]
                ).map(([k, nombre]) => (
                  <button key={k} role="tab" aria-selected={pestana === k} className={pestana === k ? "on" : ""} onClick={() => setPestana(k)}>
                    {nombre}
                  </button>
                ))}
              </div>
              {/* La ficha se queda montada aunque no se vea, para no perder lo marcado */}
              {r && hayR && (
              <div hidden={pestana !== "ficha"}>
                <PanelFicha
                  key={`${r.pais}:${r.palabra}:${abierta?.n ?? 0}`}
                  r={r}
                  posiciones={busqueda!.posiciones}
                  guardada={abierta?.ficha.keyword === r.palabra && abierta.ficha.pais === r.pais ? abierta.ficha : fichas.find((f) => f.keyword === r.palabra && f.pais === r.pais)}
                  onGuardar={guardarFicha}
                  hoja={inicio?.hoja}
                  onHoja={(h) => inicio && setInicio({ ...inicio, hoja: h })}
                />
              </div>
              )}
              {pestana === "ideas" && r && hayR && (
                <>
                  <TablaIdeas r={r} posiciones={busqueda!.posiciones} enLista={enLista} onLista={alternarLista} onInvestigar={(p) => buscar(p, r.pais)} />
                  {!r.listas.length && <div className="gg-aviso">DinoRANK no ha devuelto palabras relacionadas para esta búsqueda. Prueba con una más general.</div>}
                </>
              )}
              {pestana === "tendencia" && s?.tendencia && (
                <div className="gg-panel">
                  <h2>
                    Búsquedas por mes <Fuente>DinoRANK · Keyword research (últimos 12 meses)</Fuente>
                  </h2>
                  <Tendencia meses={s.tendencia} />
                </div>
              )}
              {pestana === "serp" && r && hayR && !!r.serp.length && (
                <div className="gg-panel">
                  <h2>
                    Quién sale en Google <Fuente>DinoRANK · resultados de Google España de la búsqueda</Fuente>
                  </h2>
                  {s?.dificultadDetalle && <p className="gg-periodo">{s.dificultadDetalle}.</p>}
                  <div className="gg-tabla-wrap">
                    <table className="gg-tabla">
                      <thead>
                        <tr>
                          <th className="n">#</th>
                          <th>Página</th>
                        </tr>
                      </thead>
                      <tbody>
                        {r.serp.map((x, i) => (
                          <tr key={i}>
                            <td className="n">{x.posicion ?? i + 1}</td>
                            <td>
                              <b>{x.dominio}</b>
                              {x.titulo && <div style={{ fontSize: 12 }}>{x.titulo}</div>}
                              <div className="gg-url">
                                <a href={x.url} target="_blank" rel="noreferrer">
                                  {x.url.replace(/^https?:\/\/(www\.)?/, "")}
                                </a>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
              {pestana === "oportunidades" && <Oportunidades onInvestigar={(p) => buscar(p, "es")} />}
              {pestana === "canibal" && <Canibalizaciones onInvestigar={(p) => buscar(p, "es")} />}
              {pestana === "fichas" && (fichas.length ? fichasGuardadas : <p className="gg-gris kr-vacio">Todavía no hay fichas guardadas.</p>)}
              {pestana === "lista" && (lista.length ? miLista : <p className="gg-gris kr-vacio">Mi lista está vacía: pulsa la estrella de una palabra para añadirla.</p>)}


    </div>
  );
}
