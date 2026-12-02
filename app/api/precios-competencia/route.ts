import { NextResponse } from "next/server";
import { avisoPrecios, enMarcha, leerEstado } from "./revision";

// Cómo fue la revisión automática de «Precios competencia»: para la portada y la propia página
export async function GET() {
  const e = await leerEstado();
  return NextResponse.json({ pasada: e.pasada ?? null, enMarcha: enMarcha(e.pasada), aviso: avisoPrecios(e) });
}
