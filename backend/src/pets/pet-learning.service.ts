import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { ExamEntity } from '../exams/infrastructure/persistence/relational/entities/exam.entity';
import { LearningAttemptEntity } from '../learning-scores/infrastructure/persistence/relational/entities/learning-attempt.entity';
import type {
  LearningSource,
  SavedScore,
} from '../learning-scores/score-types';
import { UserEntity } from '../users/infrastructure/persistence/relational/entities/user.entity';
import { databaseDate, studyDate } from '../utils/study-date';
import {
  dateOffset,
  examAward,
  examFingerprint,
  streakAward,
} from './pet-rules';
import { PetAccount, PetsService } from './pets.service';

type ExamRewardState =
  | 'pending'
  | 'granted'
  | 'rejected'
  | 'already-rewarded'
  | 'quota'
  | 'not-eligible'
  | 'available';

export interface PetExamReward {
  status: ExamRewardState;
  spiritStonesAwarded: number;
}

interface ReservedExam {
  userId: number;
  groupKey: string;
  attemptId: string;
  studyDate: Date | string;
  hskLevel: number;
  wasExposed: boolean;
  status: 'pending' | 'granted';
}

@Injectable()
export class PetLearningService {
  constructor(
    private readonly db: DataSource,
    private readonly pets: PetsService,
  ) {}

  async recordPing(
    manager: EntityManager,
    userId: number,
    seconds: number,
    now = new Date(),
  ) {
    const account = await this.pets.lockAccount(manager, userId);
    const day = studyDate(now);
    const since = account.state.lastPingAt
      ? (now.getTime() - Date.parse(account.state.lastPingAt)) / 1000
      : 0;
    // Track one clock per account. Overlapping tabs and replayed pings share the same elapsed-time budget.
    const firstToday = account.state.studyDay !== day;
    const accepted = firstToday
      ? Math.min(seconds, 30)
      : since <= 300
        ? Math.max(0, Math.min(seconds, Math.floor(since), 120))
        : 0;
    account.state.lastPingAt = now.toISOString();
    if (firstToday) {
      account.state.studyDay = day;
      account.state.studySeconds = 0;
    }
    account.state.studySeconds = (account.state.studySeconds ?? 0) + accepted;
    if (account.state.studySeconds >= 300)
      await this.qualify(manager, account, day);
    const user = await manager.getRepository(UserEntity).findOne({
      where: { id: userId },
      select: { id: true, dailyStudyTime: true },
      loadEagerRelations: false,
    });
    const goal = (user?.dailyStudyTime ?? 0) * 60;
    if (goal > 0 && account.state.studySeconds >= goal) {
      const { catalog } = await this.pets.config(manager);
      if (await this.claimMarker(manager, account, 'daily_food', day, day))
        this.pets.grantFood(account, catalog.dailyFood, 1);
    }
    await this.pets.saveAccount(manager, account);
  }

  private async claimMarker(
    manager: EntityManager,
    account: PetAccount,
    source: string,
    key: string,
    day: string,
  ) {
    const rows = await manager.query<{ id: string }[]>(
      'INSERT INTO pet_ledger ("userId", source, "sourceKey", "studyDate", amount) VALUES ($1, $2, $3, $4::date, 0) ON CONFLICT DO NOTHING RETURNING id',
      [account.userId, source, key, day],
    );
    return rows.length > 0;
  }

  private async qualify(
    manager: EntityManager,
    account: PetAccount,
    day: string,
  ) {
    if (account.state.streakDay && account.state.streakDay >= day) return;
    const { catalog } = await this.pets.config(manager);
    if (!account.state.streakDay)
      await this.loadHistoricalStreak(manager, account, day);
    const previous = account.state.streakDay;
    const contiguous = previous
      ? await this.bridgeGap(manager, account, previous, day)
      : false;
    account.state.streak = contiguous ? (account.state.streak ?? 0) + 1 : 1;
    account.state.streakRun = contiguous
      ? (account.state.streakRun ?? day)
      : day;
    account.state.streakDay = day;
    await manager.query(
      'INSERT INTO pet_study_day ("userId", day) VALUES ($1, $2::date) ON CONFLICT DO NOTHING',
      [account.userId, day],
    );
    const amount = streakAward(account.state.streak);
    if (amount)
      await this.pets.award(
        manager,
        account,
        'streak',
        account.state.streakRun + ':' + account.state.streak,
        amount,
        day,
      );
    const starter = catalog.eggs.find((egg) => egg.code === catalog.starterEgg);
    if (
      starter &&
      (await this.claimMarker(manager, account, 'starter_egg', 'once', day))
    )
      await this.pets.grantEgg(manager, account, catalog, starter);
  }

  private async loadHistoricalStreak(
    manager: EntityManager,
    account: PetAccount,
    day: string,
  ) {
    const [history] = await manager.query<
      { last: string; start: string; length: number }[]
    >(
      `WITH dates AS (
         SELECT "studyDate"::date AS day FROM study_session_log
         WHERE "userId" = $1 AND "studyDate" < $2::date AND module <> 'daily_checkin'
         GROUP BY "studyDate" HAVING SUM("durationInSeconds") >= 300
       ), groups AS (
         SELECT day, day - row_number() OVER (ORDER BY day)::int AS grp FROM dates
       )
       SELECT MAX(day)::text AS last, MIN(day)::text AS start, COUNT(*)::int AS length
       FROM groups GROUP BY grp ORDER BY MAX(day) DESC LIMIT 1`,
      [account.userId, day],
    );
    if (history) {
      account.state.streakDay = history.last;
      account.state.streakRun = history.start;
      account.state.streak = history.length;
    }
  }

  private async bridgeGap(
    manager: EntityManager,
    account: PetAccount,
    previous: string,
    today: string,
  ) {
    const yesterday = dateOffset(today, -1);
    if (previous === yesterday) return true;
    const pet = await this.pets.activePet(manager, account.userId);
    const { catalog } = await this.pets.config(manager);
    const limit = this.pets.effect(pet, catalog, 'streak');
    if (!pet || !limit || previous < dateOffset(today, -32)) return false;
    const usage = { ...pet.skill.usedByMonth };
    const gap: string[] = [];
    for (
      let day = dateOffset(previous, 1);
      day < today;
      day = dateOffset(day, 1)
    ) {
      if (
        studyDate(pet.createdAt) > day ||
        (pet.skill.activeSince && pet.skill.activeSince > day)
      )
        return false;
      const month = day.slice(0, 7);
      if ((usage[month] ?? 0) >= limit) return false;
      usage[month] = (usage[month] ?? 0) + 1;
      gap.push(day);
    }
    for (const day of gap)
      await manager.query(
        'INSERT INTO pet_study_day ("userId", day, protected) VALUES ($1, $2::date, true) ON CONFLICT DO NOTHING',
        [account.userId, day],
      );
    await manager.query(
      'UPDATE pet_companion SET skill = $2::jsonb WHERE id = $1',
      [pet.id, JSON.stringify({ ...pet.skill, usedByMonth: usage })],
    );
    return true;
  }

  private async relatedExamGroup(
    manager: EntityManager,
    examId: number,
    items: LearningSource['items'],
  ) {
    const [mapping] = await manager.query<{ groupKey: string }[]>(
      'SELECT "groupKey" FROM pet_exam_group WHERE "examId" = $1',
      [examId],
    );
    return mapping?.groupKey ?? examFingerprint(items);
  }

  private async quota(manager: EntityManager, userId: number, day: string) {
    const [counts] = await manager.query<{ daily: number; weekly: number }[]>(
      'SELECT count(*) FILTER (WHERE "studyDate" = $2::date)::int AS daily, count(*)::int AS weekly FROM pet_exam_reward WHERE "userId" = $1 AND "studyDate" BETWEEN $2::date - 6 AND $2::date',
      [userId, day],
    );
    return counts.daily >= 1 || counts.weekly >= 4;
  }

  private async rewardRow(
    manager: EntityManager,
    userId: number,
    groupKey: string,
  ) {
    const [row] = await manager.query<ReservedExam[]>(
      'SELECT * FROM pet_exam_reward WHERE "userId" = $1 AND "groupKey" = $2',
      [userId, groupKey],
    );
    return row;
  }

  private async examinedBefore(
    manager: EntityManager,
    attempt: LearningAttemptEntity,
    groupKey: string,
  ) {
    const ids = attempt.snapshot.source.items.map((item) => item.id);
    const [previous] = await manager.query<{ found: boolean }[]>(
      'SELECT EXISTS (SELECT 1 FROM pet_exam_exposure WHERE "userId" = $1 AND "groupKey" = $2) OR EXISTS (' +
        'SELECT 1 FROM learning_attempt_history h LEFT JOIN pet_exam_group m ON h.kind = \'exam\' AND m."examId" = h."sourceId" ' +
        'WHERE h."userId" = $1 AND h.id <> $3 AND h.status = \'submitted\' AND ' +
        '(m."groupKey" = $2 OR (h.kind = \'exam\' AND h."sourceId" = $4) OR EXISTS (' +
        "SELECT 1 FROM jsonb_array_elements(h.snapshot->'source'->'items') item WHERE (item->>'id')::int = ANY($5::int[])))) AS found",
      [attempt.userId, groupKey, attempt.id, attempt.sourceId, ids],
    );
    return previous.found;
  }

  private eligible(attempt: LearningAttemptEntity, grade: SavedScore): boolean {
    const source = attempt.snapshot.source;
    if (
      !(
        grade.totalQuestions > 0 &&
        grade.answeredCount * 5 >= grade.totalQuestions * 4 &&
        new Set(source.items.map((item) => item.id)).size ===
          source.items.length
      )
    )
      return false;
    return source.items.every(
      (item) =>
        item.question &&
        item.question.hskLevel === source.level &&
        item.question.payload?.contentUnavailable !== true &&
        item.question.payload?.reviewRequired !== true,
    );
  }

  async onSubmit(
    manager: EntityManager,
    attempt: LearningAttemptEntity,
  ): Promise<PetExamReward | undefined> {
    if (!attempt.result || !attempt.submittedAt) return;
    const day = studyDate(attempt.submittedAt);
    const grade = attempt.result;
    const account = await this.pets.lockAccount(manager, attempt.userId);
    if (attempt.kind === 'set') {
      const [prior] = await manager.query<{ found: boolean }[]>(
        'SELECT EXISTS (SELECT 1 FROM learning_attempt_history WHERE "userId" = $1 AND kind = \'set\' AND "sourceId" = $2 AND id <> $3 AND status = \'submitted\') AS found',
        [attempt.userId, attempt.sourceId, attempt.id],
      );
      if (
        !prior.found &&
        this.eligible(attempt, grade) &&
        grade.correctCount > 0
      )
        await this.qualify(manager, account, day);
      await this.pets.saveAccount(manager, account);
      return;
    }

    const group = await this.relatedExamGroup(
      manager,
      attempt.sourceId,
      attempt.snapshot.source.items,
    );
    await manager.query(
      'INSERT INTO pet_exam_group ("examId", "groupKey") VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [attempt.sourceId, group],
    );
    const [mapping] = await manager.query<{ groupKey: string }[]>(
      'SELECT "groupKey" FROM pet_exam_group WHERE "examId" = $1 FOR SHARE',
      [attempt.sourceId],
    );
    const groupKey = mapping.groupKey;
    const exposed = await this.examinedBefore(manager, attempt, groupKey);
    await manager.query(
      'INSERT INTO pet_exam_exposure ("userId", "groupKey") VALUES ($1, $2) ON CONFLICT DO NOTHING',
      [attempt.userId, groupKey],
    );
    if (!this.eligible(attempt, grade))
      return { status: 'not-eligible', spiritStonesAwarded: 0 };
    const previous = await this.rewardRow(manager, attempt.userId, groupKey);
    if (previous)
      return {
        status: previous.status === 'pending' ? 'pending' : 'already-rewarded',
        spiritStonesAwarded: 0,
      };
    if (!exposed) await this.qualify(manager, account, day);
    if (await this.quota(manager, attempt.userId, day)) {
      await this.pets.saveAccount(manager, account);
      return { status: 'quota', spiritStonesAwarded: 0 };
    }
    const [reservation] = await manager.query<ReservedExam[]>(
      'INSERT INTO pet_exam_reward ("userId", "groupKey", "attemptId", "studyDate", "hskLevel", "wasExposed", status) VALUES ($1, $2, $3, $4::date, $5, $6, \'pending\') RETURNING *',
      [attempt.userId, groupKey, attempt.id, day, attempt.hskLevel, exposed],
    );
    let result: PetExamReward = { status: 'pending', spiritStonesAwarded: 0 };
    const fullyGraded = grade.gradedCount === grade.totalQuestions;
    if (fullyGraded) {
      const possible = grade.sections.reduce(
        (total, part) => total + part.possible,
        0,
      );
      const earned = grade.sections.reduce(
        (total, part) => total + part.earned,
        0,
      );
      if (grade.totalScore !== null && grade.maxScore > 0)
        result = await this.finalize(
          manager,
          account,
          reservation,
          grade.totalScore,
          grade.maxScore,
        );
      else if (possible > 0)
        result = await this.finalize(
          manager,
          account,
          reservation,
          earned,
          possible,
        );
    }
    await this.pets.saveAccount(manager, account);
    return result;
  }

  private async finalize(
    manager: EntityManager,
    account: PetAccount,
    reward: ReservedExam,
    earned: number,
    max: number,
  ): Promise<PetExamReward> {
    const day = databaseDate(reward.studyDate);
    const amount = reward.wasExposed
      ? 15
      : examAward(earned, max, reward.hskLevel);
    const grant = await this.pets.award(
      manager,
      account,
      'exam',
      reward.groupKey,
      amount,
      day,
    );
    await manager.query(
      'UPDATE pet_exam_reward SET status = \'granted\' WHERE "attemptId" = $1',
      [reward.attemptId],
    );
    return {
      status: 'granted',
      spiritStonesAwarded: grant.spiritStonesAwarded,
    };
  }

  async reviewExam(
    attemptId: string,
    approved: boolean,
    score?: number,
    max?: number,
  ) {
    return this.db.transaction(async (manager) => {
      const repo = manager.getRepository(LearningAttemptEntity);
      const previous = await repo.findOneBy({ id: attemptId, kind: 'exam' });
      if (!previous?.result)
        throw new NotFoundException('Không tìm thấy bài thi.');
      // Match the lock order used at submission and avoid overwriting a newer status.
      const account = await this.pets.lockAccount(manager, previous.userId);
      const attempt = await repo.findOneByOrFail({ id: attemptId });
      const [row] = await manager.query<ReservedExam[]>(
        'SELECT * FROM pet_exam_reward WHERE "attemptId" = $1',
        [attemptId],
      );
      if (
        row?.status === 'granted' ||
        attempt.result?.spiritReward?.status === 'rejected'
      )
        return attempt.result?.spiritReward;
      if (!row)
        throw new ConflictException('Bài thi không có suất thưởng chờ chấm.');
      let outcome: PetExamReward;
      if (approved) {
        if (
          score === undefined ||
          max === undefined ||
          max <= 0 ||
          score < 0 ||
          score > max
        )
          throw new ConflictException('Điểm chấm và điểm tối đa không hợp lệ.');
        outcome = await this.finalize(manager, account, row, score, max);
      } else {
        await manager.query(
          'DELETE FROM pet_exam_reward WHERE "attemptId" = $1',
          [attemptId],
        );
        outcome = { status: 'rejected', spiritStonesAwarded: 0 };
      }
      await this.pets.saveAccount(manager, account);
      await repo.update(attemptId, {
        result: { ...attempt.result!, spiritReward: outcome },
      });
      return outcome;
    });
  }

  pendingExams() {
    return this.db.query(
      'SELECT "attemptId", "userId", "studyDate", "hskLevel" FROM pet_exam_reward WHERE status = \'pending\' ORDER BY "studyDate", "attemptId" LIMIT 100',
    );
  }

  async examStatus(userId: number, examId: number): Promise<PetExamReward> {
    const exam = await this.db.getRepository(ExamEntity).findOne({
      where: { id: examId },
      relations: ['sections', 'sections.sectionQuestions'],
    });
    if (!exam) throw new NotFoundException('Không tìm thấy đề thi.');
    const items = exam.sections.flatMap((section) =>
      section.sectionQuestions.map((link) => ({
        id: link.questionId,
        question: null,
      })),
    );
    const key = await this.relatedExamGroup(this.db.manager, examId, items);
    const row = await this.rewardRow(this.db.manager, userId, key);
    if (row)
      return {
        status: row.status === 'pending' ? 'pending' : 'already-rewarded',
        spiritStonesAwarded: 0,
      };
    const full = await this.quota(this.db.manager, userId, studyDate());
    return { status: full ? 'quota' : 'available', spiritStonesAwarded: 0 };
  }

  async setExamGroup(examId: number, groupKey: string) {
    return this.db.transaction(async (manager) => {
      if (!(await manager.getRepository(ExamEntity).existsBy({ id: examId })))
        throw new NotFoundException('Không tìm thấy đề thi.');
      await manager.query(
        'INSERT INTO pet_exam_group ("examId", "groupKey") VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [examId, groupKey],
      );
      const [current] = await manager.query<{ groupKey: string }[]>(
        'SELECT "groupKey" FROM pet_exam_group WHERE "examId" = $1 FOR UPDATE',
        [examId],
      );
      const [used] = await manager.query<{ found: boolean }[]>(
        'SELECT EXISTS (SELECT 1 FROM pet_exam_reward WHERE "groupKey" = $1) AS found',
        [current.groupKey],
      );
      if (used.found && current.groupKey !== groupKey)
        throw new ConflictException(
          'Không thể đổi nhóm khi đề đã có lượt thưởng.',
        );
      await manager.query(
        'UPDATE pet_exam_group SET "groupKey" = $2 WHERE "examId" = $1',
        [examId, groupKey],
      );
      return { examId, groupKey };
    });
  }
}
