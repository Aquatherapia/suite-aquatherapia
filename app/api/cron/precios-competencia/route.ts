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
    const e = await leerEstado();
    const p = e.pasada;
    if (enMarcha(p)) return NextResponse.json({ ok: true, enCurso: p!.id });
    const deHoy = p && hoyMadrid(new Date(p.inicio)) === hoyMadrid(new Date());
    if (deHoy && p!.fin) return NextResponse.json({ ok: true, yaHecha: p!.id });
    if (deHoy && !p!.fin) {
      // Se cortó: se sigue por donde iba
      p!.enCurso = undefined;
      p!.actualizado = new Date().toISOString();
    } else {
      // Pasada nueva con las marcas que ya se habían revisado alguna vez
      const config = await fetch(`${base}/api/comparar-competidores`, { headers: { cookie }, cache: "no-store", signal: AbortSignal.timeout(60_000) })
        .then(r => r.json()) as { marcas: { slug: string; nombre: string }[]; resultados: Record<string, unknown> };
      const marcas = config.marcas.filter(m => config.resultados[m.slug]).map(m => ({ slug: m.slug, nombre: m.nombre }));
      const ahora = new Date().toISOString();
      if (p) e.anterior = p;
      e.pasada = { id: ahora, inicio: ahora, actualizado: ahora, marcas, hechas: [], fallidas: [], reintentadas: [] };
    }
    await guardarEstado(e);
    id = e.pasada!.id;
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
