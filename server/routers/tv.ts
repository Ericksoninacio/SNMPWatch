import { publicProcedure, router } from "../_core/trpc";
import { countGlpiConnectivity } from "../infrastructure/repositories/glpi";
import { getOverview } from "../infrastructure/repositories/core";
import { listAlerts } from "../infrastructure/repositories/alerts";

import { getShiftOverview } from "../services/shifts";
import { buildTvSummary, getTvEnvironment, getTvUpsStatus } from "../services/tv";

export const tvRouter = router({
  summary: publicProcedure.query(async () => {
    const [overview, allAlerts, shiftOverview, ups, environment, computers] =
      await Promise.all([
        getOverview(),
        listAlerts(),
        getShiftOverview(),
        getTvUpsStatus(),
        getTvEnvironment(),
        countGlpiConnectivity(),
      ]);
    return buildTvSummary({
      now: new Date(),
      overview,
      alerts: allAlerts,
      ups,
      environment,
      computers,
      shift: {
        dateLabel: shiftOverview.today.dateLabel,
        weekday: shiftOverview.today.weekday,
        currentShiftIds: shiftOverview.today.currentShiftIds,
        shifts: shiftOverview.shifts.map(shift => ({
          id: shift.id,
          name: shift.name,
          startTime: shift.startTime,
          endTime: shift.endTime,
          hoursLabel: shift.hoursLabel,
        })),
        entries: shiftOverview.today.entries.map(entry => ({
          userId: entry.userId,
          name: entry.name,
          shiftId: entry.shiftId,
          shiftName: entry.shiftName,
          shiftHours: entry.shiftHours,
          status: entry.status,
          onVacation: entry.onVacation,
          vacationReturn: entry.vacationReturn,
          coverageNeeded: entry.coverageNeeded,
          covering: entry.covering,
          coveredBy: entry.coveredBy,
        })),
      },
    });
  }),
});
