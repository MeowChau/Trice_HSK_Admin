import { LearningScoresModule } from './learning-scores/learning-scores.module';
import { Module } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { DatabaseExceptionFilter } from './utils/filters/database-exception.filter';
import { ScheduleModule } from '@nestjs/schedule';
import { ThrottlerModule } from '@nestjs/throttler';
import { CacheModule } from '@nestjs/cache-manager';
import { createKeyv } from '@keyv/redis';
import { UsersModule } from './users/users.module';
import { FilesModule } from './files/files.module';
import { AuthModule } from './auth/auth.module';
import databaseConfig from './database/config/database.config';
import authConfig from './auth/config/auth.config';
import appConfig from './config/app.config';
import mailConfig from './mail/config/mail.config';
import fileConfig from './files/config/file.config';
import facebookConfig from './auth-facebook/config/facebook.config';
import googleConfig from './auth-google/config/google.config';
import appleConfig from './auth-apple/config/apple.config';
import path from 'path';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthAppleModule } from './auth-apple/auth-apple.module';
import { AuthFacebookModule } from './auth-facebook/auth-facebook.module';
import { AuthGoogleModule } from './auth-google/auth-google.module';
import { HeaderResolver, I18nModule } from 'nestjs-i18n';
import { TypeOrmConfigService } from './database/typeorm-config.service';
import { MailModule } from './mail/mail.module';
import { HomeModule } from './home/home.module';
import { DataSource, DataSourceOptions } from 'typeorm';
import { AllConfigType } from './config/config.type';
import { SessionModule } from './session/session.module';
import { MailerModule } from './mailer/mailer.module';
import { MongooseModule } from '@nestjs/mongoose';
import { MongooseConfigService } from './database/mongoose-config.service';
import { DatabaseConfig } from './database/config/database-config.type';
import { AnalyticsModule } from './analytics/analytics.module';
import { AiProxyModule } from './ai-proxy/ai-proxy.module';
import { QuestionsModule } from './questions/questions.module';
import { PracticeSetsModule } from './practice-sets/practice-sets.module';
import { ExamsModule } from './exams/exams.module';
import { PetsModule } from './pets/pets.module';
import { GamificationModule } from './gamification/gamification.module';
import { GameModule } from './game/game.module';
import { OfflineGamesModule } from './offline-games/offline-games.module';
import { LeaderboardModule } from './leaderboard/leaderboard.module';
import { AuditLogsModule } from './audit-logs/audit-logs.module';
import { VocabularyModule } from './vocabulary/vocabulary.module';

// <database-block>
const infrastructureDatabaseModule = (databaseConfig() as DatabaseConfig)
  .isDocumentDatabase
  ? MongooseModule.forRootAsync({
      useClass: MongooseConfigService,
    })
  : TypeOrmModule.forRootAsync({
      useClass: TypeOrmConfigService,
      dataSourceFactory: async (options?: DataSourceOptions) => {
        if (!options) throw new Error('Database configuration is missing');
        return new DataSource(options).initialize();
      },
    });
// </database-block>

@Module({
  providers: [{ provide: APP_FILTER, useClass: DatabaseExceptionFilter }],
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [
        databaseConfig,
        authConfig,
        appConfig,
        mailConfig,
        fileConfig,
        facebookConfig,
        googleConfig,
        appleConfig,
      ],
      envFilePath: ['.env'],
    }),
    infrastructureDatabaseModule,
    I18nModule.forRootAsync({
      useFactory: (configService: ConfigService<AllConfigType>) => ({
        fallbackLanguage: configService.getOrThrow('app.fallbackLanguage', {
          infer: true,
        }),
        loaderOptions: {
          path: path.join(__dirname, '/i18n/'),
          watch: process.env.NODE_ENV !== 'production',
        },
      }),
      resolvers: [
        {
          use: HeaderResolver,
          useFactory: (configService: ConfigService<AllConfigType>) => {
            return [
              configService.get('app.headerLanguage', {
                infer: true,
              }),
            ];
          },
          inject: [ConfigService],
        },
      ],
      imports: [ConfigModule],
      inject: [ConfigService],
    }),
    UsersModule,
    FilesModule,
    AuthModule,
    AuthFacebookModule,
    AuthGoogleModule,
    AuthAppleModule,
    SessionModule,
    MailModule,
    MailerModule,
    HomeModule,
    AnalyticsModule,
    LearningScoresModule,
    AiProxyModule,
    QuestionsModule,
    ExamsModule,
    CacheModule.registerAsync({
      isGlobal: true,
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => {
        return {
          stores: [
            createKeyv(
              configService.get<string>('REDIS_URL', { infer: true }) ||
                'redis://localhost:6379/1',
            ),
          ],
          ttl: 60000,
        };
      },
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (configService: ConfigService<AllConfigType>) => [
        {
          ttl: 60000,
          limit: configService.getOrThrow('auth.rateLimit', { infer: true }),
        },
      ],
    }),
    ScheduleModule.forRoot(),
    PetsModule,
    GamificationModule,
    PracticeSetsModule,
    GameModule,
    OfflineGamesModule,
    LeaderboardModule,
    AuditLogsModule,
    VocabularyModule,
  ],
})
export class AppModule {}
