export type GlpiTicketSummary = {
  id: number;
  title: string;
  status: number | null;
  statusLabel: string;
  priority: number | null;
  priorityLabel: string;
  urgency: number | null;
  urgencyLabel: string;
  type: number | null;
  typeLabel: string;
  category: string | null;
  requester: string | null;
  technician: string | null;
  openedAt: string | null;
  updatedAt: string | null;
  observedByGlpiUser: boolean;
};
