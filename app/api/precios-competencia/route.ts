import { NextRequest, NextResponse } from "next/server";
import { cabeceraInterna } from "../../../lib/acceso";
import { avisoPrecios, enMarcha, leerEstado } from "./revision";

export const maxDuration = 300;

// Cómo fue la revisión automática de «Precios competencia»: para la portada y la propia página
export async function GET() {
  const e = await leerEstado();
  return NextResponse.json({ pasada: e.pasada ?? null, enMarcha: enMarcha(e.pasada), aviso: avisoPrecios(e) });
}

// «Revisar todas ahora» (pasada nueva) o «Seguir la revisión» ({ continuar: true }, sigue la cortada):
// lanza la misma revisión que el cron de la mañana, marca a marca, en el servidor
export async function POST(req: NextRequest) {
  const { continuar } = await req.json().catch(() => ({})) as { continuar?: boolean };
  const r = await fetch(`${req.nextUrl.origin}/api/cron/precios-competencia${continuar ? "" : "?forzar=1"}`, { headers: await cabeceraInterna(), cache: "no-store", signal: AbortSignal.timeout(280_000) })
    .then(x => x.json()).catch(err => ({ error: err instanceof Error ? err.message : String(err) }));
  const e = await leerEstado();
  return NextResponse.json({ ...r, pasada: e.pasada ?? null, enMarcha: enMarcha(e.pasada), aviso: avisoPrecios(e) });
}
