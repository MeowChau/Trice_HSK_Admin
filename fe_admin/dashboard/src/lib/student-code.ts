export function formatStudentCode(
  studentCode: number | null | undefined,
  statusId: number | undefined,
): string {
  const pending = statusId === 3;
  const hasCode =
    typeof studentCode === "number" && Number.isInteger(studentCode) && studentCode > 0;
  return !pending && hasCode ? `#${studentCode}` : "Chưa cấp mã";
}
