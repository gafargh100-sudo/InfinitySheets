import {
  AlignmentType,
  BorderStyle,
  Document,
  HeadingLevel,
  Packer,
  Paragraph,
  ShadingType,
  Table,
  TableCell,
  TableRow,
  TextRun,
  WidthType,
} from "docx";

type InlineStyle = {
  bold?: boolean;
  italics?: boolean;
  underline?: Record<string, never>;
  strike?: boolean;
  color?: string;
  shading?: { fill: string; type: typeof ShadingType.CLEAR };
  font?: string;
  size?: number;
  subScript?: boolean;
  superScript?: boolean;
};

const cssColor = (value: string): string | undefined => {
  const hex = value.trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i)?.[1];
  if (!hex) return undefined;
  return hex.length === 3 ? hex.split("").map((part) => part + part).join("").toUpperCase() : hex.toUpperCase();
};

function inlineRuns(node: Node, inherited: InlineStyle = {}): TextRun[] {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent ? [new TextRun({ text: node.textContent, ...inherited })] : [];
  }
  if (!(node instanceof HTMLElement)) return [];
  const style: InlineStyle = { ...inherited };
  const tag = node.tagName.toLowerCase();
  if (tag === "b" || tag === "strong") style.bold = true;
  if (tag === "i" || tag === "em") style.italics = true;
  if (tag === "u") style.underline = {};
  if (tag === "s" || tag === "strike" || tag === "del") style.strike = true;
  if (tag === "sub") style.subScript = true;
  if (tag === "sup") style.superScript = true;
  const color = cssColor(node.style.color);
  const highlight = cssColor(node.style.backgroundColor);
  if (color) style.color = color;
  if (highlight) style.shading = { fill: highlight, type: ShadingType.CLEAR };
  if (node.style.fontFamily) style.font = node.style.fontFamily.replace(/["']/g, "").split(",")[0].trim();
  const px = Number.parseFloat(node.style.fontSize);
  if (Number.isFinite(px) && px > 0) style.size = Math.round(px * 1.5);
  return Array.from(node.childNodes).flatMap((child) => inlineRuns(child, style));
}

function paragraphFrom(element: HTMLElement, listPrefix = ""): Paragraph {
  const tag = element.tagName.toLowerCase();
  const heading = tag === "h1" ? HeadingLevel.HEADING_1
    : tag === "h2" ? HeadingLevel.HEADING_2
    : tag === "h3" ? HeadingLevel.HEADING_3 : undefined;
  const align = element.style.textAlign;
  const alignment = align === "center" ? AlignmentType.CENTER
    : align === "right" ? AlignmentType.RIGHT
    : align === "justify" ? AlignmentType.JUSTIFIED : AlignmentType.LEFT;
  const runs = Array.from(element.childNodes).flatMap((child) => inlineRuns(child));
  if (listPrefix) runs.unshift(new TextRun({ text: listPrefix, bold: tag === "li" }));
  return new Paragraph({
    children: runs.length ? runs : [new TextRun("")],
    heading,
    alignment,
    spacing: { after: 160, line: 300 },
  });
}

function tableFrom(element: HTMLTableElement): Table {
  const rows = Array.from(element.querySelectorAll(":scope > thead > tr, :scope > tbody > tr, :scope > tr"));
  const tableRows = rows.map((row) => new TableRow({
    children: Array.from(row.children).filter((cell) => cell instanceof HTMLTableCellElement).map((cell) => {
      const isHeader = cell.tagName.toLowerCase() === "th";
      return new TableCell({
        children: [paragraphFrom(cell as HTMLElement)],
        shading: isHeader ? { fill: "EAF0F8", type: ShadingType.CLEAR } : undefined,
        width: { size: 100 / Math.max(1, row.children.length), type: WidthType.PERCENTAGE },
      });
    }),
  }));
  return new Table({
    rows: tableRows.length ? tableRows : [new TableRow({ children: [new TableCell({ children: [new Paragraph("")] })] })],
    width: { size: 100, type: WidthType.PERCENTAGE },
    borders: {
      top: { style: BorderStyle.SINGLE, size: 1, color: "AAB4C3" },
      bottom: { style: BorderStyle.SINGLE, size: 1, color: "AAB4C3" },
      left: { style: BorderStyle.SINGLE, size: 1, color: "AAB4C3" },
      right: { style: BorderStyle.SINGLE, size: 1, color: "AAB4C3" },
      insideHorizontal: { style: BorderStyle.SINGLE, size: 1, color: "D5DBE5" },
      insideVertical: { style: BorderStyle.SINGLE, size: 1, color: "D5DBE5" },
    },
  });
}

function blockElements(root: HTMLElement): Array<Paragraph | Table> {
  const output: Array<Paragraph | Table> = [];
  const visit = (element: HTMLElement, listType?: "ul" | "ol", index = 1) => {
    const tag = element.tagName.toLowerCase();
    if (tag === "table") { output.push(tableFrom(element as HTMLTableElement)); return; }
    if (tag === "ul" || tag === "ol") {
      Array.from(element.children).filter((child) => child instanceof HTMLElement && child.tagName.toLowerCase() === "li")
        .forEach((child, itemIndex) => visit(child as HTMLElement, tag, itemIndex + 1));
      return;
    }
    if (tag === "li") {
      const prefix = listType === "ol" ? `${index}. ` : "• ";
      output.push(paragraphFrom(element, prefix));
      return;
    }
    if (["p", "div", "h1", "h2", "h3", "h4", "h5", "h6", "blockquote", "pre"].includes(tag)) {
      output.push(paragraphFrom(element));
      return;
    }
    if (tag === "br") { output.push(new Paragraph("")); return; }
    if (element.children.length) Array.from(element.children).forEach((child) => visit(child as HTMLElement));
    else if (element.textContent?.trim()) output.push(paragraphFrom(element));
  };
  Array.from(root.children).forEach((child) => visit(child as HTMLElement));
  if (!output.length && root.textContent?.trim()) output.push(paragraphFrom(root));
  return output;
}

export async function createDocx(title: string, html: string): Promise<Blob> {
  const parsed = new DOMParser().parseFromString(html, "text/html");
  const content = blockElements(parsed.body);
  const document = new Document({
    sections: [{
      properties: {
        page: {
          margin: { top: 1440, right: 1440, bottom: 1440, left: 1440 },
        },
      },
      children: [
        new Paragraph({ text: title || "Untitled document", heading: HeadingLevel.TITLE, spacing: { after: 360 } }),
        ...content,
      ],
    }],
  });
  return Packer.toBlob(document);
}
