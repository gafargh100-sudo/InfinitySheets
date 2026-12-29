export type CellMap = Record<string, string>;

const CELL_RE = /^([A-Z]+)([1-9][0-9]*)$/;

function columnNumber(label: string): number {
  let value = 0;
  for (const char of label) value = value * 26 + char.charCodeAt(0) - 64;
  return value;
}

function columnLabel(value: number): string {
  let result = "";
  while (value > 0) {
    value--;
    result = String.fromCharCode(65 + (value % 26)) + result;
    value = Math.floor(value / 26);
  }
  return result;
}

function expandRange(start: string, end: string): string[] {
  const a = CELL_RE.exec(start);
  const b = CELL_RE.exec(end);
  if (!a || !b) throw new Error("#REF!");
  const c1 = columnNumber(a[1]);
  const c2 = columnNumber(b[1]);
  const r1 = Number(a[2]);
  const r2 = Number(b[2]);
  if (Math.abs(c2 - c1) > 200 || Math.abs(r2 - r1) > 200) throw new Error("#REF!");
  const cells: string[] = [];
  for (let row = Math.min(r1, r2); row <= Math.max(r1, r2); row++) {
    for (let col = Math.min(c1, c2); col <= Math.max(c1, c2); col++) {
      cells.push(columnLabel(col) + row);
    }
  }
  return cells;
}

type Token = { type: "number" | "cell" | "name" | "operator"; value: string };

const ULTRA_PLUS_FUNCTIONS = new Set(["COUNT", "STDEV", "STDEVP", "VAR", "VARP", "LARGE", "SMALL", "SUMSQ", "GEOMEAN", "HARMEAN"]);
export type FormulaOptions = { ultraPlus?: boolean };

const ULTRA_PLUS_FUNCTIONS = new Set(["COUNT", "STDEV", "STDEVP", "VAR", "VARP", "LARGE", "SMALL", "SUMSQ", "GEOMEAN", "HARMEAN"]);
export type FormulaOptions = { ultraPlus?: boolean };

function tokenize(source: string): Token[] {
  const tokens: Token[] = [];
  const pattern = /\s*(?:(\d+(?:\.\d*)?|\.\d+)|([A-Za-z]+[1-9][0-9]*)|([A-Za-z]+)|([()+\-*/, :]))/gy;
  let position = 0;
  while (position < source.length) {
    pattern.lastIndex = position;
    const match = pattern.exec(source);
    if (!match) throw new Error("#VALUE!");
    position = pattern.lastIndex;
    if (match[1]) tokens.push({ type: "number", value: match[1] });
    else if (match[2]) {
      const following = source.slice(position).trimStart()[0];
      tokens.push(following === "("
        ? { type: "name", value: match[2].toUpperCase() }
        : { type: "cell", value: match[2].toUpperCase() });
    }
    else if (match[3]) tokens.push({ type: "name", value: match[3].toUpperCase() });
    else if (match[4]) {
      const value = match[4].trim();
      if (value) tokens.push({ type: "operator", value });
    }
  }
  return tokens;
}

class FormulaParser {
  private index = 0;
  constructor(
    private readonly tokens: Token[],
    private readonly readCell: (address: string) => number,
    private readonly options: FormulaOptions = {}
  ) {}

  parse(): number {
    const value = this.expression();
    if (this.index !== this.tokens.length || !Number.isFinite(value)) throw new Error("#VALUE!");
    return value;
  }

  private peek(value?: string): Token | undefined {
    const token = this.tokens[this.index];
    return value === undefined || token?.value === value ? token : undefined;
  }

  private take(): Token {
    const token = this.tokens[this.index++];
    if (!token) throw new Error("#VALUE!");
    return token;
  }

  private expression(): number {
    let value = this.term();
    while (this.peek("+") || this.peek("-")) {
      const operator = this.take().value;
      const right = this.term();
      value = operator === "+" ? value + right : value - right;
    }
    return value;
  }

  private term(): number {
    let value = this.factor();
    while (this.peek("*") || this.peek("/")) {
      const operator = this.take().value;
      const right = this.factor();
      if (operator === "/" && right === 0) throw new Error("#DIV/0!");
      value = operator === "*" ? value * right : value / right;
    }
    return value;
  }

  private factor(): number {
    if (this.peek("+")) { this.take(); return this.factor(); }
    if (this.peek("-")) { this.take(); return -this.factor(); }
    if (this.peek("(")) {
      this.take();
      const value = this.expression();
      if (!this.peek(")")) throw new Error("#VALUE!");
      this.take();
      return value;
    }
    const token = this.take();
    if (token.type === "number") return Number(token.value);
    if (token.type === "cell") return this.readCell(token.value);
    if (token.type === "name") return this.functionCall(token.value);
    throw new Error("#VALUE!");
  }

  private functionCall(name: string): number {
    if (!this.peek("(")) throw new Error("#NAME?");
    if (ULTRA_PLUS_FUNCTIONS.has(name) && this.options.ultraPlus !== true) throw new Error("#PREMIUM!");
    this.take();
    const values: number[] = [];
    if (!this.peek(")")) {
      while (true) {
        if (this.peek()?.type === "cell" && this.tokens[this.index + 1]?.value === ":") {
          const start = this.take().value;
          this.take();
          const end = this.take();
          if (end.type !== "cell") throw new Error("#REF!");
          values.push(...expandRange(start, end.value).map(this.readCell));
        } else {
          values.push(this.expression());
        }
        if (!this.peek(",")) break;
        this.take();
      }
    }
    if (!this.peek(")")) throw new Error("#VALUE!");
    this.take();
    switch (name) {
      case "SUM": return values.reduce((sum, value) => sum + value, 0);
      case "AVERAGE": return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0;
      case "MIN": return values.length ? Math.min(...values) : 0;
      case "MAX": return values.length ? Math.max(...values) : 0;
      case "ABS": if (values.length !== 1) throw new Error("#VALUE!"); return Math.abs(values[0]);
      case "ROUND": if (values.length < 1 || values.length > 2) throw new Error("#VALUE!"); { const digits = values[1] ?? 0; const factor = 10 ** Math.max(-10, Math.min(10, digits)); return Math.round((values[0] + Number.EPSILON) * factor) / factor; }
      case "PRODUCT": return values.reduce((product, value) => product * value, 1);
      case "SQRT": if (values.length !== 1 || values[0] < 0) throw new Error("#NUM!"); return Math.sqrt(values[0]);
      case "POWER": if (values.length !== 2) throw new Error("#VALUE!"); { const result = values[0] ** values[1]; if (!Number.isFinite(result)) throw new Error("#NUM!"); return result; }
      case "MOD": if (values.length !== 2) throw new Error("#VALUE!"); if (values[1] === 0) throw new Error("#DIV/0!"); return values[0] % values[1];
      case "INT": if (values.length !== 1) throw new Error("#VALUE!"); return Math.floor(values[0]);
      case "SIGN": if (values.length !== 1) throw new Error("#VALUE!"); return Math.sign(values[0]);
      case "PI": if (values.length !== 0) throw new Error("#VALUE!"); return Math.PI;
      case "EXP": if (values.length !== 1) throw new Error("#VALUE!"); { const result = Math.exp(values[0]); if (!Number.isFinite(result)) throw new Error("#NUM!"); return result; }
      case "LN": if (values.length !== 1 || values[0] <= 0) throw new Error("#NUM!"); return Math.log(values[0]);
      case "LOG10": if (values.length !== 1 || values[0] <= 0) throw new Error("#NUM!"); return Math.log10(values[0]);
      case "MEDIAN": if (!values.length) return 0; { const sorted = [...values].sort((a, b) => a - b); const middle = Math.floor(sorted.length / 2); return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2; }
      case "ROUNDUP": if (values.length < 1 || values.length > 2) throw new Error("#VALUE!"); { const factor = 10 ** Math.max(-10, Math.min(10, values[1] ?? 0)); return Math.sign(values[0]) * Math.ceil(Math.abs(values[0] * factor)) / factor; }
      case "ROUNDDOWN": if (values.length < 1 || values.length > 2) throw new Error("#VALUE!"); { const factor = 10 ** Math.max(-10, Math.min(10, values[1] ?? 0)); return Math.sign(values[0]) * Math.floor(Math.abs(values[0] * factor)) / factor; }
      case "CEILING": if (values.length !== 2 || values[1] <= 0) throw new Error("#NUM!"); return Math.ceil(values[0] / values[1]) * values[1];
      case "FLOOR": if (values.length !== 2 || values[1] <= 0) throw new Error("#NUM!"); return Math.floor(values[0] / values[1]) * values[1];
      case "COUNT": return values.length;
      case "SUMSQ": return values.reduce((sum, value) => sum + value * value, 0);
      case "STDEV": case "STDEVP": case "VAR": case "VARP": {
        if (!values.length || ((name === "STDEV" || name === "VAR") && values.length < 2)) throw new Error("#DIV/0!");
        const mean = values.reduce((sum, value) => sum + value, 0) / values.length;
        const divisor = name === "STDEV" || name === "VAR" ? values.length - 1 : values.length;
        const variance = values.reduce((sum, value) => sum + (value - mean) ** 2, 0) / divisor;
        return name === "STDEV" || name === "STDEVP" ? Math.sqrt(variance) : variance;
      }
      case "LARGE": case "SMALL": {
        if (values.length < 2 || !Number.isInteger(values[values.length - 1]) || values[values.length - 1] < 1 || values[values.length - 1] >= values.length) throw new Error("#NUM!");
        const rank = values.pop()!;
        const sorted = [...values].sort((a, b) => name === "LARGE" ? b - a : a - b);
        return sorted[rank - 1];
      }
      case "GEOMEAN": {
        if (!values.length || values.some((value) => value <= 0)) throw new Error("#NUM!");
        return Math.exp(values.reduce((sum, value) => sum + Math.log(value), 0) / values.length);
      }
      case "HARMEAN": {
        if (!values.length || values.some((value) => value <= 0)) throw new Error("#NUM!");
        return values.length / values.reduce((sum, value) => sum + 1 / value, 0);
      }
      default: throw new Error("#NAME?");
    }
  }
}

export function evaluateCell(
  address: string,
  cells: CellMap,
  stack: Set<string> = new Set(),
  options: FormulaOptions = {}
): string {
  const key = address.toUpperCase();
  const raw = cells[key] ?? "";
  if (!raw.startsWith("=")) return raw;
  if (stack.has(key)) return "#CIRCULAR!";
  const nextStack = new Set(stack);
  nextStack.add(key);
  try {
    const tokens = tokenize(raw.slice(1));
    const parser = new FormulaParser(tokens, (reference) => {
      const result = evaluateCell(reference, cells, nextStack, options);
      if (result.startsWith("#")) throw new Error(result);
      if (result.trim() === "") return 0;
      const number = Number(result);
      if (!Number.isFinite(number)) throw new Error("#VALUE!");
      return number;
    }, options);
    const value = parser.parse();
    return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(10)));
  } catch (error) {
    return error instanceof Error ? error.message : "#ERROR!";
  }
}

export function cellAddress(row: number, column: number): string {
  return columnLabel(column + 1) + (row + 1);
}
