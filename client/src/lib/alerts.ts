export type AlertCountable = {
  severity: string;
  status: string;
};

export function countActiveCriticalAlerts(alerts: readonly AlertCountable[]) {
  return alerts.filter(
    alert => alert.severity === "critical" && alert.status !== "resolved"
  ).length;
}
