/**
 * Read an xlsx workbook into raw text cells, one table per sheet, so it goes
 * through the same marking as a CSV. Dates become YYYY-MM-DD; numbers keep the
 * digits Excel stored; formulas give their last calculated value.
 */
import ExcelJS from "exceljs";

export interface Sheet {
  name: string;
  rows: string[][];
}

function cellText(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  if (typeof v === "boolean") return v ? "TRUE" : "FALSE";
  if (typeof v === "string") return v;
  if (typeof v === "object") {
    if ("result" in v) return cellText((v as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
    if ("richText" in v) return (v as ExcelJS.CellRichTextValue).richText.map((t) => t.text).join("");
    if ("text" in v) return String((v as ExcelJS.CellHyperlinkValue).text);
    if ("error" in v) return "";
  }
  return String(v);
}

export async function readXlsx(data: ArrayBuffer): Promise<Sheet[]> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(data);
  const sheets: Sheet[] = [];
  wb.eachSheet((ws) => {
    const width = ws.columnCount;
    const rows: string[][] = [];
    ws.eachRow({ includeEmpty: false }, (row) => {
      const cells: string[] = [];
      for (let c = 1; c <= width; c++) cells.push(cellText(row.getCell(c).value).trim());
      rows.push(cells);
    });
    // Drop empty trailing columns.
    let w = width;
    while (w > 0 && rows.every((r) => r[w - 1] === "")) w--;
    sheets.push({ name: ws.name, rows: rows.map((r) => r.slice(0, w)) });
  });
  return sheets;
}
