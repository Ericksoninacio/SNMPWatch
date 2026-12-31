import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { trpc } from "@/lib/trpc";
import type { GlpiTicketSummary } from "../../../server/glpiTickets";
import {
  AlertTriangle,
  Inbox,
  LifeBuoy,
  Loader2,
  Plus,
  RefreshCw,
  Search,
  Ticket,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";

const PAGE_SIZE_OPTIONS = [5, 10, 15, 20, 30, 50, 100];

// Cores por status do GLPI: 1 Novo, 2 Em atendimento, 3 Planejado,
// 4 Pendente, 5 Solucionado, 6 Fechado, 10 Aprovação (GLPI 11+).
const STATUS_META: Record<number, string> = {
  1: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  2: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  3: "border-cyan-500/40 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300",
  4: "border-violet-500/40 bg-violet-500/10 text-violet-700 dark:text-violet-300",
  5: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  6: "border-border bg-muted text-muted-foreground",
  10: "border-orange-500/40 bg-orange-500/10 text-orange-700 dark:text-orange-300",
};

const PRIORITY_META: Record<number, string> = {
  1: "border-border bg-muted text-muted-foreground",
  2: "border-border bg-muted text-muted-foreground",
  3: "border-sky-500/40 bg-sky-500/10 text-sky-700 dark:text-sky-300",
  4: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300",
  5: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
  6: "border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300",
};

const STATUS_FILTERS: Array<{ value: string; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "1", label: "Novo" },
  { value: "2", label: "Em atendimento" },
  { value: "3", label: "Planejado" },
  { value: "4", label: "Pendente" },
  { value: "5", label: "Solucionado" },
  { value: "6", label: "Fechado" },
];

const PRIORITY_OPTIONS = [
  { value: "1", label: "Muito baixa" },
  { value: "2", label: "Baixa" },
  { value: "3", label: "Média" },
  { value: "4", label: "Alta" },
  { value: "5", label: "Muito alta" },
];

function formatGlpiDate(value: string | null): string {
  if (!value) return "—";
  const normalized = value.includes("T") ? value : value.replace(" ", "T");
  const date = new Date(normalized);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/** Decodifica entidades HTML (`&#60;` → `<`) que o GLPI retorna no conteúdo. */
function decodeHtmlEntities(text: string): string {
  const el = document.createElement("textarea");
  el.innerHTML = text;
  return el.value;
}

/** Remove do HTML do GLPI tudo que possa executar código (defesa em camadas). */
function sanitizeHtml(html: string): string {
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.body
    .querySelectorAll(
      "script, style, iframe, object, embed, link, meta, base, form"
    )
    .forEach(node => node.remove());
  doc.body.querySelectorAll("*").forEach(el => {
    for (const attr of Array.from(el.attributes)) {
      const name = attr.name.toLowerCase();
      const value = (attr.value || "").trim().toLowerCase();
      if (name.startsWith("on")) el.removeAttribute(attr.name);
      else if (
        (name === "href" || name === "src") &&
        value.startsWith("javascript:")
      )
        el.removeAttribute(attr.name);
    }
  });
  return doc.body.innerHTML;
}

/** Conteúdo rico do GLPI (HTML codificado) pronto para renderização segura. */
function richTextHtml(text: string | null): string {
  if (!text || !text.trim()) return "";
  return sanitizeHtml(decodeHtmlEntities(text));
}

/** O reset do Tailwind zera parágrafos/listas; estes utilitários restauram a
 *  formatação do HTML rico vindo do GLPI (negrito, listas, links, tabelas…). */
const RICH_TEXT_CLASS =
  "[&_p]:my-2 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0 " +
  "[&_ul]:my-2 [&_ul]:list-disc [&_ul]:ps-5 [&_ol]:my-2 [&_ol]:list-decimal [&_ol]:ps-5 " +
  "[&_li]:my-1 [&_strong]:font-semibold [&_b]:font-semibold [&_em]:italic " +
  "[&_a]:text-primary [&_a]:underline " +
  "[&_h1]:mt-3 [&_h2]:mt-3 [&_h3]:mt-2 [&_h1]:text-lg [&_h2]:text-base [&_h3]:text-sm [&_h1]:font-semibold [&_h2]:font-semibold [&_h3]:font-semibold " +
  "[&_blockquote]:my-2 [&_blockquote]:border-s-2 [&_blockquote]:border-border [&_blockquote]:ps-3 [&_blockquote]:italic " +
  "[&_table]:my-2 [&_table]:w-full [&_table]:border-collapse [&_td]:border [&_td]:border-border [&_td]:p-1.5 [&_th]:border [&_th]:border-border [&_th]:p-1.5 [&_th]:font-semibold " +
  "[&_img]:max-w-full [&_hr]:my-3 [&_hr]:border-border";

function statusClass(status: number | null) {
  // Desconhecido cai no neutro (6 = Fechado, cinza).
  return status !== null
    ? (STATUS_META[status] ?? STATUS_META[6])
    : STATUS_META[6];
}

function priorityClass(priority: number | null) {
  return priority !== null
    ? (PRIORITY_META[priority] ?? PRIORITY_META[3])
    : PRIORITY_META[3];
}

function TicketRow({
  ticket,
  onOpen,
}: {
  ticket: GlpiTicketSummary;
  onOpen: (id: number) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onOpen(ticket.id)}
      className="flex w-full flex-col gap-2 rounded-md border border-border bg-card px-4 py-3 text-left transition hover:bg-accent/30 sm:flex-row sm:items-center sm:justify-between sm:gap-4"
    >
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-xs font-semibold text-muted-foreground">
            #{ticket.id}
          </span>
          <span className="min-w-0 truncate text-sm font-semibold text-foreground">
            {ticket.title}
          </span>
          <Badge
            variant="outline"
            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${statusClass(ticket.status)}`}
          >
            {ticket.statusLabel}
          </Badge>
          <Badge
            variant="outline"
            className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-medium ${priorityClass(ticket.priority)}`}
          >
            {ticket.priorityLabel}
          </Badge>
        </div>
        <p className="mt-1 truncate text-xs text-muted-foreground">
          {ticket.requester
            ? `Requerente: ${ticket.requester}`
            : "Requerente: —"}
          {ticket.technician ? ` · Técnico: ${ticket.technician}` : ""}
          {ticket.category ? ` · ${ticket.category}` : ""}
        </p>
      </div>
      <div className="shrink-0 text-[11px] text-muted-foreground sm:text-right">
        <p>Abertura: {formatGlpiDate(ticket.openedAt)}</p>
        <p>Atualização: {formatGlpiDate(ticket.updatedAt)}</p>
      </div>
    </button>
  );
}

function TicketList({
  tickets,
  loading,
  onOpen,
  emptyText,
}: {
  tickets: GlpiTicketSummary[] | undefined;
  loading: boolean;
  onOpen: (id: number) => void;
  emptyText: string;
}) {
  if (loading)
    return (
      <div className="space-y-2">
        {Array.from({ length: 3 }).map((_, index) => (
          <Skeleton key={index} className="h-16 w-full rounded-md" />
        ))}
      </div>
    );
  if (!tickets || tickets.length === 0)
    return (
      <div className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed border-border py-10 text-center">
        <Inbox className="h-7 w-7 text-muted-foreground" />
        <p className="text-sm text-muted-foreground">{emptyText}</p>
      </div>
    );
  return (
    <div className="space-y-2">
      {tickets.map(ticket => (
        <TicketRow key={ticket.id} ticket={ticket} onOpen={onOpen} />
      ))}
    </div>
  );
}

function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-6 py-10 text-center">
      <AlertTriangle className="h-7 w-7 text-destructive" />
      <p className="max-w-md text-sm text-foreground">{message}</p>
      <Button
        variant="outline"
        size="sm"
        className="h-8 rounded-md"
        onClick={onRetry}
      >
        <RefreshCw className="mr-2 h-3.5 w-3.5" /> Tentar novamente
      </Button>
    </div>
  );
}

function PersonalView({ onOpen }: { onOpen: (id: number) => void }) {
  const personal = trpc.glpi.tickets.personal.useQuery(undefined, {
    refetchOnWindowFocus: false,
    retry: 0,
  });

  if (personal.isError)
    return (
      <ErrorState
        message={personal.error.message}
        onRetry={() => void personal.refetch()}
      />
    );

  const observed = personal.data?.observed ?? [];
  const pending = personal.data?.pending ?? [];
  const linked = personal.data?.linked ?? false;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">
          Chamados do GLPI vinculados ao seu usuário do GLPI, cadastrado na tela
          de Usuários.
        </p>
        <Button
          variant="outline"
          size="sm"
          className="h-8 rounded-md"
          disabled={personal.isFetching}
          onClick={() => void personal.refetch()}
        >
          <RefreshCw
            className={`mr-2 h-3.5 w-3.5 ${personal.isFetching ? "animate-spin" : ""}`}
          />
          Atualizar
        </Button>
      </div>

      <section className="rounded-lg border border-border bg-card shadow-sm">
        <header className="flex items-center gap-2 border-b border-border px-5 py-3.5">
          <Ticket className="h-4 w-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">
            Seus chamados observados
          </h2>
          {!personal.isLoading && (
            <Badge
              variant="outline"
              className="rounded-md px-2 py-0.5 text-[10px]"
            >
              {observed.length}
            </Badge>
          )}
        </header>
        <CardContentWrapper>
          {!personal.isLoading && !linked ? (
            <PersonalNotice>
              Seu cadastro ainda não está vinculado a um usuário do GLPI. Peça
              ao administrador para vincular o seu usuário em{" "}
              <strong>Usuários</strong> (campo "Usuário do GLPI") — aí mostramos
              aqui os chamados em que você é observador.
            </PersonalNotice>
          ) : (
            <TicketList
              tickets={observed}
              loading={personal.isLoading}
              onOpen={onOpen}
              emptyText="Nenhum chamado com você como observador."
            />
          )}
        </CardContentWrapper>
      </section>

      <section className="rounded-lg border border-border bg-card shadow-sm">
        <header className="flex items-center gap-2 border-b border-border px-5 py-3.5">
          <Ticket className="h-4 w-4 text-info" />
          <h2 className="text-sm font-semibold text-foreground">
            Chamados pendentes
          </h2>
          {!personal.isLoading && (
            <Badge
              variant="outline"
              className="rounded-md px-2 py-0.5 text-[10px]"
            >
              {pending.length}
            </Badge>
          )}
        </header>
        <CardContentWrapper>
          <TicketList
            tickets={pending}
            loading={personal.isLoading}
            onOpen={onOpen}
            emptyText="Nenhum chamado pendente no momento."
          />
        </CardContentWrapper>
      </section>
    </div>
  );
}

function CardContentWrapper({ children }: { children: React.ReactNode }) {
  return <div className="p-4 sm:p-5">{children}</div>;
}

function PersonalNotice({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-md border border-warning/30 bg-warning/5 px-4 py-3 text-xs leading-5 text-warning">
      {children}
    </p>
  );
}

function TicketsView({ onOpen }: { onOpen: (id: number) => void }) {
  const [status, setStatus] = useState("all");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);

  const list = trpc.glpi.tickets.list.useQuery(
    {
      status: status === "all" ? undefined : Number(status),
      search: search.trim() || undefined,
      page,
      pageSize,
    },
    {
      refetchOnWindowFocus: false,
      retry: 0,
      placeholderData: previous => previous,
    }
  );

  // Qualquer mudança de filtro volta para a primeira página.
  useEffect(() => {
    setPage(1);
  }, [status, search]);

  const total = list.data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const startItem = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(page * pageSize, total);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_FILTERS.map(filter => (
          <button
            key={filter.value}
            type="button"
            onClick={() => setStatus(filter.value)}
            className={`rounded-md border px-3 py-1.5 text-xs font-medium transition ${
              status === filter.value
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted/40"
            }`}
          >
            {filter.label}
          </button>
        ))}
        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={search}
              onChange={event => setSearch(event.target.value)}
              placeholder="Buscar por ID ou título…"
              className="h-9 w-56 rounded-md pl-9"
              aria-label="Buscar chamados"
            />
          </div>
          <Button
            variant="outline"
            size="sm"
            className="h-8 rounded-md"
            disabled={list.isFetching}
            onClick={() => void list.refetch()}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${list.isFetching ? "animate-spin" : ""}`}
            />
          </Button>
        </div>
      </div>

      {list.isError ? (
        <ErrorState
          message={list.error.message}
          onRetry={() => void list.refetch()}
        />
      ) : (
        <>
          <div className="flex items-center justify-between text-xs text-muted-foreground">
            <span>
              {total === 0
                ? "Nenhum chamado"
                : `Mostrando ${startItem}–${endItem} de ${total} chamado${
                    total === 1 ? "" : "s"
                  }`}
              {status !== "all" || search ? " (filtrado)" : ""}
            </span>
          </div>
          <TicketList
            tickets={list.data?.items}
            loading={list.isLoading}
            onOpen={onOpen}
            emptyText="Nenhum chamado encontrado com esses filtros."
          />
          {total > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <label className="flex items-center gap-2 text-xs text-muted-foreground">
                Linhas por página
                <select
                  value={pageSize}
                  onChange={event => {
                    setPageSize(Number(event.target.value));
                    setPage(1);
                  }}
                  className="h-8 rounded-lg border border-border bg-card px-2 text-xs text-foreground outline-none focus:border-primary"
                  aria-label="Linhas por página"
                >
                  {PAGE_SIZE_OPTIONS.map(option => (
                    <option key={option} value={option}>
                      {option}
                    </option>
                  ))}
                </select>
              </label>
              {totalPages > 1 && (
                <div className="flex items-center gap-3">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-md"
                    disabled={page <= 1 || list.isFetching}
                    onClick={() => setPage(value => Math.max(1, value - 1))}
                  >
                    Anterior
                  </Button>
                  <span className="text-xs text-muted-foreground">
                    Página {page} de {totalPages}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-8 rounded-md"
                    disabled={page >= totalPages || list.isFetching}
                    onClick={() =>
                      setPage(value => Math.min(totalPages, value + 1))
                    }
                  >
                    Próxima
                  </Button>
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function TicketDetailsDialog({
  ticketId,
  onClose,
}: {
  ticketId: number | null;
  onClose: () => void;
}) {
  const details = trpc.glpi.tickets.details.useQuery(
    { id: ticketId ?? 0 },
    { enabled: ticketId !== null, retry: 0 }
  );
  const ticket = details.data;

  return (
    <Dialog open={ticketId !== null} onOpenChange={open => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-border bg-card sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Ticket className="h-5 w-5 text-primary" />
            {ticketId !== null ? `Chamado #${ticketId}` : "Chamado"}
          </DialogTitle>
          <DialogDescription className="text-xs">
            Detalhes do chamado no GLPI.
          </DialogDescription>
        </DialogHeader>

        {details.isPending || details.isLoading ? (
          <div className="space-y-3 py-2">
            <Skeleton className="h-5 w-2/3" />
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-4 w-1/2" />
          </div>
        ) : details.isError ? (
          <ErrorState
            message={details.error.message}
            onRetry={() => void details.refetch()}
          />
        ) : ticket ? (
          <div className="space-y-4">
            <div>
              <h3 className="text-base font-semibold text-foreground">
                {ticket.title}
              </h3>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Badge
                  variant="outline"
                  className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${statusClass(ticket.status)}`}
                >
                  {ticket.statusLabel}
                </Badge>
                <Badge
                  variant="outline"
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${priorityClass(ticket.priority)}`}
                >
                  Prioridade: {ticket.priorityLabel}
                </Badge>
                <Badge
                  variant="outline"
                  className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${priorityClass(ticket.urgency)}`}
                >
                  Urgência: {ticket.urgencyLabel}
                </Badge>
                <Badge
                  variant="outline"
                  className="rounded-full px-2 py-0.5 text-[11px]"
                >
                  {ticket.typeLabel}
                </Badge>
              </div>
            </div>

            <dl className="grid gap-2 rounded-xl border border-border bg-muted/20 p-4 text-xs sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Requerente</dt>
                <dd className="font-medium text-foreground">
                  {ticket.requester ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Técnico</dt>
                <dd className="font-medium text-foreground">
                  {ticket.technician ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Categoria</dt>
                <dd className="font-medium text-foreground">
                  {ticket.category ?? "—"}
                </dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Abertura</dt>
                <dd className="font-medium text-foreground">
                  {formatGlpiDate(ticket.openedAt)}
                </dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Última atualização</dt>
                <dd className="font-medium text-foreground">
                  {formatGlpiDate(ticket.updatedAt)}
                </dd>
              </div>
            </dl>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Descrição
              </p>
              {richTextHtml(ticket.content) ? (
                <div
                  className={`rounded-xl border border-border bg-card p-4 text-sm text-foreground ${RICH_TEXT_CLASS}`}
                  dangerouslySetInnerHTML={{
                    __html: richTextHtml(ticket.content),
                  }}
                />
              ) : (
                <p className="rounded-xl border border-border bg-card p-4 text-sm text-muted-foreground">
                  Sem descrição registrada.
                </p>
              )}
            </div>

            <div>
              <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                Acompanhamentos ({ticket.followups.length})
              </p>
              {ticket.followups.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Nenhum acompanhamento registrado.
                </p>
              ) : (
                <ul className="space-y-2">
                  {ticket.followups.map(followup => (
                    <li
                      key={followup.id}
                      className="rounded-xl border border-border bg-muted/20 p-3 text-sm"
                    >
                      {richTextHtml(followup.content) ? (
                        <div
                          className={`text-foreground ${RICH_TEXT_CLASS}`}
                          dangerouslySetInnerHTML={{
                            __html: richTextHtml(followup.content),
                          }}
                        />
                      ) : (
                        <p className="text-foreground">{followup.content}</p>
                      )}
                      <p className="mt-1 text-[11px] text-muted-foreground">
                        {followup.author ?? "—"} ·{" "}
                        {formatGlpiDate(followup.createdAt)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function CreateTicketDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const [name, setName] = useState("");
  const [content, setContent] = useState("");
  const [type, setType] = useState("1");
  const [priority, setPriority] = useState("3");
  const [urgency, setUrgency] = useState("3");
  const [category, setCategory] = useState("0");

  const categories = trpc.glpi.tickets.categories.useQuery(undefined, {
    enabled: open,
    retry: 0,
    staleTime: 5 * 60_000,
  });
  const utils = trpc.useUtils();
  const create = trpc.glpi.tickets.create.useMutation({
    onSuccess: result => {
      toast.success(`Chamado #${result.id} criado no GLPI.`);
      onOpenChange(false);
      setName("");
      setContent("");
      setType("1");
      setPriority("3");
      setUrgency("3");
      setCategory("0");
      void utils.glpi.tickets.personal.invalidate();
      void utils.glpi.tickets.list.invalidate();
    },
    onError: error => toast.error(error.message),
  });

  const submit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || !content.trim()) return;
    create.mutate({
      name: name.trim(),
      content: content.trim(),
      type: Number(type),
      priority: Number(priority),
      urgency: Number(urgency),
      itilcategories_id: category === "0" ? undefined : Number(category),
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto rounded-2xl border-border bg-card sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg">
            <Plus className="h-5 w-5 text-primary" /> Novo chamado
          </DialogTitle>
          <DialogDescription className="text-xs">
            O chamado será aberto no GLPI a partir das configurações já salvas.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="ticket-title">Título *</Label>
            <Input
              id="ticket-title"
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="Resumo curto do problema"
              required
              maxLength={255}
            />
          </div>

          <div className="space-y-2">
            <Label htmlFor="ticket-content">Descrição *</Label>
            <Textarea
              id="ticket-content"
              value={content}
              onChange={event => setContent(event.target.value)}
              placeholder="Detalhe o que está acontecendo, passos para reproduzir, impacto…"
              required
              rows={5}
              maxLength={20000}
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label>Tipo</Label>
              <Select value={type} onValueChange={setType}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Tipo" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Incidente</SelectItem>
                  <SelectItem value="2">Requisição</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Categoria (opcional)</Label>
              <Select value={category} onValueChange={setCategory}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Sem categoria" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0">Sem categoria</SelectItem>
                  {(categories.data ?? []).map(item => (
                    <SelectItem key={item.id} value={String(item.id)}>
                      {item.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Prioridade</Label>
              <Select value={priority} onValueChange={setPriority}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Prioridade" />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITY_OPTIONS.map(option => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Urgência</Label>
              <Select value={urgency} onValueChange={setUrgency}>
                <SelectTrigger className="rounded-xl">
                  <SelectValue placeholder="Urgência" />
                </SelectTrigger>
                <SelectContent>
                  {PRIORITY_OPTIONS.map(option => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter className="gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              className="h-9 rounded-md"
              onClick={() => onOpenChange(false)}
              disabled={create.isPending}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              className="h-9 rounded-md"
              disabled={create.isPending || !name.trim() || !content.trim()}
            >
              {create.isPending ? (
                <>
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" /> Criando…
                </>
              ) : (
                <>
                  <Ticket className="mr-2 h-3.5 w-3.5" /> Criar chamado
                </>
              )}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export default function Assistencia() {
  const [tab, setTab] = useState("pessoal");
  const [createOpen, setCreateOpen] = useState(false);
  const [detailsId, setDetailsId] = useState<number | null>(null);

  return (
    <DashboardLayout>
      <header className="flex items-center justify-between gap-4">
        <h1 className="text-2xl font-semibold tracking-tight text-foreground">
          Assistência
        </h1>
        <Button
          onClick={() => setCreateOpen(true)}
          className="h-8 rounded-md"
        >
          <Plus className="mr-2 h-3.5 w-3.5" /> Novo chamado
        </Button>
      </header>

      <Tabs value={tab} onValueChange={setTab} className="space-y-6">
        <TabsList className="h-auto w-full flex-wrap justify-start gap-1 rounded-md bg-muted/60 p-1">
          <TabsTrigger value="pessoal" className="rounded-md">
            <LifeBuoy className="mr-2 h-3.5 w-3.5" /> Visão pessoal
          </TabsTrigger>
          <TabsTrigger value="all" className="rounded-md">
            <Ticket className="mr-2 h-3.5 w-3.5" /> Chamados
          </TabsTrigger>
        </TabsList>
        <TabsContent value="pessoal">
          <PersonalView onOpen={setDetailsId} />
        </TabsContent>
        <TabsContent value="all">
          <TicketsView onOpen={setDetailsId} />
        </TabsContent>
      </Tabs>

      <CreateTicketDialog open={createOpen} onOpenChange={setCreateOpen} />
      <TicketDetailsDialog
        ticketId={detailsId}
        onClose={() => setDetailsId(null)}
      />
    </DashboardLayout>
  );
}
