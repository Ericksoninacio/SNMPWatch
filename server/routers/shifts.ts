import { router } from "../_core/trpc";
import { addShiftCoverage, addVacation, createWorkShift, deleteWorkShift, getShiftOverview, removeShiftCoverage, removeVacation, setEmployeeShift, setShiftDayStatus, toISODateLocal, updateWorkShift } from "../services/shifts";
import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { auditMiddleware, localAdminProcedure, localProcedure, shiftTimeSchema } from "./shared";

export const shiftsRouter = router({
  // Sem `date` usa o dia atual; com `date` (AAAA-MM-DD) consulta outra data
  // (ex.: planejar cobertura de férias). Férias só afetam o dia consultado.
  overview: localProcedure
    .input(
      z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/) }).optional()
    )
    .query(({ input }) => {
      if (input?.date) {
        // Para a data de hoje, usa o instante real (marcador "Agora" e
        // faixas de deslocamento corretos); demais datas usam o meio-dia
        // local para evitar deslocamento de fuso.
        if (input.date === toISODateLocal(new Date()))
          return getShiftOverview();
        const queried = new Date(`${input.date}T12:00:00`);
        if (Number.isNaN(queried.getTime()))
          throw new TRPCError({
            code: "BAD_REQUEST",
            message: "Data inválida",
          });
        return getShiftOverview(queried);
      }
      return getShiftOverview();
    }),
  createShift: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        name: z.string().trim().min(1).max(80),
        startTime: shiftTimeSchema,
        endTime: shiftTimeSchema,
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await createWorkShift(input);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Erro ao criar turno",
        });
      }
    }),
  updateShift: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        id: z.number().int().positive(),
        name: z.string().trim().min(1).max(80),
        startTime: shiftTimeSchema,
        endTime: shiftTimeSchema,
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await updateWorkShift(input.id, input);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Erro ao salvar turno",
        });
      }
    }),
  deleteShift: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      try {
        return await deleteWorkShift(input.id);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Erro ao excluir turno",
        });
      }
    }),
  setEmployeeShift: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        userId: z.number().int().positive(),
        shiftId: z.number().int().positive().nullable(),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await setEmployeeShift(input.userId, input.shiftId);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Erro ao salvar turno",
        });
      }
    }),
  setDayStatus: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        userId: z.number().int().positive(),
        weekday: z.number().int().min(0).max(6),
        status: z.enum(["work", "home", "off"]),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await setShiftDayStatus(
          input.userId,
          input.weekday,
          input.status
        );
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Erro ao salvar escala",
        });
      }
    }),
  addCoverage: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        coverUserId: z.number().int().positive(),
        coveredUserId: z.number().int().positive(),
        weekday: z.number().int().min(0).max(6),
        coverageType: z.enum(["replace", "accompany"]).optional().default("replace"),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await addShiftCoverage(input);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Erro ao salvar cobertura",
        });
      }
    }),
  removeCoverage: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      try {
        return await removeShiftCoverage(input.id);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Erro ao remover cobertura",
        });
      }
    }),
  addVacation: localAdminProcedure
    .use(auditMiddleware)
    .input(
      z.object({
        userId: z.number().int().positive(),
        startDate: z
          .string()
          .trim()
          .regex(/^\d{4}-\d{2}-\d{2}$/),
        endDate: z
          .string()
          .trim()
          .regex(/^\d{4}-\d{2}-\d{2}$/),
      })
    )
    .mutation(async ({ input }) => {
      try {
        return await addVacation(input);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error
              ? error.message
              : "Erro ao cadastrar férias",
        });
      }
    }),
  removeVacation: localAdminProcedure
    .use(auditMiddleware)
    .input(z.object({ id: z.number().int().positive() }))
    .mutation(async ({ input }) => {
      try {
        return await removeVacation(input.id);
      } catch (error) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            error instanceof Error ? error.message : "Erro ao remover férias",
        });
      }
    }),
});
