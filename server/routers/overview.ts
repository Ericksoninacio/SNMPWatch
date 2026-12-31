import { router } from "../_core/trpc";
import { getOverview } from "../infrastructure/repositories/core";

import { localProcedure } from "./shared";

export const overviewRouter = router({
  summary: localProcedure.query(() => getOverview()),
});
