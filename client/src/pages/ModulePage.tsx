import DashboardLayout from "@/components/DashboardLayout";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ArrowLeft, Construction, RadioTower } from "lucide-react";
import { useLocation } from "wouter";

export default function ModulePage({
  eyebrow,
  title,
  description,
}: {
  eyebrow: string;
  title: string;
  description: string;
}) {
  const [, setLocation] = useLocation();
  return (
    <DashboardLayout>
      <div className="mx-auto flex min-h-screen max-w-[1440px] items-start px-5 py-7 lg:px-9 lg:py-9">
        <Card className="w-full rounded-2xl border-[#dce0d9] bg-white shadow-[0_12px_40px_rgba(28,46,49,0.04)]">
          <CardContent className="flex min-h-[520px] flex-col items-center justify-center px-6 py-16 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-[#e7f1ef] text-[#0e5a63]">
              <Construction className="h-6 w-6" />
            </div>
            <p className="mt-5 font-mono text-[10px] font-bold uppercase tracking-[0.2em] text-[#0e5a63]">
              {eyebrow}
            </p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight text-[#203033]">
              {title}
            </h1>
            <p className="mt-3 max-w-lg text-sm leading-6 text-[#6d7975]">
              {description}
            </p>
            <div className="mt-7 flex items-center gap-2 rounded-xl border border-[#dce0d9] bg-[#f8f8f5] px-4 py-3 text-xs text-[#77837e]">
              <RadioTower className="h-4 w-4 text-[#0e5a63]" />
              Nenhuma telemetria foi inventada para preencher este módulo.
            </div>
            <Button
              onClick={() => setLocation("/")}
              variant="outline"
              className="mt-7 rounded-xl border-[#bcd2cf] text-[#0e5a63] hover:bg-[#eaf2f0]"
            >
              <ArrowLeft className="mr-2 h-4 w-4" />
              Voltar ao dashboard
            </Button>
          </CardContent>
        </Card>
      </div>
    </DashboardLayout>
  );
}
