import * as React from "react";

import { requestWakeLock, releaseWakeLock } from "@/lib/wakeLock";

/**
 * Mantém a tela do celular ligada enquanto o componente estiver montado
 * (ou seja, enquanto o sistema estiver aberto).
 *
 * - Ao montar, solicita o wake lock da tela.
 * - Quando a aba fica oculta, o navegador libera o lock; ao voltar a ficar
 *   visível, o módulo `wakeLock` re-solicita automaticamente.
 * - Ao desmontar, o lock é liberado.
 *
 * @param enabled Use `false` para desligar o comportamento temporariamente.
 */
export function useWakeLock(enabled = true): void {
  React.useEffect(() => {
    if (!enabled) return;

    void requestWakeLock();

    return () => {
      void releaseWakeLock();
    };
  }, [enabled]);
}