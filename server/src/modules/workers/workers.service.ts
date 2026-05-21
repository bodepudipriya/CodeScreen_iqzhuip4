import { Injectable } from "@nestjs/common";
import { Shift, type Worker } from "@prisma/client";

import { PrismaService } from "../prisma/prisma.service";
import { getNextPage, queryParameters } from "../shared/pagination";
import { Page, PaginatedData } from "../shared/shared.types";
import { CreateWorker, type BonusShiftsQuery } from "./workers.schemas";

function getMondayStart(date: Date): Date {
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const day = result.getUTCDay();
  const offset = day === 0 ? -6 : 1 - day;
  result.setUTCDate(result.getUTCDate() + offset);
  result.setUTCHours(0, 0, 0, 0);
  return result;
}

function addDays(date: Date, days: number): Date {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + days);
  return result;
}

@Injectable()
export class WorkersService {
  constructor(private readonly prisma: PrismaService) {}

  async create(data: CreateWorker): Promise<Worker> {
    return await this.prisma.worker.create({ data });
  }

  async getById(id: number): Promise<Worker | null> {
    return await this.prisma.worker.findUnique({ where: { id } });
  }

  async get(parameters: { page: Page }): Promise<PaginatedData<Worker>> {
    const { page } = parameters;
    const databaseQueryParameters = queryParameters({ page });

    const workers = await this.prisma.worker.findMany({
      ...databaseQueryParameters,
      orderBy: { id: "asc" },
    });

    const nextPage = await getNextPage({
      currentPage: page,
      collection: this.prisma.worker,
    });

    return { data: workers, nextPage };
  }

  async getClaims(parameters: { id: number; page: Page }): Promise<PaginatedData<Shift>> {
    const { page } = parameters;

    const { where, ...queryParams } = queryParameters({ page });

    const claims = await this.prisma.shift.findMany({
      ...queryParams,
      where: { ...where, workerId: parameters.id },
      orderBy: { id: "asc" },
    });

    const nextPage = await getNextPage({
      currentPage: page,
      collection: this.prisma.shift,
    });

    return { data: claims, nextPage };
  }

  async getBonusShifts(parameters: {
    id: number;
    page: Page;
    query: BonusShiftsQuery;
  }): Promise<PaginatedData<Shift & { streakBonusPercent: number }>> {
    const { id, page, query } = parameters;
    const now = new Date();
    const currentWeekStart = getMondayStart(now);
    const nextWeekStart = addDays(currentWeekStart, 7);
    const nextWeekEnd = addDays(currentWeekStart, 14);

    const currentWeekShifts = await this.prisma.shift.findMany({
      where: {
        workerId: id,
        cancelledAt: null,
        startAt: {
          gte: currentWeekStart,
          lt: nextWeekStart,
        },
      },
    });

    const shiftCountsByWorkplace = currentWeekShifts.reduce<Record<number, number>>((counts, shift) => {
      const workplaceId = shift.workplaceId;
      counts[workplaceId] = (counts[workplaceId] ?? 0) + 1;
      return counts;
    }, {});

    const workplaceBonuses = Object.entries(shiftCountsByWorkplace).reduce<Record<number, number>>(
      (bonusMap, [workplaceId, count]) => {
        const workplaceKey = Number(workplaceId);
        if (count >= 3) {
          bonusMap[workplaceKey] = 0.03;
        } else if (count >= 2) {
          bonusMap[workplaceKey] = 0.02;
        }
        return bonusMap;
      },
      {},
    );

    const eligibleWorkplaceIds = Object.keys(workplaceBonuses).map(Number);

    if (eligibleWorkplaceIds.length === 0) {
      return { data: [], nextPage: undefined };
    }

    const whereFilter = {
      workerId: null,
      cancelledAt: null,
      startAt: {
        gte: nextWeekStart,
        lt: nextWeekEnd,
      },
      workplaceId: { in: eligibleWorkplaceIds },
      ...(query.jobType ? { jobType: query.jobType } : {}),
      ...(query.location ? { workplace: { location: query.location } } : {}),
    };

    const { where, ...queryParams } = queryParameters({ page, whereFilter });

    const shifts = await this.prisma.shift.findMany({
      ...queryParams,
      where,
      orderBy: { id: "asc" },
    });

    const nextPage = await getNextPage({
      currentPage: page,
      collection: this.prisma.shift,
      whereFilter,
    });

    return {
      data: shifts.map((shift) => ({
        ...shift,
        streakBonusPercent: workplaceBonuses[shift.workplaceId] ?? 0,
      })),
      nextPage,
    };
  }
}
