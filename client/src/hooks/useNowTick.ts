import * as React from "react";

/**
 * Relógio compartilhado para exibir durações (downtime) avançando em tempo
 * real entre os refetchs do servidor. Um único intervalo por componente que
 * o consome.
 */
export function useNowTick(intervalMs = 10_000) {
  const [now, setNow] = React.useState(() => Date.now());

  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs]);

  return now;
}
