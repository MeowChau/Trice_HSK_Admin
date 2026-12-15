import { studyDate } from '../utils/study-date';
import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { UserEntity } from '../users/infrastructure/persistence/relational/entities/user.entity';
import { StudySessionLogEntity } from '../study-sessions/infrastructure/persistence/relational/entities/study-session-log.entity';
import { StatusEnum } from '../statuses/statuses.enum';
import { totalExperience } from '../gamification/experience';
import type { LeaderboardQueryDto } from '../utils/dto/content-query.dto';

@Injectable()
export class LeaderboardService {
  constructor(
    @InjectRepository(UserEntity)
    private readonly userRepository: Repository<UserEntity>,
    @InjectRepository(StudySessionLogEntity)
    private readonly studySessionLogRepository: Repository<StudySessionLogEntity>,
  ) {}

  async getStreakLeaderboard(
    params?: LeaderboardQueryDto,
    currentUserId?: number,
  ) {
    const hskLevel = params?.hskLevel ? Number(params.hskLevel) : undefined;
    const timeframe = params?.timeframe || 'all';
    const limit = params?.limit ? Number(params.limit) : 100;
    const metric = params?.metric ?? 'streak';

    if (metric !== 'streak' && timeframe !== 'all') {
      throw new UnprocessableEntityException({
        status: 422,
        errors: {
          timeframe:
            metric === 'spiritStones'
              ? 'lifetimeSpiritStonesRequireAllTimeframe'
              : 'lifetimeExpRequiresAllTimeframe',
        },
      });
    }

    // Timeframe date boundary
    const now = new Date();
    let timeframeCondition = '';
    const queryParams: (string | number)[] = [];
    let paramIndex = 1;

    if (timeframe === 'month') {
      const startOfMonth = studyDate(now).slice(0, 7) + '-01';
      timeframeCondition = `WHERE "studyDate" >= $${paramIndex}`;
      queryParams.push(startOfMonth);
      paramIndex++;
    } else if (timeframe === 'week') {
      const sevenDaysAgo = studyDate(
        new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000),
      );
      timeframeCondition = `WHERE "studyDate" >= $${paramIndex}`;
      queryParams.push(sevenDaysAgo);
      paramIndex++;
    }

    const todayParameter = `$${paramIndex}`;
    queryParams.push(studyDate(now));

    // 1. Calculate streak metrics using CTE
    const streakSql = `
      WITH filtered_logs AS (
        SELECT "userId", "studyDate"::date as s_date, "durationInSeconds"
        FROM study_session_log
        ${timeframeCondition}
      ),
      user_dates AS (
        SELECT "userId", s_date, bool_or(protected) AS protected
        FROM (
          SELECT "userId", s_date, false AS protected
          FROM filtered_logs WHERE "durationInSeconds" > 0
          UNION ALL
          SELECT "userId", day, protected FROM pet_study_day
          ${timeframeCondition ? 'WHERE day >= $1::date' : ''}
        ) dates
        GROUP BY "userId", s_date
      ),
      ranked_dates AS (
        SELECT
          "userId",
          s_date,
          protected,
          s_date - (DENSE_RANK() OVER (PARTITION BY "userId" ORDER BY s_date) * INTERVAL '1 day') AS grp
        FROM user_dates
      ),
      streak_groups AS (
        SELECT
          "userId",
          COUNT(*) FILTER (WHERE NOT protected) as streak_length,
          MIN(s_date) as start_date,
          MAX(s_date) as end_date
        FROM ranked_dates
        GROUP BY "userId", grp
      ),
      user_totals AS (
        SELECT
          "userId",
          COUNT(DISTINCT s_date) as total_days,
          SUM("durationInSeconds") as total_seconds,
          MAX(s_date) as last_study_date
        FROM filtered_logs
        GROUP BY "userId"
      )
      SELECT
        u.id as "userId",
        COALESCE(MAX(sg.streak_length), 0)::int as "longestStreak",
        COALESCE(MAX(CASE WHEN sg.end_date >= ${todayParameter}::date - INTERVAL '1 day' THEN sg.streak_length ELSE 0 END), 0)::int as "currentStreak",
        COALESCE(ut.total_days, 0)::int as "totalDays",
        COALESCE(ut.total_seconds, 0)::bigint as "totalSeconds",
        ut.last_study_date::text as "lastStudyDate"
      FROM "user" u
      LEFT JOIN streak_groups sg ON u.id = sg."userId"
      LEFT JOIN user_totals ut ON u.id = ut."userId"
      WHERE u."roleId" = 2 AND u."deletedAt" IS NULL
      GROUP BY u.id, ut.total_days, ut.total_seconds, ut.last_study_date;
    `;

    const streakRows: Array<{
      userId: number;
      longestStreak: number;
      currentStreak: number;
      totalDays: number;
      totalSeconds: string | number;
      lastStudyDate: string | null;
    }> = await this.userRepository.query(streakSql, queryParams);

    const streakMap = new Map<number, (typeof streakRows)[0]>();
    streakRows.forEach((row) => streakMap.set(Number(row.userId), row));

    // 2. Fetch users with relations
    const userQuery = this.userRepository
      .createQueryBuilder('user')
      .leftJoinAndSelect('user.photo', 'photo')
      .leftJoinAndSelect('user.status', 'status')
      .where('user.roleId = :roleId', { roleId: 2 })
      .andWhere('user.deletedAt IS NULL');

    if (hskLevel && hskLevel >= 1 && hskLevel <= 9) {
      userQuery.andWhere('user.currentHskLevel = :hskLevel', { hskLevel });
    }

    const students = await userQuery.getMany();

    const todayStr = studyDate(now);
    const yesterdayStr = studyDate(
      new Date(now.getTime() - 24 * 60 * 60 * 1000),
    );

    // Combine user details with streak metrics
    const leaderboard = students.map((student) => {
      const stats = streakMap.get(student.id);
      const currentStreak = stats ? stats.currentStreak : 0;
      const longestStreak = stats ? stats.longestStreak : 0;
      const totalDays = stats ? stats.totalDays : 0;
      const totalSeconds = stats ? Number(stats.totalSeconds) || 0 : 0;
      const lastStudyDate = stats ? stats.lastStudyDate : null;

      let streakStatus: 'active' | 'warning' | 'lost' = 'lost';
      if (lastStudyDate === todayStr) {
        streakStatus = 'active'; // Studied today 🔥
      } else if (lastStudyDate === yesterdayStr) {
        streakStatus = 'warning'; // Studied yesterday, need to study today ⚠️
      }

      let avatarPath: string | null = null;
      if (student.photo?.path) {
        avatarPath = student.photo.path.replace(/\\/g, '/');
      }

      return {
        id: student.id,
        fullName:
          student.fullName ||
          student.firstName ||
          student.username ||
          `Học viên #${student.studentCode || student.id}`,
        email: student.email || student.username,
        studentCode: student.studentCode || null,
        avatarFrame: student.avatarFrame || null,
        level: student.level || 1,
        currentExp: student.currentExp || 0,
        targetHskLevel: student.targetHskLevel || null,
        currentHskLevel: student.currentHskLevel || null,
        photo: avatarPath ? { id: student.photo?.id, path: avatarPath } : null,
        currentStreak,
        longestStreak,
        totalDays,
        totalHours: parseFloat((totalSeconds / 3600).toFixed(1)),
        lastStudyDate,
        streakStatus,
      };
    });

    // Rank historical achievement within the selected timeframe, even when a
    // longer streak has ended. Compare exact seconds before presentation rounding.
    leaderboard.sort((a, b) => {
      if (b.longestStreak !== a.longestStreak) {
        return b.longestStreak - a.longestStreak;
      }
      if (b.totalDays !== a.totalDays) {
        return b.totalDays - a.totalDays;
      }
      const aSeconds = Number(streakMap.get(a.id)?.totalSeconds) || 0;
      const bSeconds = Number(streakMap.get(b.id)?.totalSeconds) || 0;
      return bSeconds - aSeconds || a.id - b.id;
    });

    // 3. Compute KPI Summaries
    const allTimeRecord = leaderboard.reduce(
      (max, item) => Math.max(max, item.longestStreak),
      0,
    );
    // This KPI describes the ongoing streak, independently of the ranking.
    const topStreakItem = leaderboard.reduce<
      (typeof leaderboard)[number] | undefined
    >(
      (top, item) =>
        !top || item.currentStreak > top.currentStreak ? item : top,
      undefined,
    );
    const topStreak = topStreakItem ? topStreakItem.currentStreak : 0;
    const topStreakUser =
      topStreak > 0 && topStreakItem ? topStreakItem.fullName : null;
    const activeStreaksCount = leaderboard.filter(
      (item) => item.currentStreak > 0,
    ).length;
    const totalStudyHours = parseFloat(
      leaderboard.reduce((sum, item) => sum + item.totalHours, 0).toFixed(1),
    );

    const summary = {
      topStreak,
      topStreakUser,
      allTimeRecord,
      activeStreaksCount,
      totalStudents: students.length,
      totalStudyHours,
    };

    if (metric === 'streak') {
      return { summary, leaderboard: leaderboard.slice(0, limit) };
    }

    if (metric === 'spiritStones') {
      const userIds = students.map((student) => student.id);
      if (currentUserId !== undefined && !userIds.includes(currentUserId)) {
        userIds.push(currentUserId);
      }

      const awards = await this.userRepository.query<
        { userId: number; totalSpiritStones: string }[]
      >(
        `SELECT "userId", SUM(amount) AS "totalSpiritStones"
         FROM pet_ledger
         WHERE "userId" = ANY($1::int[]) AND amount > 0
         GROUP BY "userId"`,
        [userIds],
      );
      const earned = new Map(
        awards.map((award) => [award.userId, Number(award.totalSpiritStones)]),
      );
      const ranking = leaderboard
        .map((student) => ({
          ...student,
          totalSpiritStones: earned.get(student.id) ?? 0,
        }))
        .sort(
          (a, b) => b.totalSpiritStones - a.totalSpiritStones || a.id - b.id,
        )
        .map((student, index) => ({ ...student, rank: index + 1 }));

      return {
        metric,
        summary,
        leaderboard: ranking.slice(0, limit),
        myRank:
          ranking.find((student) => student.id === currentUserId)?.rank ?? null,
        myTotalSpiritStones:
          currentUserId === undefined ? null : (earned.get(currentUserId) ?? 0),
      };
    }

    const experienceLeaderboard = leaderboard
      .map((student) => ({
        ...student,
        totalExp: totalExperience(student),
      }))
      .sort((a, b) => b.totalExp - a.totalExp || a.id - b.id)
      .map((student, index) => ({ ...student, rank: index + 1 }));
    const currentUser = experienceLeaderboard.find(
      (student) => student.id === currentUserId,
    );
    let myTotalExp: number | null = currentUser?.totalExp ?? null;

    // A user outside the HSK filter (or a teacher/admin) has no student rank,
    // but can still see their own EXP. Identity comes only from the JWT.
    if (!currentUser && currentUserId !== undefined) {
      const profile = await this.userRepository.findOne({
        where: { id: currentUserId, status: { id: StatusEnum.active } },
        select: { id: true, level: true, currentExp: true },
        loadEagerRelations: false,
      });
      if (profile) myTotalExp = totalExperience(profile);
    }

    return {
      metric: 'exp' as const,
      summary,
      leaderboard: experienceLeaderboard.slice(0, limit),
      myRank: currentUser?.rank ?? null,
      myTotalExp,
    };
  }
}
