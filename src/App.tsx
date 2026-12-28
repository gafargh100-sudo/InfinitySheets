import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { cellAddress, evaluateCell, type CellMap } from "./formula";

type Sheet = { id: string; name: string; cells: CellMap };
type Workbook = { sheets: Sheet[]; activeSheetId: string };

const STORAGE_KEY = "infinity-sheets-workbook-v1";
const ROWS = 40;
const COLUMNS = 18;
const columnName = (index: number) => {
  let n = index + 1;
  let label = "";
  while (n) { n--; label = String.fromCharCode(65 + n % 26) + label; n = Math.floor(n / 26); }
  return label;
};
const newSheet = (name: string): Sheet => ({ id: crypto.randomUUID(), name, cells: {} });
const initialWorkbook = (): Workbook => {
  const sheet = newSheet("Sheet1");
  sheet.cells = { A1: "INFINITY SHEETS", A2: "Enter values or formulas. Try =SUM(B2:B5)", A4: "Item", B4: "Amount", A5: "Example", B5: "10", A6: "Formula", B6: "=B5*2" };
  return { sheets: [sheet], activeSheetId: sheet.id };
};

function loadWorkbook(): Workbook {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Workbook;
      if (Array.isArray(parsed.sheets) && parsed.sheets.length) return parsed;
    }
  } catch { /* Start with a clean workbook if stored data is invalid. */ }
  return initialWorkbook();
}

export default function App() {
  const [workbook, setWorkbook] = useState<Workbook>(loadWorkbook);
  const [selected, setSelected] = useState("A1");
  const [editing, setEditing] = useState(false);
  const [formulaEditing, setFormulaEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [savedAt, setSavedAt] = useState("Saved locally");
  const inputRef = useRef<HTMLInputElement>(null);
  const activeSheet = workbook.sheets.find((sheet) => sheet.id === workbook.activeSheetId) ?? workbook.sheets[0];
  const cells = activeSheet.cells;
  const displayed = useMemo(() => {
    const result: Record<string, string> = {};
    for (const address of Object.keys(cells)) result[address] = evaluateCell(address, cells);
    return result;
  }, [cells]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(workbook));
        setSavedAt("Saved locally");
      } catch {
        setSavedAt("Storage unavailable");
      }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [workbook]);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  const updateCell = (address: string, value: string) => {
    setWorkbook((current) => ({
      ...current,
      sheets: current.sheets.map((sheet) => sheet.id === current.activeSheetId
        ? { ...sheet, cells: { ...sheet.cells, [address]: value } }
        : sheet)
    }));
  };

  const beginEdit = (address = selected) => {
    setSelected(address);
    setFormulaEditing(false);
    setDraft(cells[address] ?? "");
    setEditing(true);
  };

  const commitEdit = () => {
    updateCell(selected, draft);
    setEditing(false);
  };

  const moveSelection = (rowDelta: number, colDelta: number) => {
    const match = /^([A-Z]+)(\d+)$/.exec(selected);
    if (!match) return;
    let col = 0;
    for (const char of match[1]) col = col * 26 + char.charCodeAt(0) - 64;
    const row = Number(match[2]);
    const nextCol = Math.max(1, Math.min(COLUMNS, col + colDelta));
    const nextRow = Math.max(1, Math.min(ROWS, row + rowDelta));
    setSelected(columnName(nextCol - 1) + nextRow);
  };

  const addSheet = () => {
    const sheet = newSheet(`Sheet${workbook.sheets.length + 1}`);
    setWorkbook((current) => ({ sheets: [...current.sheets, sheet], activeSheetId: sheet.id }));
    setSelected("A1");
  };

  const exportXlsx = async () => {
    const XLSX = await import("xlsx");
    const book = XLSX.utils.book_new();
    workbook.sheets.forEach((sheet) => {
      const rows: Array<Array<string | { f: string }>> = [];
      for (let r = 0; r < ROWS; r++) {
        rows.push(Array.from({ length: COLUMNS }, (_, c) => {
          const raw = sheet.cells[cellAddress(r, c)] ?? "";
          return raw.startsWith("=") ? { f: raw.slice(1) } : raw;
        }));
      }
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), sheet.name.slice(0, 31));
    });
    XLSX.writeFile(book, "infinity-sheets.xlsx");
  };

  const importXlsx = async (file?: File) => {
    if (!file) return;
    const XLSX = await import("xlsx");
    const data = await file.arrayBuffer();
    const book = XLSX.read(data, { type: "array" });
    const importedSheets: Sheet[] = book.SheetNames.map((sheetName) => {
      const worksheet = book.Sheets[sheetName];
      const imported: CellMap = {};
      if (worksheet?.["!ref"]) {
        const range = XLSX.utils.decode_range(worksheet["!ref"]);
        for (let r = range.s.r; r <= Math.min(range.e.r, 499); r++) {
          for (let c = range.s.c; c <= Math.min(range.e.c, 99); c++) {
            const address = XLSX.utils.encode_cell({ r, c });
            const cell = worksheet[address];
            if (!cell) continue;
            if (cell.f) imported[address] = "=" + cell.f;
            else if (cell.v !== undefined && cell.v !== null) imported[address] = String(cell.w ?? cell.v);
          }
        }
      }
      return { ...newSheet(sheetName.slice(0, 31)), cells: imported };
    });
    if (!importedSheets.length) return;
    setWorkbook((current) => ({ sheets: [...current.sheets, ...importedSheets], activeSheetId: importedSheets[0].id }));
    setSelected("A1");
  };

  const handleCellKey = (event: KeyboardEvent<HTMLDivElement>, address: string) => {
    if (event.key === "Enter" || event.key === "F2") { event.preventDefault(); beginEdit(address); }
    else if (event.key === "ArrowDown") { event.preventDefault(); setSelected(address); moveSelection(1, 0); }
    else if (event.key === "ArrowUp") { event.preventDefault(); setSelected(address); moveSelection(-1, 0); }
    else if (event.key === "ArrowLeft") { event.preventDefault(); setSelected(address); moveSelection(0, -1); }
    else if (event.key === "ArrowRight") { event.preventDefault(); setSelected(address); moveSelection(0, 1); }
    else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); updateCell(address, ""); }
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) { setSelected(address); setDraft(event.key); setEditing(true); }
  };

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand-mark">∞</div>
        <div className="brand-copy"><strong>INFINITY SHEETS</strong><span>Spreadsheet workspace</span></div>
        <div className="top-actions">
          <span className="save-status"><i />{savedAt}</span>
          <label className="toolbar-button import-button">Import<input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => importXlsx(event.target.files?.[0])} /></label>
          <button className="toolbar-button primary-button" onClick={exportXlsx}>Export .xlsx</button>
        </div>
      </header>

      <section className="workbook-heading">
        <div><span className="eyebrow">WORKBOOK</span><h1>Untitled workbook</h1></div>
        <span className="offline-label"><i /> Offline-ready</span>
      </section>

      <section className="formula-toolbar">
        <div className="name-box">{selected}</div>
        <div className="fx-mark">fx</div>
        <input aria-label="Formula bar" value={formulaEditing ? draft : (cells[selected] ?? "")}
          onChange={(event) => { setDraft(event.target.value); setFormulaEditing(true); }}
          onFocus={() => { if (!formulaEditing) setDraft(cells[selected] ?? ""); setFormulaEditing(true); }}
          onBlur={() => { if (formulaEditing) { updateCell(selected, draft); setFormulaEditing(false); } }}
          onKeyDown={(event) => {
            if (event.key === "Enter") { updateCell(selected, draft); setFormulaEditing(false); }
            if (event.key === "Escape") setFormulaEditing(false);
          }} />
      </section>

      <section className="sheet-panel" aria-label="Spreadsheet grid">
        <div className="grid-scroll">
          <table className="sheet-grid">
            <thead><tr><th className="corner-cell" />{Array.from({ length: COLUMNS }, (_, c) => <th key={c}>{columnName(c)}</th>)}</tr></thead>
            <tbody>{Array.from({ length: ROWS }, (_, r) => (
              <tr key={r}><th className="row-heading">{r + 1}</th>
                {Array.from({ length: COLUMNS }, (_, c) => {
                  const address = cellAddress(r, c);
                  const isSelected = selected === address;
                  return <td key={address} className={isSelected ? "selected-cell" : ""} onClick={() => { setSelected(address); setEditing(false); }}
                    onDoubleClick={() => beginEdit(address)} tabIndex={isSelected ? 0 : -1}
                    onKeyDown={(event) => handleCellKey(event, address)}>
                    {isSelected && editing
                      ? <input ref={inputRef} className="cell-editor" value={draft} onChange={(event) => setDraft(event.target.value)}
                          onBlur={commitEdit} onKeyDown={(event) => {
                            if (event.key === "Enter") { event.preventDefault(); commitEdit(); moveSelection(1, 0); }
                            if (event.key === "Escape") { event.preventDefault(); setEditing(false); }
                            event.stopPropagation();
                          }} />
                      : <span>{displayed[address] ?? ""}</span>}
                  </td>;
                })}
              </tr>
            ))}</tbody>
          </table>
        </div>
        <footer className="sheet-footer">
          <div className="sheet-tabs">{workbook.sheets.map((sheet) => <button key={sheet.id} className={sheet.id === activeSheet.id ? "sheet-tab active-tab" : "sheet-tab"}
            onClick={() => { setWorkbook((current) => ({ ...current, activeSheetId: sheet.id })); setSelected("A1"); setEditing(false); }}>{sheet.name}</button>)}
            <button className="add-sheet" onClick={addSheet} aria-label="Add sheet">+</button></div>
          <span className="sheet-count">{ROWS} rows × {COLUMNS} columns shown</span>
        </footer>
      </section>
      <div className="bottom-note">Changes are stored on this device. Keep a downloaded .xlsx copy for backup.</div>
    </main>
  );
}
