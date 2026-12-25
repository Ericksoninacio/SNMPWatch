import DashboardLayout from "@/components/DashboardLayout";
import { PageHeader } from "@/components/PageHeader";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { LifeBuoy } from "lucide-react";

/**
 * Nova seção "Assistência": ponto de partida para central de atendimento /
 * assistência técnica. O conteúdo específico será definido a partir daqui.
 */
export default function Assistencia() {
  return (
    <DashboardLayout>
      <PageHeader
        kicker="Atendimento e suporte"
        title="Assistência"
        description="Central de assistência para acompanhamento dos atendimentos e chamados da equipe."
      />

      <Card className="rounded-2xl border-border bg-card">
        <CardHeader className="border-b border-muted px-6 py-5">
          <CardTitle className="flex items-center gap-2 text-lg">
            <LifeBuoy className="h-5 w-5 text-primary" /> Nova seção
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 p-6 text-sm text-muted-foreground">
          <p>
            A seção{" "}
            <span className="font-medium text-foreground">Assistência</span> foi
            criada e já está disponível no menu. Em breve você poderá registrar
            e acompanhar os atendimentos por aqui.
          </p>
          <p>
            Enquanto isso, este espaço permanece reservado para as próximas
            funcionalidades da Assistência.
          </p>
        </CardContent>
      </Card>
    </DashboardLayout>
  );
}
