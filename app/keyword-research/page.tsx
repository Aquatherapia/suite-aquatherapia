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
type ResultadoTfidf = { palabra: string; columnas: string[]; terminos: Termino[]; conNuestra?: boolean; sinReconocer?: string; crudo: string };
type FilaSC = { palabra: string; clics?: number; impresiones?: number; posicion?: number; ctr?: number; url?: string };
type ResultadoSC = { url: string; desde: string; hasta: string; filas: FilaSC[]; sinReconocer?: string; crudo: string };
type Canibalizacion = { palabra: string; dominio: string; urls: { url: string; clics?: number; impresiones?: number; posicion?: number; dispositivos?: string[] }[] };
type Posicion = { pos: number | null; dominio: string; negocio: string; url?: string };
type EnHistorial = { palabra: string; pais: string; fecha: string; volumen?: number; ideas: number };
type NegocioLista = "tienda" | "aquatherapia" | "";
type EnLista = { palabra: string; volumen?: number; dificultad?: number; cpc?: number; negocio?: NegocioLista; nota?: string; desde?: string; fecha: string };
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

  useEffect(() => {
    setPestana("todas");
    setCuantas(50);
  }, [r.palabra, r.pais]);

  const todas = useMemo(() => {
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

  const hay = (k: keyof Idea) => todas.some((i) => i[k] !== undefined);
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
}: {
  r: ResultadoKR;
  posiciones: Record<string, Posicion[]>;
  guardada?: Ficha;
  onGuardar: (f: Ficha) => Promise<void>;
}) {
  const ideas = useMemo(() => ideasUnicas(r), [r]);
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
  const relIdeas: Relacionada[] = ideas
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
      <div className="gg-botones" style={{ marginTop: 14 }}>
        <button className="kr-peq" onClick={copiar}>Copiar para Google Sheets</button>
        <button className="gg-sec kr-peq" onClick={() => descargarCsv(`ficha-${normalizar(r.palabra).replace(/ /g, "-")}.csv`, filas())}>
          Descargar CSV
        </button>
        <button className="gg-sec kr-peq" onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando…" : guardada ? "Guardar cambios" : "Guardar ficha"}
        </button>
      </div>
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

function MiLista({ lista, onCambiar }: { lista: EnLista[]; onCambiar: (l: EnLista[]) => void }) {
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
              ["Palabra clave", "Búsquedas/mes", "Dificultad", "CPC (€)", "Negocio", "Nota", "Sale de", "Añadida"],
              ...filas.map((x) => [x.palabra, x.volumen, x.dificultad, x.cpc, x.negocio ? NEGOCIO_CORTO[x.negocio] : "", x.nota, x.desde, x.fecha]),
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
                  <button className="kr-icono" onClick={() => onCambiar(lista.filter((y) => y.palabra !== x.palabra))} title="Quitar" aria-label="Quitar">
                    ✕
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="gg-panel-nota">Se guarda en la Suite y la ve cualquiera que entre.</p>
    </div>
  );
}

type Pestana = "ficha" | "ideas" | "tendencia" | "serp" | "fichas" | "lista";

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
          {d === undefined ? "No hay datos para saber lo difícil que es" : `Dificultad ${NIVEL[nivel(d)].toLowerCase()} para posicionar «${r.palabra}»`} <Fuente>{fuenteNota}</Fuente>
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
  const [inicio, setInicio] = useState<{ configurado: boolean; paises: string[]; historial: EnHistorial[]; lista: EnLista[]; fichas: Ficha[]; diasCopia: number } | null>(null);
  const [fichas, setFichas] = useState<Ficha[]>([]);
  const [abierta, setAbierta] = useState<{ ficha: Ficha; n: number } | null>(null);
  const [palabra, setPalabra] = useState("");
  const [pais, setPais] = useState("es");
  const [busqueda, setBusqueda] = useState<Busqueda | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [lista, setLista] = useState<EnLista[]>([]);
  const [errorLista, setErrorLista] = useState("");
  const [pestana, setPestana] = useState<Pestana>("ficha");

  useEffect(() => {
    fetch("/api/keyword-research")
      .then((r) => r.json())
      .then((d) => {
        setInicio(d);
        setLista(d.lista ?? []);
        setFichas(d.fichas ?? []);
      })
      .catch(() => setError("No se pudo cargar el panel"));
  }, []);

  async function buscar(p = palabra, pa = pais, forzar = false, ficha?: Ficha) {
    setAbierta(ficha ? { ficha, n: Date.now() } : null);
    setPestana((x) => (x === "fichas" || x === "lista" ? "ficha" : x));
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
      { palabra: i.palabra, volumen: i.volumen, dificultad: i.dificultad, cpc: i.cpc, negocio: "", desde: busqueda?.resultado.palabra, fecha: new Date().toISOString().slice(0, 10) },
      ...lista,
    ]);
  }

  const r = busqueda?.resultado;
  const s = r?.semilla;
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
  const miLista = <MiLista lista={lista} onCambiar={guardarLista} />;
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
              <div className="kr-pestanas" role="tablist">
                {(
                  [
                    ["ficha", "Ficha"],
                    ["ideas", `Ideas (${new Set(r.listas.flatMap((l) => l.ideas.map((i) => normalizar(i.palabra)))).size})`],
                    ...(s!.tendencia ? [["tendencia", "Búsquedas por mes"]] : []),
                    ...(r.serp.length ? [["serp", "Quién sale en Google"]] : []),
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
              <div hidden={pestana !== "ficha"}>
                <PanelFicha
                  key={`${r.pais}:${r.palabra}:${abierta?.n ?? 0}`}
                  r={r}
                  posiciones={busqueda!.posiciones}
                  guardada={abierta?.ficha.keyword === r.palabra && abierta.ficha.pais === r.pais ? abierta.ficha : fichas.find((f) => f.keyword === r.palabra && f.pais === r.pais)}
                  onGuardar={guardarFicha}
                />
              </div>
              {pestana === "ideas" && (
                <>
                  <TablaIdeas r={r} posiciones={busqueda!.posiciones} enLista={enLista} onLista={alternarLista} onInvestigar={(p) => buscar(p, r.pais)} />
                  {!r.listas.length && <div className="gg-aviso">DinoRANK no ha devuelto palabras relacionadas para esta búsqueda. Prueba con una más general.</div>}
                </>
              )}
              {pestana === "tendencia" && s!.tendencia && (
                <div className="gg-panel">
                  <h2>
                    Búsquedas por mes <Fuente>DinoRANK · Keyword research (últimos 12 meses)</Fuente>
                  </h2>
                  <Tendencia meses={s!.tendencia} />
                </div>
              )}
              {pestana === "serp" && !!r.serp.length && (
                <div className="gg-panel">
                  <h2>
                    Quién sale en Google <Fuente>DinoRANK · resultados de Google España de la búsqueda</Fuente>
                  </h2>
                  {s!.dificultadDetalle && <p className="gg-periodo">{s!.dificultadDetalle}.</p>}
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
              {pestana === "fichas" && (fichas.length ? fichasGuardadas : <p className="gg-gris kr-vacio">Todavía no hay fichas guardadas.</p>)}
              {pestana === "lista" && miLista}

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

      {(!r || r.sinReconocer) && (
        <>
          {fichasGuardadas}
          {miLista}
        </>
      )}
    </div>
  );
}
