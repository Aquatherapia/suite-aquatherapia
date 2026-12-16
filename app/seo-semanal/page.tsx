"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AvisoConexion, Cambio, fechaCorta, Formato, formatear, Negocio, NOMBRE, Segmentos, useEstadoGoogle } from "../_google/ui";

type Par = { actual: number | null; anterior: number | null };
type Bloque<T> = { ok: true; datos: T } | { ok: false; error: string; falta?: boolean };
type FilaPalabra = { palabra: string; posicion: Par; clics: Par; impresiones: Par };
type Movida = { palabra: string; actual: number; anterior: number; clics: number; impresiones: number };
type Posiciones = {
  clics: Par;
  impresiones: Par;
  posicionMedia: Par;
  seguidas: FilaPalabra[];
  top: FilaPalabra[];
  suben: Movida[];
  bajan: Movida[];
};
type Web = {
  sesiones: Par;
  usuarios: Par;
  eventosClave: Par;
  ingresos: Par | null;
  llamadasWeb: Par;
  whatsappWeb: Par;
  eventos: { evento: string; tipo: string; actual: number; anterior: number }[];
};
type Ficha = { llamadas: Par; whatsapp: Par; clicsWeb: Par; comoLlegar: Par };
type FilaDino = { palabra: string; grupo?: string; url?: string; actual: number | null; anterior: number | null; volumen?: number };
type Dino = {
  dominio: string;
  fecha?: string;
  fechaAnterior?: string;
  origenAnterior?: "copia" | "dinorank";
  palabras: FilaDino[];
  sinReconocer?: string;
};
type DatosNegocio = {
  negocio: Negocio;
  nombre: string;
  palabras: string[];
  posiciones: Bloque<Posiciones>;
  web: Bloque<Web>;
  ficha: Bloque<Ficha>;
  dinorank: Bloque<Dino> | null;
};
type Respuesta = {
  periodo: { actual: { inicio: string; fin: string }; anterior: { inicio: string; fin: string } };
  dinorank: { configurado: boolean; fin: string; finAnterior: string };
  minImpresiones: number;
  negocios: DatosNegocio[];
};

type Vista = "los-dos" | Negocio;

function Kpi({ nombre, par, formato = "num", mejorSiBaja, nota }: { nombre: string; par: Par; formato?: Formato; mejorSiBaja?: boolean; nota?: string }) {
  return (
    <div className="gg-kpi">
      <div className="gg-kpi-nombre">
        {nombre}
        {nota && (
          <span className="gg-info" title={nota}>
            ⓘ
          </span>
        )}
      </div>
      <div className="gg-kpi-valor">{formatear(par.actual, formato)}</div>
      <Cambio actual={par.actual} anterior={par.anterior} formato={formato} mejorSiBaja={mejorSiBaja} />
    </div>
  );
}

/** Cambio de posición: subir es bueno (el número baja). */
function Puesto({ par }: { par: Par }) {
  if (par.actual === null && par.anterior === null) return <span className="gg-gris">—</span>;
  if (par.actual === null) return <span className="gg-gris">— (antes {formatear(par.anterior, "pos")})</span>;
  if (par.anterior === null)
    return (
      <>
        {formatear(par.actual, "pos")} <span className="gg-gris">(nueva)</span>
      </>
    );
  const dif = Math.round((par.anterior - par.actual) * 10) / 10;
  return (
    <>
      {formatear(par.actual, "pos")}{" "}
      {Math.abs(dif) < 0.1 ? (
        <span className="gg-gris">=</span>
      ) : (
        <span className={dif > 0 ? "gg-sube" : "gg-baja"} style={{ fontWeight: 600 }}>
          {dif > 0 ? "▲" : "▼"} {Math.abs(dif).toLocaleString("es-ES", { maximumFractionDigits: 1 })}
        </span>
      )}
    </>
  );
}

function AvisoError({ b }: { b: { ok: false; error: string; falta?: boolean } }) {
  return (
    <div className="gg-aviso gg-aviso-error" style={{ marginBottom: 12 }}>
      {b.error}
      {b.falta && (
        <>
          {" "}
          <a href="/conexion-google">Ir a Conexión con Google</a>
        </>
      )}
    </div>
  );
}

function TablaPalabras({ filas, min }: { filas: FilaPalabra[]; min: number }) {
  return (
    <div className="gg-tabla-wrap">
      <table className="gg-tabla">
        <thead>
          <tr>
            <th>Búsqueda</th>
            <th className="n">Posición</th>
            <th className="n">Clics</th>
            <th className="n">Impresiones</th>
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.palabra}>
              <td>{f.palabra}</td>
              <td className="n" title={(f.impresiones.actual ?? 0) < min ? `Menos de ${min} impresiones esta semana: la posición no es fiable` : ""}>
                <Puesto par={f.posicion} />
              </td>
              <td className="n">
                {formatear(f.clics.actual, "num")} <span className="gg-gris">({formatear(f.clics.anterior, "num")})</span>
              </td>
              <td className="n">
                {formatear(f.impresiones.actual, "num")} <span className="gg-gris">({formatear(f.impresiones.anterior, "num")})</span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EditorPalabras({ negocio, palabras, onGuardado }: { negocio: Negocio; palabras: string[]; onGuardado: () => void }) {
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState(palabras.join("\n"));
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setTexto(palabras.join("\n")), [palabras]);
  if (!abierto)
    return (
      <button className="gg-sec" style={{ width: "auto", marginTop: 10, padding: "7px 12px", fontSize: 13 }} onClick={() => setAbierto(true)}>
        Cambiar palabras clave
      </button>
    );
  async function guardar() {
    setGuardando(true);
    setError("");
    try {
      const r = await fetch("/api/google/seo-semanal", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ negocio, palabras: texto.split("\n") }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || "No se pudo guardar");
      setAbierto(false);
      onGuardado();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar");
    } finally {
      setGuardando(false);
    }
  }
  return (
    <div style={{ marginTop: 12 }}>
      <p className="gg-panel-nota" style={{ marginTop: 0 }}>
        Una búsqueda por línea, tal como la escribe la gente en Google (da igual con o sin acentos). Máximo 40.
      </p>
      <textarea rows={8} value={texto} onChange={(e) => setTexto(e.target.value)} />
      {error && <div className="gg-aviso gg-aviso-error">{error}</div>}
      <div className="gg-botones">
        <button onClick={guardar} disabled={guardando}>
          {guardando ? "Guardando…" : "Guardar"}
        </button>
        <button className="gg-sec" onClick={() => (setAbierto(false), setTexto(palabras.join("\n")))}>
          Cancelar
        </button>
      </div>
    </div>
  );
}

function TablaDino({ filas }: { filas: FilaDino[] }) {
  const conVolumen = filas.some((x) => x.volumen);
  return (
    <div className="gg-tabla-wrap">
      <table className="gg-tabla">
        <thead>
          <tr>
            <th>Palabra clave</th>
            <th className="n">Posición</th>
            <th className="n">Antes</th>
            {conVolumen && <th className="n">Búsquedas/mes</th>}
          </tr>
        </thead>
        <tbody>
          {filas.map((x) => (
            <tr key={x.palabra}>
              <td>
                {x.palabra}
                {x.url && <div className="gg-gris" style={{ fontSize: 11 }}>{x.url.replace(/^https?:\/\/(www\.)?[^/]+/, "") || "/"}</div>}
              </td>
              <td className="n">
                <Puesto par={{ actual: x.actual, anterior: x.anterior }} />
              </td>
              <td className="n gg-gris">{x.anterior === null ? "+100" : formatear(x.anterior, "pos")}</td>
              {conVolumen && <td className="n">{formatear(x.volumen ?? null, "num")}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PanelDinorank({ b }: { b: Bloque<Dino> }) {
  const [todas, setTodas] = useState(false);
  if (!b.ok)
    return (
      <div className="gg-panel">
        <h2>Posiciones en DinoRANK</h2>
        <AvisoError b={b} />
      </div>
    );
  const d = b.datos;
  if (d.sinReconocer)
    return (
      <div className="gg-panel">
        <h2>Posiciones en DinoRANK</h2>
        <div className="gg-aviso gg-aviso-error">
          DinoRANK ha respondido, pero la Suite no reconoce el formato de los datos de {d.dominio}. Hay que ajustar la lectura con esta muestra:
        </div>
        <pre style={{ fontSize: 11, whiteSpace: "pre-wrap", wordBreak: "break-all", maxHeight: 360, overflow: "auto", background: "var(--bg)", padding: 10, borderRadius: 8 }}>
          {d.sinReconocer}
        </pre>
      </div>
    );
  const p = d.palabras;
  const enTop = (n: number) => p.filter((x) => x.actual !== null && x.actual <= n).length;
  const enTopAnt = (n: number) => p.filter((x) => x.anterior !== null && x.anterior <= n).length;
  const suben = p.filter((x) => x.actual !== null && (x.anterior === null || x.actual < x.anterior)).length;
  const bajan = p.filter((x) => x.anterior !== null && (x.actual === null || x.actual > x.anterior)).length;
  const visibles = todas ? p : p.slice(0, 25);
  // Por grupo de DinoRANK (en la tienda, la marca); los grupos con más palabras en el top 10, primero
  const mapa = new Map<string, FilaDino[]>();
  for (const x of p) {
    const g = x.grupo ?? "Sin grupo";
    mapa.set(g, [...(mapa.get(g) ?? []), x]);
  }
  const grupos = [...mapa.entries()].sort((a, b) => {
    if (a[0] === "Sin grupo") return 1;
    if (b[0] === "Sin grupo") return -1;
    const t = (l: FilaDino[]) => l.filter((x) => x.actual !== null && x.actual <= 10).length;
    return t(b[1]) - t(a[1]) || a[0].localeCompare(b[0]);
  });
  return (
    <div className="gg-panel">
      <h2>Posiciones en DinoRANK</h2>
      <div className="gg-kpis" style={{ marginBottom: 12 }}>
        <Kpi nombre="En el top 3" par={{ actual: enTop(3), anterior: enTopAnt(3) }} />
        <Kpi nombre="En el top 10" par={{ actual: enTop(10), anterior: enTopAnt(10) }} />
        <div className="gg-kpi">
          <div className="gg-kpi-nombre">Movimiento</div>
          <div className="gg-kpi-valor" style={{ fontSize: 20 }}>
            <span className="gg-sube">▲ {suben}</span> <span className="gg-baja">▼ {bajan}</span>
          </div>
          <span className="gg-kpi-cambio">de {p.length} palabras seguidas</span>
        </div>
      </div>
      {grupos.length > 1 ? (
        grupos.map(([g, filas]) => {
          const top10 = filas.filter((x) => x.actual !== null && x.actual <= 10).length;
          const sub = filas.filter((x) => x.actual !== null && (x.anterior === null || x.actual < x.anterior)).length;
          const baj = filas.filter((x) => x.anterior !== null && (x.actual === null || x.actual > x.anterior)).length;
          return (
            <details key={g} className="gg-grupo">
              <summary>
                <b>{g}</b>
                <span className="gg-gris">
                  {" "}
                  · {filas.length} palabras · {top10} en el top 10
                </span>
                {sub > 0 && <span className="gg-sube"> · ▲ {sub}</span>}
                {baj > 0 && <span className="gg-baja"> · ▼ {baj}</span>}
              </summary>
              <TablaDino filas={filas} />
            </details>
          );
        })
      ) : (
        <>
          <TablaDino filas={visibles} />
          {p.length > 25 && (
            <button className="gg-sec" style={{ width: "auto", marginTop: 10, padding: "7px 12px", fontSize: 13 }} onClick={() => setTodas(!todas)}>
              {todas ? "Ver solo las 25 primeras" : `Ver las ${p.length}`}
            </button>
          )}
        </>
      )}
      <p className="gg-panel-nota">
        Posición exacta que mide DinoRANK cada día en Google España ({d.dominio}){d.fecha ? `, a ${fechaCorta(d.fecha)}` : ""}
        {d.fechaAnterior ? `, frente al ${fechaCorta(d.fechaAnterior)}` : ""}. «—» o «+100»: fuera de las 100 primeras.
        {d.origenAnterior === "dinorank" &&
          " DinoRANK solo da hoy, ayer y el mismo día de meses anteriores: la Suite guarda una copia cada día y, en cuanto tenga la de hace una semana, compara con esa."}
      </p>
    </div>
  );
}

function SeccionNegocio({ d, min, onGuardado }: { d: DatosNegocio; min: number; onGuardado: () => void }) {
  const pos = d.posiciones;
  const web = d.web;
  const ficha = d.ficha;
  return (
    <section style={{ marginBottom: 28 }}>
      <h2 style={{ fontFamily: "var(--titulos)", fontSize: 20, margin: "0 0 12px" }}>{d.nombre}</h2>

      {/* Contactos: lo que más importa */}
      <h3 className="gg-sub">Llamadas y WhatsApp</h3>
      {!ficha.ok && <AvisoError b={ficha} />}
      {!web.ok && !(!ficha.ok && ficha.error === web.error) && <AvisoError b={web} />}
      <div className="gg-kpis">
        {ficha.ok && (
          <>
            <Kpi nombre="Llamadas desde la ficha" par={ficha.datos.llamadas} nota="Clics en «Llamar» de la ficha de Google (Búsqueda y Maps)" />
            <Kpi nombre="WhatsApp desde la ficha" par={ficha.datos.whatsapp} nota="Clics en el botón de mensajes de la ficha (WhatsApp, si está puesto)" />
          </>
        )}
        {web.ok && (
          <>
            <Kpi nombre="Llamadas desde la web" par={web.datos.llamadasWeb} nota="Eventos de GA4 de clic en el teléfono (ver la lista abajo)" />
            <Kpi nombre="WhatsApp desde la web" par={web.datos.whatsappWeb} nota="Eventos de GA4 de clic en WhatsApp (ver la lista abajo)" />
          </>
        )}
        {ficha.ok && (
          <>
            <Kpi nombre="Clics a la web desde la ficha" par={ficha.datos.clicsWeb} />
            <Kpi nombre="Cómo llegar" par={ficha.datos.comoLlegar} />
          </>
        )}
      </div>
      {web.ok && web.datos.eventos.length === 0 && (
        <p className="gg-panel-nota" style={{ marginTop: -6, marginBottom: 14 }}>
          En Analytics no hay ningún evento de llamada ni de WhatsApp en estas dos semanas: la web no los está midiendo.
        </p>
      )}

      {/* Visitas orgánicas */}
      <h3 className="gg-sub">Visitas desde Google (orgánico)</h3>
      {!pos.ok && !(!web.ok && web.error === pos.error) && !(!ficha.ok && ficha.error === pos.error) && <AvisoError b={pos} />}
      <div className="gg-kpis">
        {pos.ok && (
          <>
            <Kpi nombre="Clics en Google" par={pos.datos.clics} nota="Search Console: clics desde los resultados de búsqueda" />
            <Kpi nombre="Impresiones" par={pos.datos.impresiones} />
            <Kpi nombre="Posición media" par={pos.datos.posicionMedia} formato="pos" mejorSiBaja nota={`Con menos de ${min} impresiones no se muestra: no es una señal fiable.`} />
          </>
        )}
        {web.ok && (
          <>
            <Kpi nombre="Sesiones orgánicas" par={web.datos.sesiones} nota="Analytics: sesiones del canal «Organic Search»" />
            <Kpi nombre="Eventos clave orgánicos" par={web.datos.eventosClave} nota="Lo que esté marcado como evento clave en GA4, solo del tráfico orgánico" />
            {web.datos.ingresos && <Kpi nombre="Ingresos orgánicos" par={web.datos.ingresos} formato="eur" />}
          </>
        )}
      </div>

      {/* Posiciones */}
      {d.dinorank && <PanelDinorank b={d.dinorank} />}
      {pos.ok && (
        <>
          <div className="gg-panel">
            <h2>Palabras clave que seguimos (Search Console)</h2>
            <TablaPalabras filas={pos.datos.seguidas} min={min} />
            <p className="gg-panel-nota">
              Posición media en Google según Search Console; entre paréntesis, la semana anterior. La posición solo sale con {min} impresiones o más en la
              semana: por debajo no es una señal. «—» quiere decir pocas impresiones o que no ha salido.
            </p>
            <EditorPalabras negocio={d.negocio} palabras={d.palabras} onGuardado={onGuardado} />
          </div>

          {(pos.datos.suben.length > 0 || pos.datos.bajan.length > 0) && (
            <div className="gg-panel">
              <h2>Las que más se mueven</h2>
              <div className="gg-dos">
                {[
                  { t: "Suben", l: pos.datos.suben },
                  { t: "Bajan", l: pos.datos.bajan },
                ].map(({ t, l }) => (
                  <div key={t}>
                    <h3 className="gg-sub" style={{ marginTop: 0 }}>
                      {t}
                    </h3>
                    {l.length === 0 ? (
                      <p className="gg-gris" style={{ fontSize: 13 }}>
                        Ninguna.
                      </p>
                    ) : (
                      <table className="gg-tabla">
                        <tbody>
                          {l.map((m) => (
                            <tr key={m.palabra}>
                              <td>{m.palabra}</td>
                              <td className="n">
                                {formatear(m.anterior, "pos")} → <b>{formatear(m.actual, "pos")}</b>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </div>
                ))}
              </div>
              <p className="gg-panel-nota">Solo búsquedas con {min} impresiones o más las dos semanas y un cambio de medio puesto o más.</p>
            </div>
          )}

          <div className="gg-panel">
            <h2>Búsquedas que más clics traen</h2>
            <TablaPalabras filas={pos.datos.top} min={min} />
          </div>
        </>
      )}

      {web.ok && web.datos.eventos.length > 0 && (
        <div className="gg-panel">
          <h2>Eventos de la web contados como llamada o WhatsApp</h2>
          <table className="gg-tabla">
            <thead>
              <tr>
                <th>Evento de Analytics</th>
                <th className="n">Esta semana</th>
                <th className="n">Anterior</th>
              </tr>
            </thead>
            <tbody>
              {web.datos.eventos.map((e) => (
                <tr key={e.evento}>
                  <td>
                    {e.evento} <span className="gg-gris">· {e.tipo === "whatsapp" ? "WhatsApp" : "llamada"}</span>
                  </td>
                  <td className="n">{formatear(e.actual, "num")}</td>
                  <td className="n">{formatear(e.anterior, "num")}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="gg-panel-nota">Se cuentan los eventos cuyo nombre lleva «whatsapp», «llamada», «teléfono», «phone» o «call».</p>
        </div>
      )}
    </section>
  );
}

export default function SeoSemanalPage() {
  const { estado } = useEstadoGoogle();
  const [vista, setVista] = useState<Vista>("los-dos");
  const [atras, setAtras] = useState(0);
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [recarga, setRecarga] = useState(0);

  useEffect(() => {
    try {
      const v = localStorage.getItem("seo-vista") as Vista | null;
      if (v && ["los-dos", "tienda", "aquatherapia"].includes(v)) setVista(v);
    } catch {}
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem("seo-vista", vista);
    } catch {}
  }, [vista]);

  useEffect(() => {
    if (!estado?.conectado) return;
    let vivo = true;
    setCargando(true);
    setError("");
    fetch(`/api/google/seo-semanal?semanas=${atras}`)
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || "Error al cargar los datos");
        if (vivo) setDatos(d);
      })
      .catch((e) => vivo && (setError(e.message), setDatos(null)))
      .finally(() => vivo && setCargando(false));
    return () => {
      vivo = false;
    };
  }, [estado?.conectado, atras, recarga]);

  const visibles = datos?.negocios.filter((n) => vista === "los-dos" || n.negocio === vista) ?? [];

  return (
    <div className="wrap">
      <Link href="/" className="volver-link">
        ← Volver
      </Link>
      <header>
        <h1>Panel SEO semanal</h1>
        <p className="subtitle">Posiciones en Google, visitas orgánicas y llamadas y WhatsApp de los dos negocios: esta semana frente a la anterior.</p>
      </header>

      <div className="gg-barra">
        <Segmentos<Vista>
          opciones={[
            { valor: "los-dos", nombre: "Los dos" },
            { valor: "tienda", nombre: "La Tienda de Cosméticos" },
            { valor: "aquatherapia", nombre: "Aquatherapia" },
          ]}
          valor={vista}
          onChange={setVista}
        />
        <div className="gg-botones">
          <button className="gg-sec" style={{ padding: "7px 12px", fontSize: 13 }} onClick={() => setAtras(atras + 1)} disabled={atras >= 12 || cargando}>
            ← Semana anterior
          </button>
          <button className="gg-sec" style={{ padding: "7px 12px", fontSize: 13 }} onClick={() => setAtras(Math.max(0, atras - 1))} disabled={atras === 0 || cargando}>
            Siguiente →
          </button>
        </div>
      </div>

      <AvisoConexion estado={estado} />
      {error && <div className="gg-aviso gg-aviso-error">{error}</div>}

      {cargando && !datos && (
        <p className="gg-gris" style={{ fontSize: 14 }}>
          <span className="spinner spinner-dark" /> Cargando la semana…
        </p>
      )}

      {datos && (
        <div style={{ opacity: cargando ? 0.5 : 1, transition: "opacity .15s" }}>
          <p className="gg-periodo" style={{ margin: "0 0 16px" }}>
            Semana del {fechaCorta(datos.periodo.actual.inicio)} al {fechaCorta(datos.periodo.actual.fin)}, comparada con la del{" "}
            {fechaCorta(datos.periodo.anterior.inicio)} al {fechaCorta(datos.periodo.anterior.fin)}. Termina hace {3 + atras * 7} días porque Google tarda
            en cerrar las cifras de Search Console y de la ficha. Para medir el efecto de un cambio, mejor 28 días en{" "}
            <a href="/datos-google">Datos de Google</a>.
          </p>
          {!datos.dinorank.configurado && (
            <div className="gg-aviso" style={{ marginBottom: 16 }}>
              Las posiciones de DinoRANK salen cuando se añada su clave en Vercel como <code>DINORANK_API_KEY</code> (DinoRANK › Perfil › API).
            </div>
          )}
          {visibles.map((n) => (
            <SeccionNegocio key={n.negocio} d={n} min={datos.minImpresiones} onGuardado={() => setRecarga((x) => x + 1)} />
          ))}
        </div>
      )}
    </div>
  );
}
