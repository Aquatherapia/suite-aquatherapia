"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { formatear, Segmentos } from "../_google/ui";
import "./kr.css";

// ── Tipos (los mismos que devuelve /api/keyword-research) ──
type Mes = { mes: string; valor: number };
type Idea = { palabra: string; volumen?: number; dificultad?: number; cpc?: number; competencia?: number | string; intencion?: string; tendencia?: Mes[] };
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
type ResultadoTfidf = { palabra: string; columnas: string[]; terminos: Termino[]; sinReconocer?: string; crudo: string };
type Posicion = { pos: number | null; dominio: string; negocio: string; url?: string };
type EnHistorial = { palabra: string; pais: string; fecha: string; volumen?: number; ideas: number };
type NegocioLista = "tienda" | "aquatherapia" | "";
type EnLista = { palabra: string; volumen?: number; dificultad?: number; cpc?: number; negocio?: NegocioLista; nota?: string; desde?: string; fecha: string };
type Busqueda = { resultado: ResultadoKR; fecha: string; desdeCopia: boolean; posiciones: Record<string, Posicion[]> };

const PAIS_NOMBRE: Record<string, string> = { es: "España", mx: "México", pt: "Portugal", fr: "Francia", it: "Italia", de: "Alemania", gb: "Reino Unido", us: "EE. UU." };
const NEGOCIO_CORTO: Record<string, string> = { tienda: "Tienda", aquatherapia: "Aquatherapia" };

const normalizar = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9ñ]+/g, " ")
    .trim();

const fechaHora = (iso: string) => new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Dificultad({ v }: { v?: number }) {
  if (v === undefined) return <span className="gg-gris">—</span>;
  const clase = v < 30 ? "kr-dif-facil" : v < 60 ? "kr-dif-media" : "kr-dif-dificil";
  return (
    <span className={`kr-dif ${clase}`} title={v < 30 ? "Fácil" : v < 60 ? "Media" : "Difícil"}>
      {formatear(v, "dec")}
    </span>
  );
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

type Orden = { campo: "palabra" | "volumen" | "dificultad" | "cpc"; desc: boolean };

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
  const [orden, setOrden] = useState<Orden>({ campo: "volumen", desc: true });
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
        (dmax === Infinity || (i.dificultad !== undefined && i.dificultad <= dmax)) &&
        (!sinNosotros || !(posiciones[normalizar(i.palabra)] ?? []).some((p) => p.pos !== null && p.pos <= 10))
    );
    const val = (i: Idea) => (orden.campo === "palabra" ? i.palabra : i[orden.campo]);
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
  const col = { volumen: hay("volumen"), dificultad: hay("dificultad"), cpc: hay("cpc"), competencia: hay("competencia"), intencion: hay("intencion") };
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
        i.dificultad,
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
      <h2>Ideas de palabras clave</h2>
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
        {col.dificultad && <input type="number" min={0} max={100} placeholder="Dific. máx." value={difMax} onChange={(e) => setDifMax(e.target.value)} />}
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
              {col.competencia && <th className="n kr-sec">Competencia</th>}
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
                      <Dificultad v={i.dificultad} />
                    </td>
                  )}
                  {col.cpc && <td className="n kr-sec">{eur(i.cpc)}</td>}
                  {col.competencia && <td className="n kr-sec">{comp(i.competencia)}</td>}
                  {col.intencion && <td className="kr-sec">{i.intencion ?? "—"}</td>}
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
        Pulsa una palabra para investigarla y la estrella para guardarla en Mi lista. {conNosotros && "«Nosotros» es nuestra posición en las palabras que seguimos en DinoRANK."}
      </p>
    </div>
  );
}

function PanelTfidf({ palabra, pais }: { palabra: string; pais: string }) {
  const [datos, setDatos] = useState<{ tfidf: ResultadoTfidf; fecha: string; desdeCopia: boolean } | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    setDatos(null);
    setError("");
  }, [palabra, pais]);

  async function pedir(forzar = false) {
    setCargando(true);
    setError("");
    try {
      const r = await fetch("/api/keyword-research", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "tfidf", palabra, pais, forzar }) });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "No se pudo hacer el análisis");
      setDatos(d);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo hacer el análisis");
    } finally {
      setCargando(false);
    }
  }

  const t = datos?.tfidf;
  return (
    <div className="gg-panel">
      <h2>Términos para el texto (TF-IDF)</h2>
      {!datos && (
        <>
          <p className="gg-gris" style={{ fontSize: 13, margin: "0 0 10px" }}>
            Las palabras que usan las páginas que salen arriba en Google para «{palabra}». Sirve para escribir o mejorar la página de esa búsqueda. Gasta una consulta de DinoRANK.
          </p>
          <button className="kr-peq" onClick={() => pedir()} disabled={cargando}>
            {cargando ? "Analizando…" : "Analizar los términos"}
          </button>
        </>
      )}
      {error && <div className="gg-aviso gg-aviso-error" style={{ marginTop: 10 }}>{error}</div>}
      {t && t.sinReconocer && (
        <>
          <div className="gg-aviso gg-aviso-error">DinoRANK ha respondido, pero la Suite no reconoce el formato. Muestra para ajustarlo:</div>
          <pre className="kr-crudo">{t.sinReconocer}</pre>
        </>
      )}
      {t && !t.sinReconocer && (
        <>
          {t.columnas.length ? (
            <div className="gg-tabla-wrap" style={{ maxHeight: 420, overflow: "auto" }}>
              <table className="gg-tabla">
                <thead>
                  <tr>
                    <th>Término</th>
                    {t.columnas.map((c) => (
                      <th key={c} className="n">
                        {c.replace(/_/g, " ")}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {t.terminos.map((x) => (
                    <tr key={x.termino}>
                      <td>{x.termino}</td>
                      {t.columnas.map((c) => (
                        <td key={c} className="n">
                          {x.valores[c] === undefined ? "—" : dec(x.valores[c])}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="kr-nube">
              {t.terminos.map((x) => (
                <span key={x.termino}>{x.termino}</span>
              ))}
            </div>
          )}
          <div className="gg-botones" style={{ marginTop: 10 }}>
            <button
              className="gg-sec kr-peq"
              onClick={() => descargarCsv(`tfidf-${normalizar(palabra).replace(/ /g, "-")}.csv`, [["Término", ...t.columnas], ...t.terminos.map((x) => [x.termino, ...t.columnas.map((c) => x.valores[c])])])}
            >
              Descargar CSV
            </button>
            <span className="gg-periodo">
              {datos!.desdeCopia ? "Copia guardada" : "Consultado"} el {fechaHora(datos!.fecha)}.{" "}
              {datos!.desdeCopia && (
                <button className="kr-enlace" style={{ color: "var(--azul)", fontSize: 12 }} onClick={() => pedir(true)} disabled={cargando}>
                  Actualizar
                </button>
              )}
            </span>
          </div>
          <details style={{ marginTop: 10 }}>
            <summary className="gg-gris" style={{ fontSize: 12, cursor: "pointer" }}>
              Ver respuesta de DinoRANK
            </summary>
            <pre className="kr-crudo">{t.crudo}</pre>
          </details>
        </>
      )}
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

export default function KeywordResearchPage() {
  const [inicio, setInicio] = useState<{ configurado: boolean; paises: string[]; historial: EnHistorial[]; lista: EnLista[]; diasCopia: number } | null>(null);
  const [palabra, setPalabra] = useState("");
  const [pais, setPais] = useState("es");
  const [busqueda, setBusqueda] = useState<Busqueda | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [lista, setLista] = useState<EnLista[]>([]);
  const [errorLista, setErrorLista] = useState("");

  useEffect(() => {
    fetch("/api/keyword-research")
      .then((r) => r.json())
      .then((d) => {
        setInicio(d);
        setLista(d.lista ?? []);
      })
      .catch(() => setError("No se pudo cargar el panel"));
  }, []);

  async function buscar(p = palabra, pa = pais, forzar = false) {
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
  const nuestra = r ? busqueda!.posiciones[normalizar(r.palabra)] : undefined;

  return (
    <div className="wrap">
      <Link href="/" className="volver-link">
        ← Volver
      </Link>
      <header>
        <h1>Keyword research</h1>
        <p className="subtitle">Busca una palabra y DinoRANK te da cuánta gente la busca, lo difícil que es posicionarla y las palabras parecidas. Guarda las buenas en Mi lista.</p>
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
              <div className="gg-kpis">
                <div className="gg-kpi">
                  <div className="gg-kpi-nombre">Búsquedas al mes</div>
                  <div className="gg-kpi-valor">{formatear(s!.volumen ?? null, "num")}</div>
                </div>
                <div className="gg-kpi">
                  <div className="gg-kpi-nombre">Dificultad</div>
                  <div className="gg-kpi-valor">{s!.dificultad === undefined ? "—" : <Dificultad v={s!.dificultad} />}</div>
                  {s!.dificultad !== undefined && <span className="gg-kpi-cambio">{s!.dificultad < 30 ? "fácil" : s!.dificultad < 60 ? "media" : "difícil"}</span>}
                </div>
                <div className="gg-kpi">
                  <div className="gg-kpi-nombre">CPC</div>
                  <div className="gg-kpi-valor">{eur(s!.cpc)}</div>
                </div>
                {s!.competencia !== undefined && (
                  <div className="gg-kpi">
                    <div className="gg-kpi-nombre">Competencia</div>
                    <div className="gg-kpi-valor">{comp(s!.competencia)}</div>
                  </div>
                )}
                {s!.intencion && (
                  <div className="gg-kpi">
                    <div className="gg-kpi-nombre">Intención</div>
                    <div className="gg-kpi-valor" style={{ fontSize: 18 }}>
                      {s!.intencion}
                    </div>
                  </div>
                )}
                {r.pais === "es" && (
                  <div className="gg-kpi">
                    <div className="gg-kpi-nombre">Nosotros</div>
                    <div className="gg-kpi-valor" style={{ fontSize: 18 }}>
                      {nuestra?.length ? <Nosotros p={nuestra} /> : "—"}
                    </div>
                    {!nuestra?.length && <span className="gg-kpi-cambio">no la seguimos en DinoRANK</span>}
                  </div>
                )}
              </div>
              <div className="gg-botones" style={{ margin: "-4px 0 16px" }}>
                <button className="kr-peq" onClick={() => alternarLista(s!)}>
                  {enLista.has(normalizar(r.palabra)) ? "★ En Mi lista" : "☆ Añadir a Mi lista"}
                </button>
              </div>
              {!!r.otros.length && (
                <div className="kr-otros">
                  {r.otros.map((o) => (
                    <span key={o.nombre}>
                      {o.nombre}: <b>{o.valor}</b>
                    </span>
                  ))}
                </div>
              )}
              {s!.tendencia && (
                <div className="gg-panel">
                  <h2>Búsquedas por mes</h2>
                  <Tendencia meses={s!.tendencia} />
                </div>
              )}
              <TablaIdeas r={r} posiciones={busqueda!.posiciones} enLista={enLista} onLista={alternarLista} onInvestigar={(p) => buscar(p, r.pais)} />
              {!r.listas.length && (
                <div className="gg-aviso">DinoRANK no ha devuelto palabras relacionadas para esta búsqueda. Prueba con una más general.</div>
              )}
              {!!r.serp.length && (
                <div className="gg-panel">
                  <h2>Quién sale en Google</h2>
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
              <PanelTfidf palabra={r.palabra} pais={r.pais} />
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

      <MiLista lista={lista} onCambiar={guardarLista} />
    </div>
  );
}
