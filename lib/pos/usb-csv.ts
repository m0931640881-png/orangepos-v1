export type CsvCell = string | number | boolean | null | undefined;

/** Encode rows as UTF-8-BOM-prefixed CSV with RFC 4180 field escaping. */
export function encodeCsv(rows: readonly (readonly CsvCell[])[]): string {
  const records = rows.map((row) =>
    row
      .map((cell) => {
        const value = cell == null ? "" : String(cell);
        return /[",\r\n]/.test(value)
          ? `"${value.replace(/"/g, '""')}"`
          : value;
      })
      .join(","),
  );

  return `\uFEFF${records.join("\r\n")}`;
}
