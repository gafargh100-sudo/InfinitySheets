import { useEffect, useMemo, useRef, useState } from "react";
import type { KeyboardEvent } from "react";
import { cellAddress, evaluateCell, type CellMap } from "./formula";
import { createDocx } from "./docxExport";
import FileManager from "./FileManager";
import AuthScreen from "./AuthScreen";
import PremiumScreen from "./PremiumScreen";
import VaultScreen from "./VaultScreen";
import type { VaultBackup } from "./cryptoVault";
import { saveEncryptedWorkspace, type WorkspaceSnapshot } from "./workspaceSync";
import { getAccountSession, hasActiveUltraPlus } from "./premium";

type CellStyle = { bold?: boolean; italic?: boolean; color?: string; background?: string; align?: "left" | "center" | "right"; format?: "general" | "number" | "currency" | "percent" };
type Sheet = { id: string; name: string; cells: CellMap; styles?: Record<string, CellStyle>; rowCount?: number; columnCount?: number };
type Workbook = { sheets: Sheet[]; activeSheetId: string };
type Note = { id: string; title: string; body: string; updatedAt: number };
type OfficeDocument = { title: string; body: string };
type WorkbookFile = { id: string; name: string; workbook: Workbook; updatedAt: number };
type DocumentFile = { id: string; title: string; body: string; updatedAt: number };

const STORAGE_KEY = "infinity-sheets-workbook-v1";
const NOTES_KEY = "infinity-sheets-notes-v1";
const OFFICE_KEY = "infinity-sheets-office-v1";
const WORKBOOK_TITLE_KEY = "infinity-sheets-workbook-title-v1";
const WORKBOOK_FILES_KEY = "infinity-sheets-workbook-files-v1";
const ACTIVE_WORKBOOK_KEY = "infinity-sheets-active-workbook-v1";
const DOCUMENT_FILES_KEY = "infinity-sheets-document-files-v1";
const ACTIVE_DOCUMENT_KEY = "infinity-sheets-active-document-v1";
const API_BASE = (import.meta.env.VITE_API_BASE_URL ?? "").replace(/\/$/, "");
const DEFAULT_ROWS = 40;
const DEFAULT_COLUMNS = 18;
const MAX_ROWS = 500;
const MAX_COLUMNS = 100;
const formatCellValue = (value: string, format?: CellStyle["format"]) => { if (!value || value.startsWith("#") || format === "general") return value; const number = Number(value); if (!Number.isFinite(number)) return value; if (format === "currency") return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 2 }).format(number); if (format === "percent") return new Intl.NumberFormat("en-NG", { style: "percent", maximumFractionDigits: 2 }).format(number); if (format === "number") return new Intl.NumberFormat("en-NG", { maximumFractionDigits: 2 }).format(number); return value; };
const columnName = (index: number) => {
  let n = index + 1;
  let label = "";
  while (n) { n--; label = String.fromCharCode(65 + n % 26) + label; n = Math.floor(n / 26); }
  return label;
};
const newSheet = (name: string): Sheet => ({ id: crypto.randomUUID(), name, cells: {}, rowCount: DEFAULT_ROWS, columnCount: DEFAULT_COLUMNS });
const initialWorkbook = (): Workbook => {
  const sheet = newSheet("Sheet1");
  sheet.cells = { A1: "INFINITY SHEETS", A2: "Enter values or formulas. Try =SUM(B2:B5)", A4: "Item", B4: "Amount", A5: "Example", B5: "10", A6: "Formula", B6: "=B5*2" };
  return { sheets: [sheet], activeSheetId: sheet.id };
};
const emptyWorkbook = (): Workbook => { const sheet = newSheet("Sheet1"); return { sheets: [sheet], activeSheetId: sheet.id }; };
function loadWorkbook(): Workbook {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved) as Workbook;
      if (Array.isArray(parsed.sheets) && parsed.sheets.length) {
        parsed.sheets = parsed.sheets.map((sheet) => ({ ...sheet, rowCount: Math.max(DEFAULT_ROWS, Math.min(MAX_ROWS, sheet.rowCount ?? DEFAULT_ROWS)), columnCount: Math.max(DEFAULT_COLUMNS, Math.min(MAX_COLUMNS, sheet.columnCount ?? DEFAULT_COLUMNS)) }));
        return parsed;
      }
    }
  } catch { /* Start with a clean workbook if stored data is invalid. */ }
  return initialWorkbook();
}
const loadNotes = (): Note[] => {
  try {
    const value = JSON.parse(localStorage.getItem(NOTES_KEY) ?? "[]");
    if (!Array.isArray(value)) return [];
    return value.map((note) => {
      const body = String(note.body ?? "");
      const isHtml = /<(p|div|h[1-6]|ul|ol|li|strong|em|u|br|span|font|table)(\s|>)/i.test(body);
      return { ...note, body: isHtml ? body : body.split("\n").map((line) => "<p>" + escapeHtml(line) + "</p>").join("") };
    });
  } catch { return []; }
};
const escapeHtml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const sanitizeImportedHtml = (html: string) => {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  parsed.querySelectorAll("script,iframe,object,embed,form,link,meta").forEach((element) => element.remove());
  parsed.body.querySelectorAll("*").forEach((element) => {
    Array.from(element.attributes).forEach((attribute) => {
      if (/^on/i.test(attribute.name) || (["href", "src", "xlink:href"].includes(attribute.name.toLowerCase()) && /^\s*javascript:/i.test(attribute.value))) element.removeAttribute(attribute.name);
    });
  });
  return parsed.body.innerHTML;
};
type StoredFont = { family: string; blob: Blob };
const FONT_DB_NAME = "infinity-sheets-font-library";
const openFontDb = (): Promise<IDBDatabase> => new Promise((resolve, reject) => {
  const request = indexedDB.open(FONT_DB_NAME, 1);
  request.onupgradeneeded = () => { if (!request.result.objectStoreNames.contains("font-files")) request.result.createObjectStore("font-files", { keyPath: "family" }); };
  request.onsuccess = () => resolve(request.result);
  request.onerror = () => reject(request.error);
});
const saveFontBlob = async (font: StoredFont) => {
  const db = await openFontDb();
  await new Promise<void>((resolve, reject) => {
    const transaction = db.transaction("font-files", "readwrite");
    transaction.objectStore("font-files").put(font);
    transaction.oncomplete = () => resolve();
    transaction.onerror = () => reject(transaction.error);
  });
  db.close();
};
const readFontBlobs = async (): Promise<StoredFont[]> => {
  const db = await openFontDb();
  const result = await new Promise<StoredFont[]>((resolve, reject) => {
    const request = db.transaction("font-files", "readonly").objectStore("font-files").getAll();
    request.onsuccess = () => resolve(request.result as StoredFont[]);
    request.onerror = () => reject(request.error);
  });
  db.close();
  return result;
};
const loadOffice = (): OfficeDocument => {
  try {
    const saved = JSON.parse(localStorage.getItem(OFFICE_KEY) ?? "null") as OfficeDocument | null;
    if (!saved) return { title: "Untitled document", body: "" };
    const body = saved.body ?? "";
    const looksLikeHtml = /<(p|div|h[1-6]|ul|ol|li|strong|em|u|br)(\s|>)/i.test(body);
    return { ...saved, body: looksLikeHtml ? body : body.split("\n").map((line) => "<p>" + escapeHtml(line) + "</p>").join("") };
  } catch { return { title: "Untitled document", body: "" }; }
};
const loadWorkbookFiles = (): WorkbookFile[] => {
  try { const saved = JSON.parse(localStorage.getItem(WORKBOOK_FILES_KEY) ?? "null"); if (Array.isArray(saved) && saved.length) return saved; } catch { /* Migrate legacy workbook below. */ }
  return [{ id: "infinity-main-workbook", name: localStorage.getItem(WORKBOOK_TITLE_KEY) || "Untitled workbook", workbook: loadWorkbook(), updatedAt: Date.now() }];
};
const loadDocumentFiles = (): DocumentFile[] => {
  try { const saved = JSON.parse(localStorage.getItem(DOCUMENT_FILES_KEY) ?? "null"); if (Array.isArray(saved) && saved.length) return saved; } catch { /* Migrate legacy document below. */ }
  const legacy = loadOffice();
  return [{ id: "infinity-main-document", title: legacy.title || "Untitled document", body: legacy.body, updatedAt: Date.now() }];
};

export default function App() {
  const [workbookFiles, setWorkbookFiles] = useState<WorkbookFile[]>(loadWorkbookFiles);
  const [activeWorkbookId, setActiveWorkbookId] = useState(() => localStorage.getItem(ACTIVE_WORKBOOK_KEY) || "infinity-main-workbook");
  const activeWorkbookFile = workbookFiles.find((file) => file.id === activeWorkbookId) ?? workbookFiles[0];
  const workbook = activeWorkbookFile.workbook;
  const workbookTitle = activeWorkbookFile.name;
  const setWorkbook = (update: Workbook | ((current: Workbook) => Workbook)) => setWorkbookFiles((current) => current.map((file) => file.id === activeWorkbookFile.id ? { ...file, workbook: typeof update === "function" ? update(file.workbook) : update, updatedAt: Date.now() } : file));
  const [documentFiles, setDocumentFiles] = useState<DocumentFile[]>(loadDocumentFiles);
  const [activeDocumentId, setActiveDocumentId] = useState(() => localStorage.getItem(ACTIVE_DOCUMENT_KEY) || "infinity-main-document");
  const activeDocumentFile = documentFiles.find((file) => file.id === activeDocumentId) ?? documentFiles[0];
  const office = useMemo<OfficeDocument>(() => ({ title: activeDocumentFile.title, body: activeDocumentFile.body }), [activeDocumentFile]);
  const setOffice = (update: OfficeDocument | ((current: OfficeDocument) => OfficeDocument)) => setDocumentFiles((current) => current.map((file) => file.id === activeDocumentFile.id ? { ...file, ...(typeof update === "function" ? update({ title: file.title, body: file.body }) : update), updatedAt: Date.now() } : file));
  const [view, setView] = useState<"sheets" | "office" | "notes" | "files" | "premium" | "vault">("sheets");
  const [premiumActive, setPremiumActive] = useState(false);
  const [premiumLoading, setPremiumLoading] = useState(true);
  const [readOnly, setReadOnly] = useState(false);
  const [authOpen, setAuthOpen] = useState(false);
  const [accountEmail, setAccountEmail] = useState("");
  const [vaultKey, setVaultKey] = useState<Uint8Array | null>(null);
  const [vaultBackup, setVaultBackup] = useState<Pick<VaultBackup, "keyEnvelope" | "recoveryEnvelope"> | null>(null);
  const [cloudSyncEnabled, setCloudSyncEnabled] = useState(false);
  const [cloudSyncStatus, setCloudSyncStatus] = useState("Cloud sync off");
  const [selected, setSelected] = useState("A1");
  const [editing, setEditing] = useState(false);
  const [formulaEditing, setFormulaEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [savedAt, setSavedAt] = useState("Saved locally");
  const [notes, setNotes] = useState<Note[]>(loadNotes);
  const [notesQuery, setNotesQuery] = useState("");
  const [activeNoteId, setActiveNoteId] = useState<string | null>(null);
  const [uploadedFonts, setUploadedFonts] = useState<string[]>([]);
  const officeEditorRef = useRef<HTMLDivElement>(null);
  const noteEditorRef = useRef<HTMLDivElement>(null);
  const savedSelectionRef = useRef<Range | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cloudSaveQueue = useRef<Promise<void>>(Promise.resolve());
  const activeSheet = workbook.sheets.find((sheet) => sheet.id === workbook.activeSheetId) ?? workbook.sheets[0];
  const cells = activeSheet.cells;
  const rowCount = activeSheet.rowCount ?? DEFAULT_ROWS;
  const columnCount = activeSheet.columnCount ?? DEFAULT_COLUMNS;
  const activeNote = notes.find((note) => note.id === activeNoteId) ?? null;
  const visibleNotes = useMemo(() => notes.filter((note) => (note.title + " " + note.body.replace(/<[^>]*>/g, " ")).toLowerCase().includes(notesQuery.toLowerCase().trim())).sort((a, b) => b.updatedAt - a.updatedAt), [notes, notesQuery]);
  const linkedFiles = useMemo(() => [...workbookFiles.map((file) => ({ id: file.id, name: file.name, kind: "spreadsheet" as const, updatedAt: file.updatedAt })), ...documentFiles.map((file) => ({ id: file.id, name: file.title || "Untitled document", kind: "document" as const, updatedAt: file.updatedAt })), ...notes.map((note) => ({ id: note.id, name: note.title || "Untitled note", kind: "note" as const, updatedAt: note.updatedAt }))], [workbookFiles, documentFiles, notes]);
  const displayed = useMemo(() => {
    const result: Record<string, string> = {};
    for (const address of Object.keys(cells)) result[address] = evaluateCell(address, cells, new Set(), { ultraPlus: premiumActive });
    return result;
  }, [cells, premiumActive]);

  const premiumAnalysis = useMemo(() => {
    const numbers = Object.values(displayed)
      .filter((value) => value.trim() !== "" && Number.isFinite(Number(value)))
      .map(Number);
    const sorted = [...numbers].sort((left, right) => left - right);
    const sum = numbers.reduce((total, value) => total + value, 0);
    const average = numbers.length ? sum / numbers.length : 0;
    const middle = Math.floor(sorted.length / 2);
    const median = sorted.length === 0 ? 0 : sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
    const variance = numbers.length ? numbers.reduce((total, value) => total + (value - average) ** 2, 0) / numbers.length : 0;
    return { numericCells: numbers.length, sum, average, median, minimum: sorted[0] ?? 0, maximum: sorted[sorted.length - 1] ?? 0, standardDeviation: Math.sqrt(variance) };
  }, [displayed]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      try { localStorage.setItem(WORKBOOK_FILES_KEY, JSON.stringify(workbookFiles)); localStorage.setItem(ACTIVE_WORKBOOK_KEY, activeWorkbookFile.id); localStorage.setItem(STORAGE_KEY, JSON.stringify(workbook)); localStorage.setItem(WORKBOOK_TITLE_KEY, workbookTitle); setSavedAt("Saved locally"); }
      catch { setSavedAt("Storage unavailable"); }
    }, 250);
    return () => window.clearTimeout(timer);
  }, [workbookFiles, activeWorkbookFile.id, workbook, workbookTitle]);
  useEffect(() => { if (editing) inputRef.current?.focus(); }, [editing]);
  useEffect(() => { localStorage.setItem(NOTES_KEY, JSON.stringify(notes)); }, [notes]);
  useEffect(() => { localStorage.setItem(DOCUMENT_FILES_KEY, JSON.stringify(documentFiles)); localStorage.setItem(ACTIVE_DOCUMENT_KEY, activeDocumentFile.id); localStorage.setItem(OFFICE_KEY, JSON.stringify(office)); }, [documentFiles, activeDocumentFile.id, office]);
  useEffect(() => () => { vaultKey?.fill(0); }, [vaultKey]);
  useEffect(() => {
    if (!cloudSyncEnabled || !vaultKey || !vaultBackup || !accountEmail || !API_BASE) return;
    const snapshot: WorkspaceSnapshot = { version: 1, workbookFiles, activeWorkbookId, documentFiles, activeDocumentId, notes };
    const timer = window.setTimeout(() => {
      setCloudSyncStatus("Saving encrypted copy…");
      const saveTask = cloudSaveQueue.current.catch(() => undefined).then(() => saveEncryptedWorkspace(API_BASE, vaultKey, vaultBackup, snapshot));
      cloudSaveQueue.current = saveTask;
      void saveTask
        .then(() => setCloudSyncStatus("Saved to encrypted cloud"))
        .catch(() => setCloudSyncStatus("Cloud save failed · local copy preserved"));
    }, 700);
    return () => window.clearTimeout(timer);
  }, [cloudSyncEnabled, vaultKey, vaultBackup, accountEmail, workbookFiles, activeWorkbookId, documentFiles, activeDocumentId, notes]);
  useEffect(() => { if (view === "office" && officeEditorRef.current) officeEditorRef.current.innerHTML = office.body; }, [view]);
  useEffect(() => {
    readFontBlobs().then(async (fonts) => {
      const loaded: string[] = [];
      for (const item of fonts) {
        try { const face = new FontFace(item.family, await item.blob.arrayBuffer()); await face.load(); document.fonts.add(face); loaded.push(item.family); }
        catch { /* Keep other fonts available if one file is invalid. */ }
      }
      setUploadedFonts(loaded);
    }).catch(() => { /* Font storage may be unavailable in private browsing. */ });
  }, []);
  useEffect(() => { if (view === "notes" && noteEditorRef.current) noteEditorRef.current.innerHTML = activeNote?.body ?? ""; }, [view, activeNoteId]);

  const enableCloudSync = (key: Uint8Array, backup: Pick<VaultBackup, "keyEnvelope" | "recoveryEnvelope">, snapshot?: WorkspaceSnapshot) => {
    if (snapshot) {
      setWorkbookFiles(snapshot.workbookFiles as WorkbookFile[]);
      setDocumentFiles(snapshot.documentFiles as DocumentFile[]);
      setNotes(snapshot.notes as Note[]);
      if (snapshot.activeWorkbookId) setActiveWorkbookId(snapshot.activeWorkbookId);
      if (snapshot.activeDocumentId) setActiveDocumentId(snapshot.activeDocumentId);
    }
    setVaultKey(key);
    setVaultBackup(backup);
    setCloudSyncEnabled(true);
    setCloudSyncStatus("Preparing encrypted cloud sync…");
  };

  const refreshPremium = async () => {
    setPremiumLoading(true);
    try {
      const session = await getAccountSession();
      if (session?.authenticated === true && (session.account?.email || session.user?.email)) setAccountEmail(session.account?.email || session.user?.email || "");
      setPremiumActive(hasActiveUltraPlus(session));
    } catch {
      setPremiumActive(false);
    } finally {
      setPremiumLoading(false);
    }
  };
  useEffect(() => { void refreshPremium(); }, []);

  const updateSelectedStyle = (patch: Partial<CellStyle>) => setWorkbook((current) => ({ ...current, sheets: current.sheets.map((sheet) => sheet.id === current.activeSheetId ? { ...sheet, styles: { ...(sheet.styles ?? {}), [selected]: { ...(sheet.styles?.[selected] ?? {}), ...patch } } } : sheet) }));
  const selectedStyle = activeSheet.styles?.[selected] ?? {};
  const updateCell = (address: string, value: string) => {
    setWorkbook((current) => ({ ...current, sheets: current.sheets.map((sheet) => sheet.id === current.activeSheetId ? { ...sheet, cells: { ...sheet.cells, [address]: value } } : sheet) }));
  };
  const beginEdit = (address = selected) => { if (readOnly) return; setSelected(address); setFormulaEditing(false); setDraft(cells[address] ?? ""); setEditing(true); };
  const commitEdit = () => { updateCell(selected, draft); setEditing(false); };
  const moveSelection = (rowDelta: number, colDelta: number, from = selected) => {
    const match = /^([A-Z]+)(\d+)$/.exec(from);
    if (!match) return;
    let col = 0;
    for (const char of match[1]) col = col * 26 + char.charCodeAt(0) - 64;
    const row = Number(match[2]);
    const nextCol = Math.max(1, Math.min(columnCount, col + colDelta));
    const nextRow = Math.max(1, Math.min(rowCount, row + rowDelta));
    setSelected(columnName(nextCol - 1) + nextRow);
  };
  const addSheet = () => {
    const sheet = newSheet(`Sheet${workbook.sheets.length + 1}`);
    setWorkbook((current) => ({ sheets: [...current.sheets, sheet], activeSheetId: sheet.id }));
    setSelected("A1");
  };
  const addRows = () => setWorkbook((current) => ({ ...current, sheets: current.sheets.map((sheet) => sheet.id === current.activeSheetId ? { ...sheet, rowCount: Math.min(MAX_ROWS, (sheet.rowCount ?? DEFAULT_ROWS) + 10) } : sheet) }));
  const addColumns = () => setWorkbook((current) => ({ ...current, sheets: current.sheets.map((sheet) => sheet.id === current.activeSheetId ? { ...sheet, columnCount: Math.min(MAX_COLUMNS, (sheet.columnCount ?? DEFAULT_COLUMNS) + 5) } : sheet) }));

  const exportXlsx = async () => {
    const XLSX = await import("xlsx");
    const book = XLSX.utils.book_new();
    workbook.sheets.forEach((sheet) => {
      const rows: Array<Array<string | { f: string }>> = [];
      const count = sheet.rowCount ?? DEFAULT_ROWS;
      const columns = sheet.columnCount ?? DEFAULT_COLUMNS;
      for (let r = 0; r < count; r++) rows.push(Array.from({ length: columns }, (_, c) => {
        const raw = sheet.cells[cellAddress(r, c)] ?? "";
        return raw.startsWith("=") ? { f: raw.slice(1) } : raw;
      }));
      XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), sheet.name.slice(0, 31));
    });
    XLSX.writeFile(book, (workbookTitle || "infinity-sheets") + ".xlsx");
  };
  const importXlsx = async (file?: File, targetWorkbookId?: string, replaceWorkbook = false) => {
    if (!file) return;
    const XLSX = await import("xlsx");
    const book = XLSX.read(await file.arrayBuffer(), { type: "array" });
    const importedSheets: Sheet[] = book.SheetNames.map((sheetName) => {
      const worksheet = book.Sheets[sheetName];
      const imported: CellMap = {};
      let rows = DEFAULT_ROWS, columns = DEFAULT_COLUMNS;
      if (worksheet?.["!ref"]) {
        const range = XLSX.utils.decode_range(worksheet["!ref"]);
        rows = Math.min(MAX_ROWS, Math.max(DEFAULT_ROWS, range.e.r + 1));
        columns = Math.min(MAX_COLUMNS, Math.max(DEFAULT_COLUMNS, range.e.c + 1));
        for (let r = range.s.r; r <= Math.min(range.e.r, MAX_ROWS - 1); r++) for (let c = range.s.c; c <= Math.min(range.e.c, MAX_COLUMNS - 1); c++) {
          const address = XLSX.utils.encode_cell({ r, c });
          const cell = worksheet[address];
          if (!cell) continue;
          if (cell.f) imported[address] = "=" + cell.f;
          else if (cell.v !== undefined && cell.v !== null) imported[address] = String(cell.w ?? cell.v);
        }
      }
      return { ...newSheet(sheetName.slice(0, 31)), cells: imported, rowCount: rows, columnCount: columns };
    });
    if (!importedSheets.length) return;
    const destinationId = targetWorkbookId ?? activeWorkbookFile.id;
    setWorkbookFiles((current) => current.map((item) => item.id === destinationId ? { ...item, workbook: { sheets: replaceWorkbook ? importedSheets : [...item.workbook.sheets, ...importedSheets], activeSheetId: importedSheets[0].id }, updatedAt: Date.now() } : item));
    setSelected("A1"); setView("sheets");
  };
  const handleCellKey = (event: KeyboardEvent<HTMLDivElement>, address: string) => {
    if (readOnly) return;
    if (event.key === "Enter" || event.key === "F2") { event.preventDefault(); beginEdit(address); }
    else if (event.key === "ArrowDown") { event.preventDefault(); moveSelection(1, 0, address); }
    else if (event.key === "ArrowUp") { event.preventDefault(); moveSelection(-1, 0, address); }
    else if (event.key === "ArrowLeft") { event.preventDefault(); moveSelection(0, -1, address); }
    else if (event.key === "ArrowRight") { event.preventDefault(); moveSelection(0, 1, address); }
    else if (event.key === "Delete" || event.key === "Backspace") { event.preventDefault(); updateCell(address, ""); }
    else if (event.key.length === 1 && !event.ctrlKey && !event.metaKey) { setSelected(address); setDraft(event.key); setEditing(true); }
  };
  const captureEditorSelection = (editor: HTMLDivElement | null) => {
    const selection = window.getSelection();
    if (editor && selection?.rangeCount) {
      const range = selection.getRangeAt(0);
      if (editor.contains(range.commonAncestorContainer)) savedSelectionRef.current = range.cloneRange();
    }
  };
  const restoreEditorSelection = (editor: HTMLDivElement) => {
    const selection = window.getSelection();
    const range = savedSelectionRef.current;
    if (selection && range && editor.contains(range.commonAncestorContainer)) {
      editor.focus();
      selection.removeAllRanges();
      selection.addRange(range);
    } else editor.focus();
  };
  const formatDocument = (command: string, value?: string) => {
    const editor = view === "notes" ? noteEditorRef.current : officeEditorRef.current;
    if (editor) restoreEditorSelection(editor);
    document.execCommand(command, false, value);
    if (view === "notes" && editor && activeNoteId) updateActiveNote({ body: editor.innerHTML });
    else if (editor) setOffice((current) => ({ ...current, body: editor.innerHTML }));
  };
  const saveNoteContent = () => {
    if (noteEditorRef.current && activeNoteId) updateActiveNote({ body: noteEditorRef.current.innerHTML });
  };
  const uploadFont = async (file?: File) => {
    if (!file) return;
    const extension = /\.(ttf|otf|woff2?)$/i.exec(file.name)?.[1]?.toLowerCase();
    if (!extension) return;
    const family = file.name.replace(/\.(ttf|otf|woff2?)$/i, "").replace(/[_-]+/g, " ").trim();
    if (!family) return;
    try {
      const face = new FontFace(family, await file.arrayBuffer());
      await face.load();
      document.fonts.add(face);
      await saveFontBlob({ family, blob: file });
      setUploadedFonts((current) => current.includes(family) ? current : [...current, family]);
      applyFontFamily(family);
    } catch { window.alert("This font could not be loaded. Try a valid TTF, OTF, WOFF or WOFF2 file."); }
  };
  const applyFontFamily = (font: string) => {
    const editor = view === "notes" ? noteEditorRef.current : officeEditorRef.current;
    if (!editor || !font.trim()) return;
    restoreEditorSelection(editor);
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return;
    const span = document.createElement("span");
    span.style.fontFamily = font.trim().includes(" ") ? '"' + font.trim() + '"' : font.trim();
    try { range.surroundContents(span); }
    catch { span.appendChild(range.extractContents()); range.insertNode(span); }
    selection.removeAllRanges();
    const nextRange = document.createRange(); nextRange.selectNodeContents(span); selection.addRange(nextRange);
    if (view === "notes" && activeNoteId) updateActiveNote({ body: editor.innerHTML });
    else setOffice((current) => ({ ...current, body: editor.innerHTML }));
  };
  const applyFontSize = (size: string) => {
    const editor = view === "notes" ? noteEditorRef.current : officeEditorRef.current;
    if (!editor) return;
    restoreEditorSelection(editor);
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return;
    const range = selection.getRangeAt(0);
    if (!editor.contains(range.commonAncestorContainer)) return;
    const span = document.createElement("span");
    span.style.fontSize = size + "px";
    try { range.surroundContents(span); }
    catch { span.appendChild(range.extractContents()); range.insertNode(span); }
    selection.removeAllRanges();
    const nextRange = document.createRange(); nextRange.selectNodeContents(span); selection.addRange(nextRange);
    if (view === "notes" && activeNoteId) updateActiveNote({ body: editor.innerHTML });
    else setOffice((current) => ({ ...current, body: editor.innerHTML }));
  };
  const saveOfficeContent = () => {
    if (officeEditorRef.current) setOffice((current) => ({ ...current, body: officeEditorRef.current!.innerHTML }));
  };
  const downloadBlob = (blob: Blob, filename: string) => {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = filename; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const exportOffice = (format: "doc" | "html" | "txt") => {
    const title = office.title.trim() || "Untitled document";
    const body = officeEditorRef.current?.innerHTML ?? office.body;
    const safeTitle = title.replace(/[\\\\/:*?"<>|]+/g, "-");
    if (format === "txt") {
      const text = officeEditorRef.current?.innerText ?? body.replace(/<[^>]+>/g, " ");
      downloadBlob(new Blob([text], { type: "text/plain;charset=utf-8" }), safeTitle + ".txt");
      return;
    }
    const html = `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>body{font-family:Arial,sans-serif;line-height:1.55;max-width:800px;margin:48px auto;padding:0 24px}h1,h2,h3{line-height:1.2}table{border-collapse:collapse}td,th{border:1px solid #999;padding:6px}</style></head><body><h1>${escapeHtml(title)}</h1>${body}</body></html>`;
    downloadBlob(new Blob([html], { type: format === "doc" ? "application/msword" : "text/html" }), safeTitle + (format === "doc" ? ".doc" : ".html"));
  };
  const exportDocx = async () => {
    const title = office.title.trim() || "Untitled document";
    const body = officeEditorRef.current?.innerHTML ?? office.body;
    const safeTitle = title.replace(/[\\\\/:*?"<>|]+/g, "-");
    try {
      const blob = await createDocx(title, body);
      downloadBlob(blob, safeTitle + ".docx");
    } catch (error) {
      console.error("DOCX export failed:", error);
      window.alert("The Word document could not be created. Please try again.");
    }
  };
  const printOffice = () => {
    saveOfficeContent();
    const body = officeEditorRef.current?.innerHTML ?? office.body;
    const popup = window.open("", "_blank");
    if (!popup) return;
    popup.document.write(`<!doctype html><html><head><title>${escapeHtml(office.title)}</title><style>body{font-family:Arial,sans-serif;line-height:1.6;margin:2cm} @media print{body{margin:0}}</style></head><body><h1>${escapeHtml(office.title)}</h1>${body}</body></html>`);
    popup.document.close(); popup.focus(); popup.print();
  };
  const exportCsv = () => {
    const quote = (value: string) => /[",\\r\\n]/.test(value) ? '"' + value.replace(/"/g, '""') + '"' : value;
    const lines = Array.from({ length: rowCount }, (_, r) => Array.from({ length: columnCount }, (_, c) => quote(cells[cellAddress(r, c)] ?? "")).join(","));
    downloadBlob(new Blob(["\\uFEFF" + lines.join("\\r\\n")], { type: "text/csv;charset=utf-8" }), activeSheet.name + ".csv");
  };
  const importDocument = async (file?: File) => {
    if (!file) return;
    const raw = await file.text();
    const isHtml = /\.html?$/i.test(file.name);
    const body = isHtml ? sanitizeImportedHtml(raw) : raw.split(/\r?\n/).map((line) => "<p>" + escapeHtml(line) + "</p>").join("");
    const title = file.name.replace(/\.[^.]+$/, "") || "Imported document";
    const documentFile = { id: crypto.randomUUID(), title, body, updatedAt: Date.now() };
    setDocumentFiles((current) => [...current, documentFile]);
    setActiveDocumentId(documentFile.id);
    setView("office");
  };
  const createNote = () => {
    const note: Note = { id: crypto.randomUUID(), title: "New note", body: "", updatedAt: Date.now() };
    setNotes((current) => [note, ...current]); setActiveNoteId(note.id);
  };
  const updateActiveNote = (patch: Partial<Note>) => {
    if (!activeNoteId) return;
    setNotes((current) => current.map((note) => note.id === activeNoteId ? { ...note, ...patch, updatedAt: Date.now() } : note));
  };

  if (authOpen) return <AuthScreen onClose={() => setAuthOpen(false)} onAuthenticated={(email) => { setVaultKey(null); setVaultBackup(null); setCloudSyncEnabled(false); setCloudSyncStatus("Cloud sync off"); setAccountEmail(email); setAuthOpen(false); void refreshPremium(); }} />;

  return (
    <main className={readOnly ? "app-shell read-only-mode" : "app-shell"}>
      <header className="topbar">
        <div className="brand-mark">∞</div>
        <div className="brand-copy"><strong>INFINITY SHEETS</strong><span>Workspace for your work</span></div>
        <nav className="workspace-nav" aria-label="Workspace">
          <button className={view === "sheets" ? "nav-tab nav-active" : "nav-tab"} onClick={() => setView("sheets")}>Sheets</button>
          <button className={view === "office" ? "nav-tab nav-active" : "nav-tab"} onClick={() => setView("office")}>Office</button>
          <button className={view === "notes" ? "nav-tab nav-active" : "nav-tab"} onClick={() => setView("notes")}>Notes 📝</button>
          <button className={view === "files" ? "nav-tab nav-active" : "nav-tab"} onClick={() => setView("files")}>Files</button>
          <button className={view === "vault" ? "nav-tab nav-active" : "nav-tab"} onClick={() => setView("vault")}>Security</button>
          <button className={view === "premium" ? "nav-tab nav-active premium-nav-tab" : "nav-tab premium-nav-tab"} onClick={() => setView("premium")}>ULTRA PLUS</button>
        </nav>
        <div className="top-actions">
          <button className="toolbar-button" onClick={() => setAuthOpen(true)}>{accountEmail || "Sign in"}</button>
          {view !== "files" && <button className="toolbar-button" onClick={() => setReadOnly((value) => !value)}>{readOnly ? "Enable editing" : "Read only"}</button>}
          {view === "sheets" && <><span className="save-status"><i />{savedAt} · {cloudSyncStatus}</span><label className="toolbar-button import-button">Import<input type="file" accept=".xlsx,.xls,.csv" onChange={(event) => importXlsx(event.target.files?.[0])} /></label><button className="toolbar-button" onClick={exportCsv}>Export CSV</button><button className="toolbar-button primary-button" onClick={exportXlsx}>Export .xlsx</button></>}
        </div>
      </header>

      {view === "sheets" && <><fieldset className="editor-fieldset" disabled={readOnly}>
        <section className="workbook-heading"><div><span className="eyebrow">WORKBOOK</span><h1>{workbookTitle}</h1></div><span className="offline-label"><i /> Offline-ready</span></section>
        <section className="formula-toolbar"><div className="name-box">{selected}</div><div className="fx-mark">fx</div>
          <input aria-label="Formula bar" value={formulaEditing ? draft : (cells[selected] ?? "")}
            onChange={(event) => { setDraft(event.target.value); setFormulaEditing(true); }}
            onFocus={() => { if (!formulaEditing) setDraft(cells[selected] ?? ""); setFormulaEditing(true); }}
            onBlur={() => { if (formulaEditing) { updateCell(selected, draft); setFormulaEditing(false); } }}
            onKeyDown={(event) => { if (event.key === "Enter") { updateCell(selected, draft); setFormulaEditing(false); } if (event.key === "Escape") setFormulaEditing(false); }} />
        </section>
        <div className="cell-format-toolbar" role="toolbar" aria-label="Cell formatting">
          <button className={selectedStyle.bold ? "format-active" : ""} onClick={() => updateSelectedStyle({ bold: !selectedStyle.bold })} aria-label="Bold"><strong>B</strong></button>
          <button className={selectedStyle.italic ? "format-active" : ""} onClick={() => updateSelectedStyle({ italic: !selectedStyle.italic })} aria-label="Italic"><em>I</em></button>
          <label>Text <input type="color" aria-label="Cell text colour" value={selectedStyle.color ?? "#28344a"} onChange={(event) => updateSelectedStyle({ color: event.target.value })} /></label>
          <label>Fill <input type="color" aria-label="Cell background colour" value={selectedStyle.background ?? "#ffffff"} onChange={(event) => updateSelectedStyle({ background: event.target.value })} /></label>
          <select aria-label="Cell alignment" value={selectedStyle.align ?? "left"} onChange={(event) => updateSelectedStyle({ align: event.target.value as CellStyle["align"] })}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>
          <select aria-label="Number format" value={selectedStyle.format ?? "general"} onChange={(event) => updateSelectedStyle({ format: event.target.value as CellStyle["format"] })}><option value="general">General</option><option value="number">Number</option><option value="currency">Currency (₦)</option><option value="percent">Percent</option></select>
          <button onClick={() => setWorkbook((current) => ({ ...current, sheets: current.sheets.map((sheet) => { if (sheet.id !== current.activeSheetId) return sheet; const styles = { ...(sheet.styles ?? {}) }; delete styles[selected]; return { ...sheet, styles }; }) }))}>Clear style</button>
        </div>
        <details className="formula-guide">
          <summary>Formula guide · supported functions</summary>
          <div className="formula-guide-content">
            <p><strong>Math:</strong> ABS, ROUND, ROUNDUP, ROUNDDOWN, SQRT, POWER, MOD, INT, SIGN, PI, EXP, LN, LOG10, CEILING, FLOOR.</p>
            <p><strong>Statistics:</strong> SUM, AVERAGE, MIN, MAX, MEDIAN, PRODUCT.</p>
            <p><strong>Examples:</strong> <code>=SUM(B2:B10)</code> · <code>=ROUND(A1,2)</code> · <code>=POWER(2,3)</code> · <code>=MEDIAN(4,8,10)</code></p>
            <p>Use cell references such as <code>=A1+B2</code> and parentheses to control calculation order.</p>
            <p><strong>ULTRA PLUS:</strong> COUNT, SUMSQ, STDEV, STDEVP, VAR, VARP, LARGE, SMALL, GEOMEAN and HARMEAN. These functions require an active, server-verified subscription.</p>
          </div>
        </details>
        <section className="sheet-panel" aria-label="Spreadsheet grid"><div className="grid-scroll"><table className="sheet-grid">
          <thead><tr><th className="corner-cell" />{Array.from({ length: columnCount }, (_, c) => <th key={c}>{columnName(c)}</th>)}</tr></thead>
          <tbody>{Array.from({ length: rowCount }, (_, r) => <tr key={r}><th className="row-heading">{r + 1}</th>
            {Array.from({ length: columnCount }, (_, c) => { const address = cellAddress(r, c); const isSelected = selected === address;
              return <td key={address} style={{ fontWeight: activeSheet.styles?.[address]?.bold ? 700 : undefined, fontStyle: activeSheet.styles?.[address]?.italic ? "italic" : undefined, color: activeSheet.styles?.[address]?.color, backgroundColor: activeSheet.styles?.[address]?.background, textAlign: activeSheet.styles?.[address]?.align }} className={isSelected ? "selected-cell" : ""} onClick={() => { setSelected(address); setEditing(false); }}
                onDoubleClick={() => beginEdit(address)} tabIndex={isSelected ? 0 : -1} onKeyDown={(event) => handleCellKey(event, address)}>
                {isSelected && editing ? <input ref={inputRef} className="cell-editor" value={draft} onChange={(event) => setDraft(event.target.value)}
                  onBlur={commitEdit} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); commitEdit(); moveSelection(1, 0); } if (event.key === "Escape") { event.preventDefault(); setEditing(false); } event.stopPropagation(); }} />
                  : <span>{formatCellValue(displayed[address] ?? "", activeSheet.styles?.[address]?.format)}</span>}
              </td>;
            })}</tr>)}</tbody>
        </table></div>
          <footer className="sheet-footer"><div className="sheet-tabs">{workbook.sheets.map((sheet) => <button key={sheet.id} className={sheet.id === activeSheet.id ? "sheet-tab active-tab" : "sheet-tab"}
            onClick={() => { setWorkbook((current) => ({ ...current, activeSheetId: sheet.id })); setSelected("A1"); setEditing(false); }}>{sheet.name}</button>)}
            <button className="add-sheet" onClick={addSheet} aria-label="Add sheet">+</button></div>
            <div className="grid-actions"><button onClick={addRows} disabled={rowCount >= MAX_ROWS}>+ 10 rows</button><button onClick={addColumns} disabled={columnCount >= MAX_COLUMNS}>+ 5 columns</button></div>
            <span className="sheet-count">{rowCount} rows × {columnCount} columns</span>
          </footer>
        </section><div className="bottom-note">Changes are stored on this device. Keep a downloaded .xlsx copy for backup.</div></fieldset>{readOnly && <p className="read-only-notice">Read-only view · Editing is disabled.</p>}
      </>}

      {view === "office" && <fieldset className="editor-fieldset" disabled={readOnly}><section className="product-workspace"><div className="workspace-heading"><div><span className="eyebrow">OFFICE</span><h1>Document editor</h1><p>Create and edit formatted documents.</p></div><span className="local-chip">Saved on this device</span></div>
        <div className="document-paper"><input className="document-title" aria-label="Document title" value={office.title} onChange={(event) => setOffice((current) => ({ ...current, title: event.target.value }))} placeholder="Document title" />
          <div className="document-toolbar" role="toolbar" aria-label="Document formatting">
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("bold")} aria-label="Bold"><strong>B</strong></button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("italic")} aria-label="Italic"><em>I</em></button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("underline")} aria-label="Underline"><u>U</u></button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("strikeThrough")} aria-label="Strikethrough"><s>S</s></button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("subscript")} aria-label="Subscript">x₂</button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("superscript")} aria-label="Superscript">x²</button>
            <span className="toolbar-divider" />
            <select className="font-picker" aria-label="Font family" defaultValue="Arial" onChange={(event) => applyFontFamily(event.target.value)}>
              {[...new Set(["Arial","Arial Black","Arial Narrow","Baskerville","Book Antiqua","Calibri","Cambria","Candara","Century Gothic","Comic Sans MS","Consolas","Courier New","DejaVu Sans","Franklin Gothic Medium","Futura","Garamond","Georgia","Helvetica","Impact","Inter","Liberation Sans","Lucida Console","Lucida Sans","Montserrat","Noto Sans","Noto Serif","Optima","Palatino Linotype","Roboto","Rockwell","Segoe UI","Tahoma","Times New Roman","Trebuchet MS","Verdana","system-ui","serif","sans-serif","monospace", ...uploadedFonts])].map((font) => <option key={font} value={font}>{font}</option>)}
            </select>
            <label className="color-control" title="Text color">Text <input type="color" aria-label="Text color" defaultValue="#243047" onChange={(event) => formatDocument("foreColor", event.target.value)} /></label><label className="color-control" title="Highlight color">Highlight <input type="color" aria-label="Highlight color" defaultValue="#fff2a8" onChange={(event) => formatDocument("hiliteColor", event.target.value)} /></label>
            <label className="font-upload">Add font<input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={(event) => { uploadFont(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
            <input className="custom-font-input" aria-label="Custom font family" placeholder="Custom font…" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyFontFamily(event.currentTarget.value.trim()); } }} />
            <select className="font-picker size-picker" aria-label="Font size" defaultValue="" onChange={(event) => { if (event.target.value) applyFontSize(event.target.value); }}>
              <option value="" disabled>Size</option>{["8","9","10","11","12","14","16","18","20","22","24","28","32","36","48","60","72"].map((size) => <option key={size} value={size}>{size}px</option>)}
            </select>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("formatBlock", "h1")}>Heading</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("formatBlock", "h2")}>Subheading</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("formatBlock", "p")}>Normal</button>
            <span className="toolbar-divider" />
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("insertUnorderedList")}>• List</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("insertOrderedList")}>1. List</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyLeft")}>Left</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyCenter")}>Center</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyRight")}>Right</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyFull")}>Justify</button>
            <span className="toolbar-divider" />
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("undo")}>Undo</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("redo")}>Redo</button>
            <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("insertHTML", "<table><tbody><tr><th>Heading 1</th><th>Heading 2</th><th>Heading 3</th></tr><tr><td>Cell</td><td>Cell</td><td>Cell</td></tr><tr><td>Cell</td><td>Cell</td><td>Cell</td></tr></tbody></table><p></p>")}>Insert table</button>
          </div>
          <div ref={officeEditorRef} className="document-editor rich-document-editor" contentEditable={!readOnly} suppressContentEditableWarning role="textbox" aria-label="Document content" aria-multiline="true" data-placeholder="Start writing your document..." onInput={saveOfficeContent} onMouseUp={() => captureEditorSelection(officeEditorRef.current)} onKeyUp={() => captureEditorSelection(officeEditorRef.current)} onBlur={() => captureEditorSelection(officeEditorRef.current)} />
          <div className="document-export"><span>Saved on this device</span><div><button onClick={() => exportOffice("txt")}>.txt</button><button onClick={() => exportOffice("html")}>.html</button><button onClick={exportDocx}>.docx</button><button onClick={() => exportOffice("doc")}>Legacy .doc</button><button className="primary-button" onClick={printOffice}>Print / PDF</button></div></div>
        </div>
      </section></fieldset>}

      {view === "notes" && <fieldset className="editor-fieldset" disabled={readOnly}><section className="product-workspace"><div className="workspace-heading"><div><span className="eyebrow">NOTES</span><h1>Your notes</h1><p>Capture ideas and keep quick notes in one place.</p></div><button className="toolbar-button primary-button" onClick={createNote}>+ New note</button></div>
        <div className="notes-layout"><aside className="notes-list"><input className="notes-search" aria-label="Search notes" placeholder="Search notes…" value={notesQuery} onChange={(event) => setNotesQuery(event.target.value)} />{notes.length === 0 ? <p className="empty-notes">No notes yet. Create your first note.</p> : visibleNotes.length === 0 ? <p className="empty-notes">No notes match your search.</p> : visibleNotes.map((note) => <button key={note.id} className={note.id === activeNoteId ? "note-item note-active" : "note-item"} onClick={() => setActiveNoteId(note.id)}><strong>{note.title || "Untitled note"}</strong><span>{note.body.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").slice(0, 75) || "Empty note"}</span></button>)}</aside>
          <div className="note-editor-panel">{activeNote ? <><input className="document-title" aria-label="Note title" value={activeNote.title} onChange={(event) => updateActiveNote({ title: event.target.value })} /><div className="document-toolbar note-toolbar" role="toolbar" aria-label="Note formatting">
              <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("bold")}><strong>B</strong></button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("italic")}><em>I</em></button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("underline")}><u>U</u></button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("strikeThrough")}><s>S</s></button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("subscript")}>x₂</button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("superscript")}>x²</button>
              <select className="font-picker" aria-label="Note font family" defaultValue="Arial" onChange={(event) => applyFontFamily(event.target.value)}>{[...new Set(["Arial","Arial Black","Arial Narrow","Baskerville","Book Antiqua","Calibri","Cambria","Candara","Century Gothic","Comic Sans MS","Consolas","Courier New","DejaVu Sans","Franklin Gothic Medium","Futura","Garamond","Georgia","Helvetica","Impact","Inter","Liberation Sans","Lucida Console","Lucida Sans","Montserrat","Noto Sans","Noto Serif","Optima","Palatino Linotype","Roboto","Rockwell","Segoe UI","Tahoma","Times New Roman","Trebuchet MS","Verdana","serif","sans-serif","monospace", ...uploadedFonts])].map((font) => <option key={font} value={font}>{font}</option>)}</select>
              <label className="color-control" title="Text color">Text <input type="color" aria-label="Note text color" defaultValue="#243047" onChange={(event) => formatDocument("foreColor", event.target.value)} /></label><label className="color-control" title="Highlight color">Highlight <input type="color" aria-label="Note highlight color" defaultValue="#fff2a8" onChange={(event) => formatDocument("hiliteColor", event.target.value)} /></label>
              <label className="font-upload">Add font<input type="file" accept=".ttf,.otf,.woff,.woff2" onChange={(event) => { uploadFont(event.target.files?.[0]); event.currentTarget.value = ""; }} /></label>
              <input className="custom-font-input" aria-label="Custom note font" placeholder="Custom font…" onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); applyFontFamily(event.currentTarget.value.trim()); } }} />
              <select className="font-picker size-picker" aria-label="Note font size" defaultValue="" onChange={(event) => { if (event.target.value) applyFontSize(event.target.value); }}><option value="" disabled>Size</option>{["8","9","10","11","12","14","16","18","20","22","24","28","32","36","48","60","72"].map((size) => <option key={size} value={size}>{size}px</option>)}</select>
              <button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("insertUnorderedList")}>• List</button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("insertOrderedList")}>1. List</button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyLeft")}>Left</button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyCenter")}>Center</button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyRight")}>Right</button><button onMouseDown={(event) => event.preventDefault()} onClick={() => formatDocument("justifyFull")}>Justify</button>
            </div>
            <div ref={noteEditorRef} className="document-editor rich-document-editor note-rich-editor" contentEditable={!readOnly} suppressContentEditableWarning role="textbox" aria-label="Note content" aria-multiline="true" data-placeholder="Write your note..." onInput={saveNoteContent} onMouseUp={() => captureEditorSelection(noteEditorRef.current)} onKeyUp={() => captureEditorSelection(noteEditorRef.current)} onBlur={() => captureEditorSelection(noteEditorRef.current)} /><button className="delete-note" onClick={() => { setNotes((current) => current.filter((note) => note.id !== activeNoteId)); setActiveNoteId(null); }}>Delete note</button></> : <p className="empty-notes">Select a note or create a new one.</p>}</div>
        </div>
      </section></fieldset>}
      {view === "premium" && <PremiumScreen active={premiumActive} loading={premiumLoading} accountEmail={accountEmail} analysis={premiumAnalysis} onSignIn={() => setAuthOpen(true)} onRefresh={() => { void refreshPremium(); }} />}
      {view === "vault" && <VaultScreen accountEmail={accountEmail} onSignIn={() => setAuthOpen(true)} onEnableCloudSync={enableCloudSync} />}
      {view === "files" && <FileManager linkedFiles={linkedFiles} onOpenLinked={(file, mode) => { setReadOnly(mode === "view"); if (file.kind === "spreadsheet") { setActiveWorkbookId(file.id); setView("sheets"); } else if (file.kind === "document") { setActiveDocumentId(file.id); setView("office"); } else { setActiveNoteId(file.id); setView("notes"); } }} onRenameLinked={(file, name) => { if (file.kind === "spreadsheet") setWorkbookFiles((current) => current.map((item) => item.id === file.id ? { ...item, name, updatedAt: Date.now() } : item)); else if (file.kind === "document") setDocumentFiles((current) => current.map((item) => item.id === file.id ? { ...item, title: name, updatedAt: Date.now() } : item)); else setNotes((current) => current.map((note) => note.id === file.id ? { ...note, title: name, updatedAt: Date.now() } : note)); }} onDeleteLinked={(file) => { if (file.kind === "spreadsheet") { const remaining = workbookFiles.filter((item) => item.id !== file.id); const next = remaining.length ? remaining : [{ id: crypto.randomUUID(), name: "Untitled workbook", workbook: emptyWorkbook(), updatedAt: Date.now() }]; setWorkbookFiles(next); if (activeWorkbookId === file.id) setActiveWorkbookId(next[0].id); setSelected("A1"); } else if (file.kind === "document") { const remaining = documentFiles.filter((item) => item.id !== file.id); const next = remaining.length ? remaining : [{ id: crypto.randomUUID(), title: "Untitled document", body: "", updatedAt: Date.now() }]; setDocumentFiles(next); if (activeDocumentId === file.id) setActiveDocumentId(next[0].id); } else { setNotes((current) => current.filter((note) => note.id !== file.id)); if (activeNoteId === file.id) setActiveNoteId(null); } }} onDuplicateLinked={(file) => { if (file.kind === "spreadsheet") { const original = workbookFiles.find((item) => item.id === file.id); if (original) { const copy = { ...original, id: crypto.randomUUID(), name: original.name + " copy", workbook: (() => { const sheets = original.workbook.sheets.map((sheet) => ({ ...sheet, id: crypto.randomUUID(), cells: { ...sheet.cells }, styles: { ...(sheet.styles ?? {}) } })); return { ...original.workbook, sheets, activeSheetId: sheets[0].id }; })(), updatedAt: Date.now() }; setWorkbookFiles((current) => [...current, copy]); return copy.id; } } else if (file.kind === "document") { const original = documentFiles.find((item) => item.id === file.id); if (original) { const copy = { ...original, id: crypto.randomUUID(), title: original.title + " copy", updatedAt: Date.now() }; setDocumentFiles((current) => [...current, copy]); return copy.id; } } else { const original = notes.find((note) => note.id === file.id); if (original) { const copy = { ...original, id: crypto.randomUUID(), title: original.title + " copy", updatedAt: Date.now() }; setNotes((current) => [copy, ...current]); return copy.id; } } return undefined; }} onCreateSpreadsheet={() => { setReadOnly(false); const file = { id: crypto.randomUUID(), name: "Untitled workbook", workbook: emptyWorkbook(), updatedAt: Date.now() }; setWorkbookFiles((current) => [...current, file]); setActiveWorkbookId(file.id); setView("sheets"); }} onCreateDocument={() => { setReadOnly(false); const file = { id: crypto.randomUUID(), title: "Untitled document", body: "", updatedAt: Date.now() }; setDocumentFiles((current) => [...current, file]); setActiveDocumentId(file.id); setView("office"); }} onCreateNote={() => { setReadOnly(false); const note = { id: crypto.randomUUID(), title: "New note", body: "", updatedAt: Date.now() }; setNotes((current) => [note, ...current]); setActiveNoteId(note.id); setView("notes"); }} onImportSpreadsheet={(file, mode) => { setReadOnly(mode === "view"); const workbookFile = { id: crypto.randomUUID(), name: file.name.replace(/\.[^.]+$/, "") || "Imported workbook", workbook: emptyWorkbook(), updatedAt: Date.now() }; setWorkbookFiles((current) => [...current, workbookFile]); setActiveWorkbookId(workbookFile.id); void importXlsx(file, workbookFile.id, true); setView("sheets"); }} onImportDocument={(file, mode) => { setReadOnly(mode === "view"); void importDocument(file); }} />}
    </main>
  );
}
