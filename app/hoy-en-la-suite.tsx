"use client";

// «Hoy en la Suite»: lo primero de la portada. Solo lo que pide acción hoy (precios, fichas, pedidos,
// novedades, SEO y reseñas), de más a menos urgente. Lo que está bien se resume en una línea.
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { PESO, type RespuestaHoy, type Tarea } from "./hoy/tipos";

const hora = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });

function Fila({ t }: { t: Tarea }) {
  const [abierta, setAbierta] = useState(false);
  const hayLista = !!t.lista?.length;
  return (
    <li className={`hoy-tarea hoy-${t.tono}`}>
      <span className="hoy-marca" aria-hidden="true" />
      <div className="hoy-cuerpo">
        <div className="hoy-linea">
          <span className="hoy-area">{t.area}</span>
          {t.tono === "rojo" && <span className="hoy-urgente">Urgente</span>}
        </div>
        <b className="hoy-titulo">{t.titulo}</b>
        {t.detalle && <p className="hoy-detalle">{t.detalle}</p>}
        {hayLista && (
          <>
            <button type="button" className="hoy-ver" onClick={() => setAbierta(!abierta)} aria-expanded={abierta}>
              {abierta ? "Ocultar detalle" : `Ver detalle (${(t.lista!.length + (t.mas ?? 0)).toLocaleString("es-ES")})`}
            </button>
            {abierta && (
              <ul className="hoy-lista">
                {t.lista!.map((x, i) => <li key={i}>{x}</li>)}
                {!!t.mas && <li className="hoy-mas">y {t.mas.toLocaleString("es-ES")} más</li>}
              </ul>
            )}
          </>
        )}
      </div>
      <Link href={t.href} className="hoy-ir">{t.accion ?? "Abrir"}<span aria-hidden="true">›</span></Link>
    </li>
  );
}

export default function HoyEnLaSuite() {
  const [base, setBase] = useState<RespuestaHoy | null>(null);
  const [google, setGoogle] = useState<RespuestaHoy | null | "cargando">("cargando");
  const [error, setError] = useState("");

  const cargarGoogle = useCallback((refrescar = false) => {
    setGoogle("cargando");
    fetch(`/api/hoy/google${refrescar ? "?refrescar=1" : ""}`, { cache: "no-store" })
      .then(r => r.json())
      .then(v => setGoogle(v?.tareas ? v : {
        generado: new Date().toISOString(), bien: [],
        tareas: [{ id: "google-error", area: "Google", tono: "gris", titulo: "No se pudo mirar Google ahora", detalle: v?.error ?? "Prueba con «Actualizar» en un rato.", href: "/conexion-google", accion: "Conexión con Google" }],
      }))
      .catch(() => setGoogle(null));
  }, []);

  const cargar = useCallback((refrescar = false) => {
    setError("");
    fetch("/api/hoy", { cache: "no-store" }).then(r => r.json())
      .then(v => (v?.tareas ? setBase(v) : setError(v?.error ?? "No se pudo leer el resumen")))
      .catch(() => setError("No se pudo leer el resumen"));
    cargarGoogle(refrescar);
  }, [cargarGoogle]);

  useEffect(() => { cargar(); }, [cargar]);

  const g = google !== "cargando" ? google : null;
  const tareas = [...(base?.tareas ?? []), ...(g?.tareas ?? [])].sort((a, b) => PESO[a.tono] - PESO[b.tono]);
  const bien = [...(base?.bien ?? []), ...(g?.bien ?? [])];
  const pendientes = tareas.filter(t => t.tono === "rojo" || t.tono === "ambar").length;
  const urgentes = tareas.filter(t => t.tono === "rojo").length;
  const cargando = !base && !error;

  return (
    <section className="hoy" aria-labelledby="hoy-titulo">
      <header className="hoy-cab">
        <div>
          <h2 id="hoy-titulo">Hoy en la Suite</h2>
          <p>
            {cargando ? "Mirando cómo ha ido la mañana…"
              : pendientes === 0 ? "Nada pide acción ahora mismo."
              : `${pendientes === 1 ? "Una cosa pide" : `${pendientes} cosas piden`} acción${urgentes ? `, ${urgentes === 1 ? "una urgente" : `${urgentes} urgentes`}` : ""}.`}
            {base && <span className="hoy-hora"> · Actualizado a las {hora(base.generado)}{g ? ` (Google, ${hora(g.generado)})` : ""}</span>}
          </p>
        </div>
        <button type="button" className="hoy-actualizar" onClick={() => cargar(true)} disabled={cargando || google === "cargando"}>Actualizar</button>
      </header>

      {error && <p className="hoy-error">{error}</p>}

      <ul className="hoy-lista-tareas">
        {cargando && [0, 1, 2].map(i => <li key={i} className="hoy-tarea hoy-esqueleto" />)}
        {tareas.map(t => <Fila key={t.id} t={t} />)}
        {google === "cargando" && !cargando && (
          <li className="hoy-tarea hoy-cargando"><span className="hoy-punto" aria-hidden="true" />Mirando el SEO de la semana y las reseñas de Google…</li>
        )}
      </ul>

      {!cargando && pendientes === 0 && google !== "cargando" && (
        <div className="hoy-todo-bien"><span aria-hidden="true">✓</span> Todo al día. Buen momento para trabajar en contenidos o en el keyword research.</div>
      )}

      {bien.length > 0 && (
        <details className="hoy-bien">
          <summary><span aria-hidden="true">✓</span> {bien.length === 1 ? "Una cosa va bien" : `${bien.length} cosas van bien`}</summary>
          <ul>{bien.map((b, i) => <li key={i}>{b}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
