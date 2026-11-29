export function auditActorName(actor: {
  userName?: string | null;
  userEmail?: string | null;
  userId?: number | null;
}): string {
  return (
    actor.userName?.trim() ||
    actor.userEmail?.trim() ||
    (actor.userId ? `Tài khoản #${actor.userId}` : "Chưa xác định")
  );
}

export function auditActorRole(role: string | null): string | null {
  if (role?.toLowerCase() === "admin") return "Quản trị viên";
  if (role?.toLowerCase() === "teacher") return "Giáo viên";
  return null;
}
