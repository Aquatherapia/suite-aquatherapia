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
type DatosNegocio = { negocio: Negocio; nombre: string; palabras: string[]; posiciones: Bloque<Posiciones>; web: Bloque<Web>; ficha: Bloque<Ficha> };
type Respuesta = { periodo: { actual: { inicio: string; fin: string }; anterior: { inicio: string; fin: string } }; minImpresiones: number; negocios: DatosNegocio[] };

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
      {!web.ok && <AvisoError b={web} />}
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
      {!pos.ok && <AvisoError b={pos} />}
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
      {pos.ok && (
        <>
          <div className="gg-panel">
            <h2>Palabras clave que seguimos</h2>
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
          {visibles.map((n) => (
            <SeccionNegocio key={n.negocio} d={n} min={datos.minImpresiones} onGuardado={() => setRecarga((x) => x + 1)} />
          ))}
        </div>
      )}
    </div>
  );
}
