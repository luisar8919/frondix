import { redirect } from "next/navigation";

// Punto de Venta se unificó con Atención en una sola pantalla con pestañas
// (ver AtencionPanel.tsx) -- esta ruta queda solo para no romper enlaces
// viejos (accesos directos guardados, etc.).
export default function PosPage() {
  redirect("/dashboard/ventanilla");
}
