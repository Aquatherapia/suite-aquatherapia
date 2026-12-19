// «Hoy en la Suite»: lo que pide acción hoy, compartido por la portada y el servidor.

export type Tono = "rojo" | "ambar" | "verde" | "gris";

export type Tarea = {
  id: string;
  area: "Precios" | "Fichas" | "Pedidos" | "Novedades" | "Google" | "SEO" | "Reseñas";
  tono: Tono;
  titulo: string;
  detalle?: string;
  lista?: string[];   // lo concreto (productos, palabras, reseñas…), como mucho unas 10 líneas
  mas?: number;       // cuántas más hay además de las de «lista»
  href: string;
  accion?: string;    // texto del botón («Ver precios», «Responder»…)
};

export type RespuestaHoy = { generado: string; tareas: Tarea[]; bien: string[] };

// Orden en la portada: primero lo rojo, luego lo ámbar y al final lo informativo
export const PESO: Record<Tono, number> = { rojo: 0, ambar: 1, gris: 2, verde: 3 };

export const eur = (n: number) => `${n.toLocaleString("es-ES", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
