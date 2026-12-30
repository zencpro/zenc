// The agenda functions answer at most 100 rows: asks for the next page until one comes back short.
export async function allPages<T>(fetchPage: (offset: number) => Promise<T[]>, size = 100): Promise<T[]> {
  const rows: T[] = [];
  for (;;) {
    const page = await fetchPage(rows.length);
    rows.push(...page);
    if (page.length < size) return rows;
  }
}
