import { NextRequest, NextResponse, after } from "next/server";
import { autorizadoCron, cabeceraInterna } from "../../../../lib/acceso";
import { marcasYaRevisadas, revisarMarca } from "../../comparar-competidores/servicio";
import { enMarcha, guardarEstado, leerEstado, siguiente, type PasadaPrecios } from "../../precios-competencia/revision";

// Revisión automática de «Precios competencia». La lanzan Vercel Cron cada mañana (vercel.json: varias horas
// seguidas; cada una retoma lo que falte) y el botón «Revisar todas ahora».
// Cada llamada revisa en el propio proceso, una detrás de otra, las marcas que caben en unos 4 minutos
// (Vercel corta a los 300 s) y, si quedan, se llama a sí misma para seguir. Las marcas se revisan aquí
// dentro y no llamando a /api/comparar-competidores: Vercel corta con 508 («bucle infinito») las cadenas
// largas de llamadas de la app a sí misma. Aun así cada salto suma, así que si la cadena se corta, la
// siguiente llamada del cron (o el botón) sigue por donde iba.
export const maxDuration = 300;

// Una marca nueva solo empieza si queda margen; cada marca acaba como mucho a los TOPE_MS del paso
const EMPEZAR_HASTA_MS = 110_000;
const TOPE_MS = 270_000;

const hoyMadrid = (d: Date) => d.toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" });

export async function GET(req: NextRequest) {
  if (!(await autorizadoCron(req))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const base = req.nextUrl.origin;
  let id = req.nextUrl.searchParams.get("id");

  if (!id) {
    const forzar = req.nextUrl.searchParams.get("forzar") === "1"; // botón «Revisar todas ahora»
    const e = await leerEstado();
    let p = e.pasada;
    if (enMarcha(p) && p!.marcas.length) return NextResponse.json({ ok: true, enCurso: p!.id });
    const deHoy = !!p && hoyMadrid(new Date(p.inicio)) === hoyMadrid(new Date());
    if (deHoy && p!.fin && !forzar) return NextResponse.json({ ok: true, yaHecha: p!.id });
    if (!(deHoy && !p!.fin && p!.marcas.length) || forzar) {
      // Pasada nueva. Se guarda antes de leer las marcas, para que quede rastro aunque falle
      const ahora = new Date().toISOString();
      if (p?.marcas.length) e.anterior = p;
      p = e.pasada = { id: ahora, inicio: ahora, actualizado: ahora, marcas: [], hechas: [], fallidas: [], reintentadas: [], origen: forzar ? "manual" : "cron" };
      await guardarEstado(e);
    }
    if (!p!.marcas.length) {
      let error = "";
      for (let intento = 0; intento < 2 && !p!.marcas.length; intento++) {
        try {
          p!.marcas = await marcasYaRevisadas();
          if (!p!.marcas.length) throw new Error("No hay marcas revisadas");
        } catch (err) {
          error = `No se pudo leer la lista de marcas: ${err instanceof Error ? err.message : String(err)}`;
        }
      }
      p!.actualizado = new Date().toISOString();
      if (!p!.marcas.length) {
        p!.error = error;
        console.error("[precios-competencia]", error);
        await guardarEstado(e);
        return NextResponse.json({ error }, { status: 500 });
      }
      p!.error = undefined;
    } else {
      // Se cortó: se sigue por donde iba
      p!.enCurso = undefined;
      p!.actualizado = new Date().toISOString();
    }
    await guardarEstado(e);
    id = p!.id;
  }

  const pasada = id;
  after(() => paso(base, pasada));
  return NextResponse.json({ ok: true, id: pasada });
}

// Un paso: marcas seguidas hasta agotar el tiempo; luego, si quedan, el siguiente paso
async function paso(base: string, pasada: string) {
  const inicio = Date.now();
  while (Date.now() - inicio < EMPEZAR_HASTA_MS) {
    let e = await leerEstado();
    let p = e.pasada;
    if (!p || p.id !== pasada || p.fin) return;
    const slug = siguiente(p);
    if (!slug) {
      p.fin = new Date().toISOString();
      p.enCurso = undefined;
      await guardarEstado(e);
      return;
    }
    if (p.fallidas.some(f => f.slug === slug)) p.reintentadas.push(slug);
    p.enCurso = slug;
    p.actualizado = new Date().toISOString();
    await guardarEstado(e);

    let error = "";
    try {
      const r = await revisarMarca(slug, inicio + TOPE_MS - 30_000);
      error = r.error ?? "";
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }

    // Se vuelve a leer: entre medias pudo cambiar (p. ej. otra llamada del cron)
    e = await leerEstado();
    p = e.pasada as PasadaPrecios | undefined;
    if (!p || p.id !== pasada) return;
    p.enCurso = undefined;
    p.actualizado = new Date().toISOString();
    if (error) p.fallidas = [...p.fallidas.filter(f => f.slug !== slug), { slug, error }];
    else if (!p.hechas.includes(slug)) p.hechas.push(slug);
    const quedan = !!siguiente(p);
    if (!quedan) p.fin = new Date().toISOString();
    await guardarEstado(e);
    if (!quedan) return;
  }
  const r = await fetch(`${base}/api/cron/precios-competencia?id=${encodeURIComponent(pasada)}`, { headers: await cabeceraInterna(), cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => null);
  if (r && !r.ok) console.warn(`[precios-competencia] el siguiente paso respondió ${r.status}; se retoma con el próximo cron o el botón`);
}
