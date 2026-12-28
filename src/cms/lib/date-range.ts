export function toDateRange(
  fromDate: string,
  toDate: string
): { from?: string; to?: string } {
  const from = fromDate
    ? new Date(`${fromDate}T00:00:00`).toISOString()
    : undefined;
  let to: string | undefined;
  if (toDate) {
    const end = new Date(`${toDate}T00:00:00`);
    end.setDate(end.getDate() + 1);
    to = end.toISOString();
  }
  return { from, to };
}
