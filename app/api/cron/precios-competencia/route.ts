import { NextRequest, NextResponse, after } from "next/server";
import { autorizadoCron, cabeceraInterna, cookieInterna } from "../../../../lib/acceso";
import { enMarcha, guardarEstado, leerEstado, siguiente, type PasadaPrecios } from "../../precios-competencia/revision";

// Revisión automática de «Precios competencia». La lanza Vercel Cron cada mañana (vercel.json, dos veces:
// la segunda solo retoma si la primera se cortó). Cada llamada revisa UNA marca con «revisar» de
// /api/comparar-competidores y después se llama a sí misma con ?id=<pasada> para la siguiente.
// Responde enseguida y trabaja después (after), así la cadena no espera a que acabe cada marca.
export const maxDuration = 300;

const hoyMadrid = (d: Date) => d.toLocaleDateString("es-ES", { timeZone: "Europe/Madrid" });

export async function GET(req: NextRequest) {
  if (!(await autorizadoCron(req))) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  const base = req.nextUrl.origin;
  const cookie = await cookieInterna();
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
      // Las marcas que ya se habían revisado alguna vez. Dos intentos: a primera hora nuestra web puede ir lenta
      let error = "";
      for (let intento = 0; intento < 2 && !p!.marcas.length; intento++) {
        try {
          const r = await fetch(`${base}/api/comparar-competidores`, { headers: { cookie }, cache: "no-store", signal: AbortSignal.timeout(120_000) });
          const config = await r.json() as { marcas?: { slug: string; nombre: string }[]; resultados?: Record<string, unknown>; error?: string };
          if (!r.ok || !config.marcas) throw new Error(config.error ?? `HTTP ${r.status}`);
          p!.marcas = config.marcas.filter(m => config.resultados?.[m.slug]).map(m => ({ slug: m.slug, nombre: m.nombre }));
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
  after(async () => {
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
    const reintento = p.fallidas.some(f => f.slug === slug);
    if (reintento) p.reintentadas.push(slug);
    p.enCurso = slug;
    p.actualizado = new Date().toISOString();
    await guardarEstado(e);

    let error = "";
    try {
      const r = await fetch(`${base}/api/comparar-competidores`, {
        method: "POST",
        headers: { "Content-Type": "application/json", cookie },
        body: JSON.stringify({ action: "revisar", slug }),
        cache: "no-store",
        signal: AbortSignal.timeout(295_000),
      });
      const j = await r.json().catch(() => ({})) as { error?: string };
      if (!r.ok || j.error) error = j.error ?? `HTTP ${r.status}`;
    } catch (err) {
      error = err instanceof Error ? err.message : String(err);
    }

    // Se vuelve a leer: entre medias pudo cambiar (p. ej. otra llamada del cron)
    e = await leerEstado();
    p = e.pasada as PasadaPrecios | undefined;
    if (!p || p.id !== pasada) return;
    p.enCurso = undefined;
    p.actualizado = new Date().toISOString();
    if (error) {
      p.fallidas = [...p.fallidas.filter(f => f.slug !== slug), { slug, error }];
    } else {
      if (!p.hechas.includes(slug)) p.hechas.push(slug);
    }
    if (!siguiente(p)) p.fin = new Date().toISOString();
    await guardarEstado(e);
    if (!p.fin) {
      await fetch(`${base}/api/cron/precios-competencia?id=${encodeURIComponent(pasada)}`, { headers: await cabeceraInterna(), cache: "no-store", signal: AbortSignal.timeout(20_000) }).catch(() => {});
    }
  });
  return NextResponse.json({ ok: true, id: pasada });
}
