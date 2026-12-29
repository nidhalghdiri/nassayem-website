// Reads a customer list (CSV or Excel) for a campaign. Server only.

import ExcelJS from "exceljs";
import Papa from "papaparse";

export const MAX_IMPORT_BYTES = 4 * 1024 * 1024; // Vercel's request limit is 4.5 MB
export const MAX_IMPORT_ROWS = 20_000;

export type ImportTable = { columns: string[]; rows: Record<string, string>[] };

export class ImportError extends Error {}

export async function readCustomerFile(file: File): Promise<ImportTable> {
  if (file.size > MAX_IMPORT_BYTES) throw new ImportError("FILE_TOO_LARGE");
  const name = file.name.toLowerCase();
  let grid: string[][];
  if (name.endsWith(".xlsx")) grid = await readExcel(file);
  else if (name.endsWith(".csv")) {
    grid = Papa.parse<string[]>(await file.text(), { skipEmptyLines: "greedy" }).data;
  } else throw new ImportError("FILE_TYPE");

  const header = (grid[0] ?? []).map((h) => h.trim());
  const columns = [...new Set(header.filter(Boolean))];
  if (columns.length === 0 || grid.length < 2) throw new ImportError("FILE_EMPTY");
  if (grid.length - 1 > MAX_IMPORT_ROWS) throw new ImportError("TOO_MANY_ROWS");

  const rows = grid.slice(1).map((cells) =>
    // First one wins when two columns share a name.
    Object.fromEntries(columns.map((c) => [c, (cells[header.indexOf(c)] ?? "").trim()])),
  );
  return { columns, rows };
}

async function readExcel(file: File): Promise<string[][]> {
  const workbook = new ExcelJS.Workbook();
  try {
    await workbook.xlsx.load(await file.arrayBuffer());
  } catch {
    throw new ImportError("FILE_UNREADABLE");
  }
  const sheet = workbook.worksheets[0];
  const grid: string[][] = [];
  sheet?.eachRow((row) => {
    const cells: string[] = [];
    row.eachCell({ includeEmpty: true }, (cell, col) => {
      cells[col - 1] =
        cell.value instanceof Date ? cell.value.toISOString().slice(0, 10) : cell.text;
    });
    const line = Array.from(cells, (c) => c ?? "");
    if (line.some((c) => c.trim())) grid.push(line);
  });
  return grid;
}

const PHONE_COLUMN = /phone|mobile|whats|هاتف|جوال|موبايل|واتس|رقم/i;
const NAME_COLUMN = /name|اسم|عميل|ضيف/i;

/** Best guesses for the phone and name columns, for the user to confirm. */
export function guessColumns(columns: string[]): { phone: string; name: string } {
  return {
    phone: columns.find((c) => PHONE_COLUMN.test(c)) ?? "",
    name: columns.find((c) => NAME_COLUMN.test(c) && !PHONE_COLUMN.test(c)) ?? "",
  };
}

/**
 * International digits (e.g. "96890960071"), or null when the number cannot be
 * used. An 8-digit Omani mobile gets the 968 prefix; other local formats are
 * refused, because guessing the country would message a stranger.
 */
export function normalizePhone(raw: string): string | null {
  const latin = raw.replace(/[٠-٩]/g, (d) => String("٠١٢٣٤٥٦٧٨٩".indexOf(d)));
  // Letters mean it is not a phone number (or Excel turned it into 9.68E+10).
  if (/[a-z\u0621-\u064a]/i.test(latin)) return null;
  let digits = latin.replace(/\D/g, "").replace(/^00/, "");
  if (/^[79]\d{7}$/.test(digits)) digits = `968${digits}`;
  if (digits.startsWith("968") && digits.length !== 11) return null;
  return /^[1-9]\d{9,14}$/.test(digits) ? digits : null;
}
