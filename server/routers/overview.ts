import { router } from "../_core/trpc";
import { getOverview } from "../db";
import { localProcedure } from "./shared";

export const overviewRouter = router({
  summary: localProcedure.query(() => getOverview()),
});
