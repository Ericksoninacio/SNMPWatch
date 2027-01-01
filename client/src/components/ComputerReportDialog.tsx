import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Check, Copy, Download, Eye, FileText, Loader2 } from "lucide-react";
import { Fragment, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

type ComputerReportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Relatório completo para o assistente (texto puro, cópia e download). */
  report: string;
  /** Versão resumida para leitura humana (aba Visualização). Opcional. */
  previewReport?: string;
  filenameBase: string;
  loading?: boolean;
};

function splitTableRow(line: string): string[] {
  const trimmed = line.trim().replace(/^\|/, "").replace(/\|$/, "");
  const cells: string[] = [];
  let current = "";
  for (let index = 0; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (char === "\\" && trimmed[index + 1] === "|") {
      current += "|";
      index += 1;
      continue;
    }
    if (char === "|") {
      cells.push(current.trim());
      current = "";
      continue;
    }
    current += char;
  }
  cells.push(current.trim());
  return cells;
}

function renderInline(text: string): ReactNode {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean);
  return parts.map((part, index) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      return <strong key={index}>{part.slice(2, -2)}</strong>;
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={index}
          className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <Fragment key={index}>{part}</Fragment>;
  });
}

function isTableSeparator(line: string) {
  return /^\|[\s:|-]+\|?\s*$/.test(line.trim()) && line.includes("-");
}

function MarkdownPreview({ text }: { text: string }) {
  const blocks = useMemo(() => {
    const lines = text.replace(/\r\n/g, "\n").split("\n");
    const rendered: ReactNode[] = [];
    let index = 0;

    const pushParagraph = (paragraphLines: string[]) => {
      if (!paragraphLines.length) return;
      rendered.push(
        <p
          key={`p-${index}`}
          className="text-sm leading-relaxed text-foreground/90"
        >
          {renderInline(paragraphLines.join(" "))}
        </p>
      );
      index += 1;
    };

    while (index < lines.length) {
      const line = lines[index];
      const trimmed = line.trim();

      if (!trimmed) {
        index += 1;
        continue;
      }

      if (trimmed === "---") {
        rendered.push(<hr key={`hr-${index}`} className="border-border/70" />);
        index += 1;
        continue;
      }

      const headingMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
      if (headingMatch) {
        const level = headingMatch[1].length;
        const content = renderInline(headingMatch[2]);
        const className =
          level === 1
            ? "text-xl font-semibold tracking-tight text-foreground"
            : level === 2
              ? "border-b border-border/70 pb-2 pt-2 text-base font-semibold text-foreground"
              : level === 3
                ? "pt-1 text-sm font-semibold text-foreground"
                : "text-xs font-semibold uppercase tracking-wide text-muted-foreground";
        rendered.push(
          <div key={`h-${index}`} className={className}>
            {content}
          </div>
        );
        index += 1;
        continue;
      }

      if (trimmed.startsWith("|")) {
        const tableLines: string[] = [];
        while (index < lines.length && lines[index].trim().startsWith("|")) {
          tableLines.push(lines[index].trim());
          index += 1;
        }
        const nonSeparator = tableLines.filter(row => !isTableSeparator(row));
        if (!nonSeparator.length) continue;
        const headers = splitTableRow(nonSeparator[0]);
        const rows = nonSeparator.slice(1).map(splitTableRow);
        rendered.push(
          <div key={`t-${index}`} className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-border">
                  {headers.map((header, headerIndex) => (
                    <th
                      key={headerIndex}
                      className="px-3 py-2 font-medium text-muted-foreground"
                    >
                      {renderInline(header)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((row, rowIndex) => (
                  <tr
                    key={rowIndex}
                    className="border-b border-border/50 align-top"
                  >
                    {row.map((value, valueIndex) => (
                      <td
                        key={valueIndex}
                        className="px-3 py-2 text-foreground/90"
                      >
                        {renderInline(value)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
        continue;
      }

      if (trimmed.startsWith("- ")) {
        const items: string[] = [];
        while (index < lines.length && lines[index].trim().startsWith("- ")) {
          items.push(lines[index].trim().slice(2));
          index += 1;
        }
        rendered.push(
          <ul key={`ul-${index}`} className="list-disc space-y-1 pl-5 text-sm">
            {items.map((item, itemIndex) => (
              <li
                key={itemIndex}
                className="leading-relaxed text-foreground/90"
              >
                {renderInline(item)}
              </li>
            ))}
          </ul>
        );
        continue;
      }

      const paragraphLines: string[] = [];
      while (
        index < lines.length &&
        lines[index].trim() &&
        !/^(#{1,4})\s+/.test(lines[index].trim()) &&
        !lines[index].trim().startsWith("|") &&
        !lines[index].trim().startsWith("- ") &&
        lines[index].trim() !== "---"
      ) {
        paragraphLines.push(lines[index].trim());
        index += 1;
      }
      pushParagraph(paragraphLines);
    }
    return rendered;
  }, [text]);

  return <div className="space-y-4">{blocks}</div>;
}

async function copyToClipboard(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Continua para a alternativa com textarea.
  }
  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.top = "-9999px";
    textarea.style.left = "-9999px";
    textarea.style.opacity = "0";
    document.body.appendChild(textarea);
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    const copied = document.execCommand("copy");
    document.body.removeChild(textarea);
    return copied;
  } catch {
    return false;
  }
}

function downloadText(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export default function ComputerReportDialog({
  open,
  onOpenChange,
  report,
  previewReport,
  filenameBase,
  loading = false,
}: ComputerReportDialogProps) {
  const [copied, setCopied] = useState(false);
  const [tab, setTab] = useState<"preview" | "raw">("preview");
  const rawRef = useRef<HTMLPreElement>(null);

  const selectRawText = () => {
    setTab("raw");
    window.requestAnimationFrame(() => {
      const element = rawRef.current;
      if (!element) return;
      const range = document.createRange();
      range.selectNodeContents(element);
      const selection = window.getSelection();
      selection?.removeAllRanges();
      selection?.addRange(range);
      element.focus();
    });
  };

  const copyReport = async () => {
    const copiedOk = await copyToClipboard(report);
    if (copiedOk) {
      setCopied(true);
      toast.success("Relatório copiado para a área de transferência");
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      selectRawText();
      toast.error(
        'Cópia automática bloqueada pelo navegador. O texto foi selecionado na aba "Texto puro": pressione Ctrl+C.'
      );
    }
  };

  const safeName = filenameBase
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "");

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[92vh] w-[calc(100%-2rem)] max-w-5xl flex-col gap-0 overflow-hidden p-0 sm:max-w-5xl">
        <DialogHeader className="shrink-0 border-b border-border/70 px-6 py-5">
          <div className="flex flex-wrap items-start justify-between gap-4 pr-8">
            <div className="min-w-0">
              <DialogTitle className="flex items-center gap-2 text-lg">
                <FileText className="h-5 w-5 text-primary" />
                Relatório do computador para análise
              </DialogTitle>
              <DialogDescription className="mt-1 max-w-2xl text-sm">
                Visualização resumida para leitura humana. A aba "Texto puro"
                traz o relatório completo com instruções e chaves para o
                assistente, pronto para copiar ou baixar em Markdown.
              </DialogDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={copyReport}
                disabled={!report || loading}
              >
                {copied ? (
                  <Check className="h-3.5 w-3.5" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copied ? "Copiado" : "Copiar para assistente"}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="gap-1.5"
                onClick={() =>
                  downloadText(
                    `snmpwatch-${safeName || "computador"}-relatorio-assistente.md`,
                    report,
                    "text/markdown;charset=utf-8"
                  )
                }
                disabled={!report || loading}
              >
                <Download className="h-3.5 w-3.5" />
                Baixar .md
              </Button>
            </div>
          </div>
        </DialogHeader>

        <Tabs
          value={tab}
          onValueChange={value => setTab(value as "preview" | "raw")}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex shrink-0 items-center justify-between gap-3 border-b border-border/60 px-6 py-3">
            <TabsList className="h-9">
              <TabsTrigger value="preview" className="gap-1.5">
                <Eye className="h-3.5 w-3.5" />
                Visualização
              </TabsTrigger>
              <TabsTrigger value="raw" className="gap-1.5">
                <FileText className="h-3.5 w-3.5" />
                Texto puro
              </TabsTrigger>
            </TabsList>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
            {loading ? (
              <div className="flex items-center gap-2 py-10 text-sm text-muted-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                Calculando análise do computador…
              </div>
            ) : (
              <>
                <TabsContent value="preview" className="mt-0">
                  <MarkdownPreview text={previewReport ?? report} />
                </TabsContent>
                <TabsContent value="raw" className="mt-0">
                  <pre
                    ref={rawRef}
                    tabIndex={-1}
                    className="whitespace-pre-wrap break-words rounded-xl border border-border/70 bg-muted/20 p-4 font-mono text-xs leading-relaxed text-foreground/90"
                  >
                    {report}
                  </pre>
                </TabsContent>
              </>
            )}
          </div>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
