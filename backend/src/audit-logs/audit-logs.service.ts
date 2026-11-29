import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { AuditLogEntity } from './infrastructure/persistence/relational/entities/audit-log.entity';
import { UserEntity } from '../users/infrastructure/persistence/relational/entities/user.entity';
import { getStatusLabel, StatusEnum } from '../statuses/statuses.enum';
import { RoleEnum } from '../roles/roles.enum';
import type { AuditActor } from './types/audit-actor.type';

function actorName(actor: AuditActor): string | null {
  return (
    actor.fullName?.trim() ||
    actor.username?.trim() ||
    actor.firstName?.trim() ||
    null
  );
}

function staffRole(actor?: AuditActor): 'admin' | 'teacher' | null {
  const role = Number(actor?.role?.id);
  if (role === RoleEnum.admin) return 'admin';
  if (role === RoleEnum.teacher) return 'teacher';
  return null;
}

@Injectable()
export class AuditLogsService {
  private readonly logger = new Logger(AuditLogsService.name);
  constructor(
    @InjectRepository(AuditLogEntity)
    private readonly auditLogRepository: Repository<AuditLogEntity>,
  ) {}

  record(
    actor: AuditActor | undefined,
    data: Parameters<AuditLogsService['createLog']>[1],
  ): void {
    void this.createLog(actor, data).catch((error: unknown) => {
      this.logger.error(
        'Failed to record audit log',
        error instanceof Error ? error.stack : String(error),
      );
    });
  }

  async createLog(
    actor: AuditActor | undefined,
    data: {
      action: string;
      entityType: string;
      entityId: string;
      summary: string;
      oldData?: object | null;
      newData?: object | null;
      changedFields?: string[] | null;
      ipAddress?: string | null;
      userAgent?: string | null;
    },
  ): Promise<AuditLogEntity | undefined> {
    const userId = Number(actor?.id);
    const userRole = staffRole(actor);
    if (
      !actor ||
      !userRole ||
      !Number.isInteger(userId) ||
      userId <= 0 ||
      userId > 2147483647
    ) {
      return;
    }

    const log = this.auditLogRepository.create({
      userId,
      userName: actorName(actor),
      userEmail: actor.email || null,
      userRole,
      action: data.action,
      entityType: data.entityType,
      entityId: String(data.entityId),
      summary: data.summary,
      oldData: data.oldData ? { ...data.oldData } : null,
      newData: data.newData ? { ...data.newData } : null,
      changedFields: data.changedFields || null,
      ipAddress: data.ipAddress || null,
      userAgent: data.userAgent || null,
    });
    return this.auditLogRepository.save(log);
  }

  private staffLogs() {
    const query = this.auditLogRepository.createQueryBuilder('log');
    // Older content logs stored an authenticated user ID without a role snapshot.
    const legacyActor = query
      .subQuery()
      .select('1')
      .from(UserEntity, 'actor')
      .withDeleted()
      .innerJoin('actor.role', 'actorRole')
      .where('actor.id = log.userId')
      .andWhere('actorRole.id IN (:...staffRoleIds)')
      .getQuery();

    return query
      .where('log.userId IS NOT NULL')
      .andWhere(
        `(LOWER(log.userRole) IN (:...staffRoles) OR (log.userRole IS NULL AND EXISTS ${legacyActor}))`,
        {
          staffRoles: ['admin', 'teacher'],
          staffRoleIds: [RoleEnum.admin, RoleEnum.teacher],
        },
      );
  }

  private findActors(ids: number[]): Promise<UserEntity[]> {
    if (!ids.length) return Promise.resolve([]);
    return this.auditLogRepository.manager.getRepository(UserEntity).find({
      select: {
        id: true,
        fullName: true,
        username: true,
        firstName: true,
        email: true,
        role: { id: true },
      },
      where: { id: In(ids) },
      relations: { role: true },
      withDeleted: true,
      loadEagerRelations: false,
    });
  }

  async getLogs(params?: {
    search?: string;
    entityType?: string;
    action?: string;
    userId?: number;
    page?: number;
    limit?: number;
  }) {
    const page = Math.max(1, params?.page || 1);
    const limit = Math.min(100, Math.max(1, params?.limit || 15));
    const skip = (page - 1) * limit;

    const query = this.staffLogs();

    if (params?.search && params.search.trim()) {
      const term = `%${params.search.trim().toLowerCase()}%`;
      query
        .withDeleted()
        .leftJoin(
          UserEntity,
          'student',
          'log.entityType = :studentEntityType AND log.entityId = CAST(student.id AS text)',
          { studentEntityType: 'STUDENT' },
        )
        .leftJoin(
          UserEntity,
          'legacy',
          'log.userRole IS NULL AND log.userId = legacy.id',
        );
      query.andWhere(
        "(LOWER(log.summary) LIKE :term OR LOWER(log.userName) LIKE :term OR LOWER(log.userEmail) LIKE :term OR LOWER(legacy.fullName) LIKE :term OR LOWER(legacy.username) LIKE :term OR LOWER(legacy.email) LIKE :term OR log.entityId LIKE :term OR ('#' || CAST(student.studentCode AS text)) LIKE :term)",
        { term },
      );
    }

    if (params?.entityType && params.entityType !== 'ALL') {
      query.andWhere('log.entityType = :entityType', {
        entityType: params.entityType,
      });
    }

    if (params?.action && params.action !== 'ALL') {
      query.andWhere('log.action = :action', { action: params.action });
    }

    if (params?.userId) {
      query.andWhere('log.userId = :userId', { userId: params.userId });
    }

    query.orderBy('log.createdAt', 'DESC').addOrderBy('log.id', 'DESC');
    query.skip(skip).take(limit);

    const [items, total] = await query.getManyAndCount();

    // entityId identifies the account; the student code is its public identifier.
    // Resolve one page in a single query, including accounts that were soft-deleted.
    const studentIds = [
      ...new Set(
        items
          .filter((item) => item.entityType === 'STUDENT')
          .map((item) => Number(item.entityId))
          .filter((id) => Number.isInteger(id) && id > 0 && id <= 2147483647),
      ),
    ];
    const legacyActorIds = [
      ...new Set(
        items.flatMap((item) =>
          item.userRole === null && item.userId !== null ? [item.userId] : [],
        ),
      ),
    ];
    const [students, actors] = await Promise.all([
      studentIds.length
        ? this.auditLogRepository.manager.getRepository(UserEntity).find({
            select: { id: true, studentCode: true },
            where: { id: In(studentIds) },
            withDeleted: true,
            loadEagerRelations: false,
          })
        : [],
      this.findActors(legacyActorIds),
    ]);
    const studentCodes = new Map(
      students.map((student) => [student.id, student.studentCode]),
    );
    const legacyActors = new Map(actors.map((actor) => [actor.id, actor]));
    const data = items.map((item) => {
      const summary = this.getStatusChangeSummary(item);
      const actor =
        item.userRole === null && item.userId !== null
          ? legacyActors.get(item.userId)
          : undefined;
      const log = actor
        ? {
            ...item,
            summary,
            userName: actorName(actor),
            userEmail: actor.email,
            userRole: staffRole(actor),
          }
        : { ...item, summary };
      return item.entityType === 'STUDENT'
        ? {
            ...log,
            studentCode: studentCodes.get(Number(item.entityId)) ?? null,
          }
        : log;
    });

    return {
      data,
      total,
      page,
      limit,
      totalPages: Math.ceil(total / limit),
    };
  }

  private getStatusChangeSummary(log: AuditLogEntity): string {
    const missingStatus = /thành\s+undefined\s*$/u;
    if (log.action !== 'STATUS_CHANGE' || !missingStatus.test(log.summary)) {
      return log.summary;
    }

    const storedStatus = log.newData?.status;
    const statusRecord =
      storedStatus &&
      typeof storedStatus === 'object' &&
      !Array.isArray(storedStatus)
        ? (storedStatus as Record<string, unknown>)
        : null;
    const statusId =
      log.newData?.statusId ??
      statusRecord?.id ??
      (typeof storedStatus === 'number' ? storedStatus : undefined);
    let label = getStatusLabel(statusId);
    if (label === 'Không xác định') {
      const storedName =
        typeof storedStatus === 'string' ? storedStatus : statusRecord?.name;
      const legacyLabels: Record<string, string> = {
        Active: getStatusLabel(StatusEnum.active),
        Pending: getStatusLabel(StatusEnum.pending),
        Inactive: 'Không hoạt động (nhật ký cũ chưa lưu mã trạng thái)',
        'Đã duyệt': getStatusLabel(StatusEnum.active),
        'Đã hủy': getStatusLabel(StatusEnum.inactive),
        'Đã khóa': 'Đã khóa',
        'Chờ duyệt': getStatusLabel(StatusEnum.pending),
      };
      if (
        typeof storedName === 'string' &&
        Object.prototype.hasOwnProperty.call(legacyLabels, storedName)
      ) {
        label = legacyLabels[storedName];
      }
    }

    return log.summary.replace(
      missingStatus,
      label === 'Không xác định'
        ? '— chưa xác định trạng thái mới (nhật ký cũ thiếu dữ liệu)'
        : `thành ${label}`,
    );
  }

  async getSummaryStats() {
    const logs = this.staffLogs();
    const totalLogs = await logs.clone().getCount();

    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);

    const todayLogs = await logs
      .clone()
      .andWhere('log.createdAt >= :startOfToday', { startOfToday })
      .getCount();

    const mostActive = await logs
      .clone()
      .select('log.userId', 'userId')
      .addSelect(
        'MAX(COALESCE(log.userName, log.userEmail)) FILTER (WHERE log.userRole IS NOT NULL)',
        'name',
      )
      .addSelect('COUNT(log.id)', 'count')
      .groupBy('log.userId')
      .orderBy('count', 'DESC')
      .addOrderBy('log.userId', 'ASC')
      .limit(1)
      .getRawOne<{ userId: number; name: string | null }>();

    let mostActiveUser = mostActive?.name ?? null;
    if (mostActive && !mostActiveUser) {
      const [actor] = await this.findActors([mostActive.userId]);
      mostActiveUser =
        (actor && (actorName(actor) || actor.email)) ||
        `Tài khoản #${mostActive.userId}`;
    }

    const actionCountsRaw = await logs
      .clone()
      .select('log.action', 'action')
      .addSelect('COUNT(log.id)', 'count')
      .groupBy('log.action')
      .getRawMany();

    const actionBreakdown: Record<string, number> = {};
    actionCountsRaw.forEach((r) => {
      actionBreakdown[r.action] = parseInt(r.count, 10);
    });

    const entityCountsRaw = await logs
      .clone()
      .select('log.entityType', 'entityType')
      .addSelect('COUNT(log.id)', 'count')
      .groupBy('log.entityType')
      .getRawMany();

    const entityBreakdown: Record<string, number> = {};
    entityCountsRaw.forEach((r) => {
      entityBreakdown[r.entityType] = parseInt(r.count, 10);
    });

    return {
      totalLogs,
      todayLogs,
      mostActiveUser,
      actionBreakdown,
      entityBreakdown,
    };
  }
}
