import type { SupabaseClient } from "@supabase/supabase-js";
import { crearClienteAdmin } from "./supabase/admin";

export interface MiembroConEmail {
  userId: string;
  rol: string;
  email: string;
}

// Miembros de una empresa con su email real (vive en auth.users, solo el
// cliente de servicio puede leerlo) -- mismo patron que ya usaba
// /api/team/miembros a mano, compartido aca para no repetirlo en Pipeline.
export async function miembrosConEmail(supabase: SupabaseClient, empresaId: string): Promise<MiembroConEmail[]> {
  const { data: miembros } = await supabase.from("miembros").select("user_id, rol").eq("empresa_id", empresaId);
  if (!miembros?.length) return [];

  const admin = crearClienteAdmin();
  const { data: usuarios } = await admin.auth.admin.listUsers({ perPage: 200 });
  const emailPorId = new Map((usuarios?.users ?? []).map((u) => [u.id, u.email ?? ""]));

  return miembros.map((m) => ({ userId: m.user_id, rol: m.rol, email: emailPorId.get(m.user_id) ?? "" }));
}
