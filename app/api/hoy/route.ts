import { NextResponse } from "next/server";
import fs from "fs/promises";
import path from "path";
import { avisoPrecios, leerEstado as leerPrecios, type PasadaPrecios } from "../precios-competencia/revision";
import { leerEstado as leerFichas, pasadaEnCurso } from "../revisar-fichas/revision";
import { avisoRevision, claveProblema, TITULO, type Tipo } from "../../revisar-fichas/tipos";
import type { Bajada, ResultadoComp } from "../../comparar-competidores/competidores";
import { eur, PESO, type RespuestaHoy, type Tarea } from "../../hoy/tipos";

// «Hoy en la Suite»: junta en una sola lista lo que pide acción hoy, leyendo lo que ya han guardado
// las revisiones de la mañana y los demás apartados. No lanza revisiones ni llama a webs de fuera:
// es rápido. Lo de Google (SEO y reseñas) va aparte, en /api/hoy/google, porque tarda más.

export const dynamic = "force-dynamic";

const USE_KV = !!(process.env.KV_REST_API_URL && process.env.KV_REST_API_TOKEN);
const ZONA = "Europe/Madrid";
const miles = (n: number) => n.toLocaleString("es-ES");
const DIA = 86_400_000;

async function leer<T>(clave: string, archivo: string): Promise<T | null> {
  if (USE_KV) {
    const { kv } = await import("@vercel/kv");
    return (await kv.get<T>(clave)) ?? null;
  }
  try { return JSON.parse(await fs.readFile(path.join(process.cwd(), "data", archivo), "utf-8")); } catch { return null; }
}

async function leerHash<T>(clave: string): Promise<Record<string, T>> {
  if (!USE_KV) return {};
  const { kv } = await import("@vercel/kv");
  return ((await kv.hgetall<Record<string, T>>(clave)) ?? {}) as Record<string, T>;
}

// ── Precios de la competencia ─────────────────────────────────────────
async function precios(tareas: Tarea[], bien: string[]) {
  const estado = await leerPrecios();
  const aviso = avisoPrecios(estado);
  if (aviso.tono === "verde") bien.push(aviso.titulo);
  else tareas.push({ id: "precios-revision", area: "Precios", tono: aviso.tono, titulo: aviso.titulo, detalle: aviso.detalle, href: "/comparar-competidores", accion: "Abrir Precios competencia" });

  // Lo que cambió en la última revisión de cada marca (solo las revisadas en las últimas 30 horas)
  const config = await leer<{ resultados?: Record<string, ResultadoComp> }>("comparar-competidores-config", "comparar-competidores-config.json");
  const nombres = new Map((estado.pasada?.marcas ?? ([] as PasadaPrecios["marcas"])).map(m => [m.slug, m.nombre]));
  const bajadas: (Bajada & { marca: string })[] = [];
  const nuevosCaros: string[] = [];
  for (const [slug, r] of Object.entries(config?.resultados ?? {})) {
    if (!r?.cambios || Date.now() - new Date(r.revisadoEn).getTime() > 30 * 3600_000) continue;
    const marca = nombres.get(slug) ?? slug;
    if (r.cambios.bajadas) bajadas.push(...r.cambios.bajadas.map(b => ({ ...b, marca })));
    else nuevosCaros.push(...r.cambios.nuevosCaros.map(n => `${marca} · ${n}`)); // revisiones de antes de que se guardaran las bajadas
  }
  if (bajadas.length) {
    // Primero las bajadas que más nos dejan por encima
    bajadas.sort((a, b) => (b.nuestro - b.ahora) / b.nuestro - (a.nuestro - a.ahora) / a.nuestro);
    const productos = new Set(bajadas.map(b => b.url)).size;
    const marcas = new Set(bajadas.map(b => b.marca)).size;
    tareas.push({
      id: "precios-bajadas", area: "Precios", tono: "ambar",
      titulo: `${productos === 1 ? "Un producto" : `${miles(productos)} productos`} de ${marcas === 1 ? "una marca" : `${marcas} marcas`} que otra tienda ha bajado por debajo de nuestro precio`,
      detalle: "Desde la revisión anterior. Mira si se puede igualar o si la tienda vende por debajo del precio de la marca.",
      lista: bajadas.slice(0, 8).map(b => `${b.marca} · ${b.producto}: ${b.tienda} ${eur(b.antes)} → ${eur(b.ahora)} (nosotros ${eur(b.nuestro)}, −${Math.round((1 - b.ahora / b.nuestro) * 100)} %)`),
      mas: Math.max(0, bajadas.length - 8),
      href: "/comparar-competidores", accion: "Ver precios",
    });
  } else if (nuevosCaros.length) {
    tareas.push({
      id: "precios-caros", area: "Precios", tono: "ambar",
      titulo: `${nuevosCaros.length === 1 ? "Un producto en el que ahora" : `${miles(nuevosCaros.length)} productos en los que ahora`} otra tienda es más barata`,
      detalle: "Desde la revisión anterior.",
      lista: nuevosCaros.slice(0, 8), mas: Math.max(0, nuevosCaros.length - 8),
      href: "/comparar-competidores", accion: "Ver precios",
    });
  }
}

// ── Revisar fichas ────────────────────────────────────────────────────
// Los problemas que más cuestan dinero o visitas van en rojo aunque no sean nuevos
const GRAVES: Tipo[] = ["precio-cero", "bajo-coste", "oferta-mayor-pvp", "desactivada-en-google", "no-abre"];

async function fichas(tareas: Tarea[], bien: string[]) {
  const e = await leerFichas();
  const aviso = avisoRevision(e, pasadaEnCurso(e));
  if (aviso.tono === "verde") bien.push(aviso.titulo);
  else tareas.push({ id: "fichas-revision", area: "Fichas", tono: aviso.tono, titulo: aviso.titulo, detalle: aviso.detalle, href: "/revisar-fichas", accion: "Abrir Revisar fichas" });

  const todos = [...(e.feed?.problemas ?? []), ...Object.values(e.html).flat()];
  const desde = e.nuevosDesde;
  const nuevos = desde ? todos.filter(p => (e.vistos[claveProblema(p)] ?? "") >= desde) : [];
  if (nuevos.length) {
    const porTipo = new Map<Tipo, number>();
    for (const p of nuevos) porTipo.set(p.tipo, (porTipo.get(p.tipo) ?? 0) + 1);
    const fichasNuevas = new Set(nuevos.map(p => p.url)).size;
    tareas.push({
      id: "fichas-nuevas", area: "Fichas", tono: nuevos.some(p => GRAVES.includes(p.tipo)) ? "rojo" : "ambar",
      titulo: `${fichasNuevas === 1 ? "Una ficha" : `${miles(fichasNuevas)} fichas`} con problemas nuevos`,
      detalle: `Aparecidos en la última revisión completa.`,
      lista: [...porTipo].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${TITULO[t]}: ${miles(n)}`),
      href: "/revisar-fichas", accion: "Ver fichas",
    });
  }
  const graves = todos.filter(p => GRAVES.includes(p.tipo) && !nuevos.includes(p));
  if (graves.length) {
    const porTipo = new Map<Tipo, number>();
    for (const p of graves) porTipo.set(p.tipo, (porTipo.get(p.tipo) ?? 0) + 1);
    tareas.push({
      id: "fichas-graves", area: "Fichas", tono: "gris",
      titulo: graves.length === 1 ? "Sigue sin arreglar un problema que cuesta ventas" : `Siguen sin arreglar ${miles(graves.length)} problemas que cuestan ventas`,
      lista: [...porTipo].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${TITULO[t]}: ${miles(n)}`),
      href: "/revisar-fichas", accion: "Ver fichas",
    });
  }
}

// ── Pedidos a las marcas ──────────────────────────────────────────────
type Pedido = { marca: string; fecha: string; estado: string };

async function pedidos(tareas: Tarea[]) {
  const [lista, histPedidos] = await Promise.all([
    leerHash<Pedido>("pedidos-marcas-pedidos"),
    leerHash<string | number>("pm-hist-pedidos"),
  ]);
  const ps = Object.values(lista);
  const mal = ps.filter(p => p.estado === "mal" || p.estado === "incorrecto");
  if (mal.length) {
    tareas.push({
      id: "pedidos-mal", area: "Pedidos", tono: "rojo",
      titulo: `${mal.length === 1 ? "Un pedido" : `${mal.length} pedidos`} a marcas que llegaron mal o equivocados`,
      lista: mal.map(p => `${p.marca} · pedido del ${new Date(p.fecha).toLocaleDateString("es-ES", { timeZone: ZONA, day: "numeric", month: "numeric" })} · ${p.estado === "mal" ? "llegó mal" : "no enviaron el correcto"}`),
      href: "/pedidos-marcas", accion: "Ver pedidos",
    });
  }
  const tarde = ps.filter(p => p.estado === "esperando" && Date.now() - new Date(p.fecha).getTime() > 10 * DIA);
  if (tarde.length) {
    tareas.push({
      id: "pedidos-tarde", area: "Pedidos", tono: "ambar",
      titulo: `${tarde.length === 1 ? "Un pedido" : `${tarde.length} pedidos`} a marcas sin llegar tras más de 10 días`,
      detalle: "Si ya llegaron, márcalos como recibidos; si no, reclama a la marca.",
      lista: tarde.map(p => `${p.marca} · pedido hace ${Math.floor((Date.now() - new Date(p.fecha).getTime()) / DIA)} días`),
      href: "/pedidos-marcas", accion: "Ver pedidos",
    });
  }
  // Último día con ventas subidas para calcular los pedidos (AAAAMMDD)
  const dias = Object.values(histPedidos).map(String).sort();
  const ultimo = dias[dias.length - 1];
  if (ultimo) {
    const fecha = new Date(`${ultimo.slice(0, 4)}-${ultimo.slice(4, 6)}-${ultimo.slice(6, 8)}T12:00:00Z`);
    const hace = Math.floor((Date.now() - fecha.getTime()) / DIA);
    if (hace >= 3) {
      tareas.push({
        id: "pedidos-ventas", area: "Pedidos", tono: "gris",
        titulo: `Las ventas para los pedidos llegan hasta el ${fecha.toLocaleDateString("es-ES", { day: "numeric", month: "numeric" })}`,
        detalle: `Hace ${hace} días que no se sube el informe de ventas y el stock: los pedidos que calcule la Suite no están al día.`,
        href: "/pedidos-marcas", accion: "Subir informe",
      });
    }
  }
}

// ── Novedades de las marcas ───────────────────────────────────────────
type ConfigNovedades = { ultimaRevision: string | null; resultados: { nombre: string; nuevos: number; productos: { titulo: string }[] }[] };

async function novedades(tareas: Tarea[]) {
  const c = await leer<ConfigNovedades>("vigilar-novedades-config", "vigilar-novedades-config.json");
  if (!c?.ultimaRevision) return;
  const hace = Math.floor((Date.now() - new Date(c.ultimaRevision).getTime()) / DIA);
  const con = c.resultados.filter(r => r.nuevos > 0);
  if (con.length && hace <= 3) {
    const total = con.reduce((s, r) => s + r.nuevos, 0);
    tareas.push({
      id: "novedades", area: "Novedades", tono: "ambar",
      titulo: `${total === 1 ? "Un producto nuevo" : `${miles(total)} productos nuevos`} en las webs de las marcas`,
      detalle: `Revisado ${hace === 0 ? "hoy" : hace === 1 ? "ayer" : `hace ${hace} días`}. Mira si conviene darlos de alta en la tienda.`,
      lista: con.map(r => `${r.nombre}: ${r.nuevos} · ${r.productos.slice(0, 2).map(p => p.titulo).join(", ")}${r.nuevos > 2 ? "…" : ""}`).slice(0, 8),
      mas: Math.max(0, con.length - 8),
      href: "/vigilar-novedades", accion: "Ver novedades",
    });
  } else if (hace >= 7) {
    tareas.push({
      id: "novedades-viejas", area: "Novedades", tono: "gris",
      titulo: `Hace ${hace} días que no se miran las novedades de las marcas`,
      detalle: "Pulsa «Revisar» en Novedades de marcas para ver si han sacado productos nuevos.",
      href: "/vigilar-novedades", accion: "Revisar novedades",
    });
  }
}

export async function GET() {
  const tareas: Tarea[] = [];
  const bien: string[] = [];
  // Cada bloque va por su lado: si uno falla, los demás salen igual
  const partes = await Promise.allSettled([precios(tareas, bien), fichas(tareas, bien), pedidos(tareas), novedades(tareas)]);
  partes.forEach((p, i) => {
    if (p.status === "rejected") {
      const area = (["Precios", "Fichas", "Pedidos", "Novedades"] as const)[i];
      tareas.push({ id: `error-${i}`, area, tono: "gris", titulo: `No se pudo leer ${area.toLowerCase()}`, detalle: p.reason instanceof Error ? p.reason.message : String(p.reason), href: "/" });
    }
  });
  tareas.sort((a, b) => PESO[a.tono] - PESO[b.tono]);
  return NextResponse.json({ generado: new Date().toISOString(), tareas, bien } satisfies RespuestaHoy);
}
