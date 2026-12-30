function isValidLocalDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year && parsed.getUTCMonth() === month - 1 && parsed.getUTCDate() === day;
}

// Where a notification (or any link) sends the staff agendas: a day and an appointment whose pop-up opens.
export function parseAgendaTarget(params: { date?: string; open?: string }): { date: string | null; open: string | null } {
  return {
    date: params.date && isValidLocalDate(params.date) ? params.date : null,
    open: params.open ? params.open : null,
  };
}
