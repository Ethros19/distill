import type { Overview } from './overview'
import { relations } from 'drizzle-orm'
import {
  pgTable,
  uuid,
  timestamp,
  varchar,
  text,
  jsonb,
  smallint,
  real,
  integer,
  bigint,
  boolean,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core'
import type { AgentSpec } from './agent-brief-render'
import type { FeedTopics } from './feed-topics'

// ---------------------------------------------------------------------------
// accounts — customer accounts behind feedback, used to weight signals by
// how many accounts and how much revenue sit behind their evidence
// ---------------------------------------------------------------------------
export const accounts = pgTable(
  'accounts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    name: varchar('name', { length: 200 }).notNull(),
    // Email/web domains that identify this account (e.g. ["acme.com"]).
    // Feedback from contributors at these domains is linked automatically.
    domains: jsonb('domains').notNull().$type<string[]>().default([]),
    // Annual recurring revenue in whole currency units (null = unknown)
    arr: bigint('arr', { mode: 'number' }),
    tier: varchar('tier', { length: 50 }),
    notes: text('notes'),
  },
  (table) => [uniqueIndex('accounts_name_idx').on(table.name)],
)

// How an input was linked to an account. 'manual' links are never
// overwritten by automatic re-matching.
export const ACCOUNT_MATCH_SOURCES = ['domain', 'name', 'manual'] as const
export type AccountMatchSource = (typeof ACCOUNT_MATCH_SOURCES)[number]

// ---------------------------------------------------------------------------
// inputs — raw feedback records captured via email, paste, or other channels
// ---------------------------------------------------------------------------
export const inputs = pgTable(
  'inputs',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    source: varchar('source', { length: 50 }).notNull(),
    contributor: text('contributor').notNull(),
    rawContent: text('raw_content').notNull(),
    summary: text('summary'),
    type: varchar('type', { length: 50 }),
    themes: jsonb('themes').$type<string[]>(),
    urgency: smallint('urgency'),
    confidence: real('confidence'),
    contentHash: varchar('content_hash', { length: 64 }),
    status: varchar('status', { length: 20 }).notNull().default('unprocessed'),
    isFeedback: boolean('is_feedback').notNull().default(true),
    notes: text('notes'),
    stream: varchar('stream', { length: 50 }),
    // RSS feed metadata (nullable — only populated for source='rss')
    feedSourceId: uuid('feed_source_id').references(() => feedSources.id),
    feedUrl: text('feed_url'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    // Customer account behind this input (nullable — linked by contributor
    // email domain, Linear customer name, or set by hand)
    accountId: uuid('account_id').references(() => accounts.id, { onDelete: 'set null' }),
    accountMatchedBy: varchar('account_matched_by', { length: 10 }).$type<AccountMatchSource>(),
  },
  (table) => [
    uniqueIndex('inputs_content_hash_idx').on(table.contentHash),
    index('inputs_status_idx').on(table.status),
    index('inputs_created_at_idx').on(table.createdAt),
    index('inputs_stream_idx').on(table.stream),
    index('inputs_source_idx').on(table.source),
    index('inputs_feed_url_idx').on(table.feedUrl),
    index('inputs_is_feedback_idx').on(table.isFeedback),
    index('inputs_account_id_idx').on(table.accountId),
  ],
)

// ---------------------------------------------------------------------------
// syntheses — synthesis run results (weekly cron, manual, or theme query)
// ---------------------------------------------------------------------------
export const syntheses = pgTable('syntheses', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
  periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
  inputCount: integer('input_count').notNull(),
  signalCount: integer('signal_count').notNull(),
  /** Plain-text version of the overview */
  digestMarkdown: text('digest_markdown'),
  /** The front page (see lib/overview.ts) */
  overview: jsonb('overview').$type<Overview>(),
  trigger: varchar('trigger', { length: 20 }).notNull(),
  industryInputIds: jsonb('industry_input_ids').$type<string[]>(),
})

// ---------------------------------------------------------------------------
// signals — named patterns extracted from a synthesis run
// ---------------------------------------------------------------------------
export const SIGNAL_STATUSES = ['new', 'acknowledged', 'in_progress', 'resolved', 'dismissed'] as const
export type SignalStatus = (typeof SIGNAL_STATUSES)[number]

export const signals = pgTable(
  'signals',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    synthesisId: uuid('synthesis_id')
      .notNull()
      .references(() => syntheses.id),
    statement: text('statement').notNull(),
    reasoning: text('reasoning').notNull(),
    evidence: jsonb('evidence').notNull().$type<string[]>(),
    suggestedAction: text('suggested_action'),
    themes: jsonb('themes').$type<string[]>(),
    strength: smallint('strength').notNull(),
    status: varchar('status', { length: 20 }).notNull().default('new'),
    linearIssueId: varchar('linear_issue_id', { length: 50 }),
    linearIssueUrl: text('linear_issue_url'),
    /** Inputs describing work already in hand (see lib/related-work.ts). Not evidence. */
    relatedWork: jsonb('related_work').$type<string[]>(),
    notes: text('notes'),
    // Account and revenue weighting — recomputed from evidence inputs'
    // accounts whenever accounts or links change (see lib/account-impact.ts)
    accountCount: integer('account_count').notNull().default(0),
    arrTotal: bigint('arr_total', { mode: 'number' }).notNull().default(0),
    // Null until first computed; ranking falls back to strength
    impactScore: real('impact_score'),
    /** Task brief drafted for a coding agent (see agent-brief-render.ts) */
    agentSpec: jsonb('agent_spec').$type<AgentSpec>(),
    agentSpecGeneratedAt: timestamp('agent_spec_generated_at', { withTimezone: true }),
  },
  (table) => [
    index('signals_synthesis_id_idx').on(table.synthesisId),
    index('signals_status_idx').on(table.status),
    index('signals_strength_idx').on(table.strength),
    index('signals_linear_issue_id_idx').on(table.linearIssueId),
    index('signals_impact_score_idx').on(table.impactScore),
  ],
)

// ---------------------------------------------------------------------------
// sessions — from the old shared password. Unused: kept so a schema push doesn't
// drop it under a version that still reads it. Remove once every copy is updated.
// ---------------------------------------------------------------------------
export const sessions = pgTable(
  'sessions',
  {
    token: varchar('token', { length: 64 }).primaryKey(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    lastActivityAt: timestamp('last_activity_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('sessions_expires_at_idx').on(table.expiresAt),
    index('sessions_last_activity_at_idx').on(table.lastActivityAt),
  ],
)

// ---------------------------------------------------------------------------
// login_attempts — from the old shared password. Unused, as above.
// ---------------------------------------------------------------------------
export const loginAttempts = pgTable(
  'login_attempts',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    ip: varchar('ip', { length: 45 }).notNull(), // IPv6 max length
    attemptedAt: timestamp('attempted_at', { withTimezone: true }).notNull().defaultNow(),
    success: boolean('success').notNull().default(false),
  },
  (table) => [
    index('login_attempts_ip_idx').on(table.ip),
    index('login_attempts_attempted_at_idx').on(table.attemptedAt),
  ],
)

// ---------------------------------------------------------------------------
// digest_subscribers — who gets the weekly Signals email, whether or not they can sign
// in (see lib/subscribers.ts). The id is also the secret in unsubscribe links.
// ---------------------------------------------------------------------------
export const digestSubscribers = pgTable('digest_subscribers', {
  id: uuid('id').primaryKey().defaultRandom(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  email: text('email').notNull().unique(),
  name: text('name'),
  /** 'signals' for everyone added now. Rows from before the newsletter moved to Resend can say 'both', or 'newsletter' for someone who never got Signals. */
  edition: varchar('edition', { length: 20 }).$type<'signals' | 'both' | 'newsletter'>().notNull().default('newsletter'),
  /** False once they turn it off */
  active: boolean('active').notNull().default(true),
})

// ---------------------------------------------------------------------------
// settings — key-value configuration (product context, preferences, etc.)
// ---------------------------------------------------------------------------
export const settings = pgTable('settings', {
  key: varchar('key', { length: 50 }).primaryKey(),
  value: text('value').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

// ---------------------------------------------------------------------------
// feed_sources — RSS/Atom feed configurations for automated ingestion
// ---------------------------------------------------------------------------
export const feedSources = pgTable(
  'feed_sources',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    name: varchar('name', { length: 100 }).notNull(),
    url: text('url').notNull(),
    category: varchar('category', { length: 50 }),
    /** Which of the feed's own topics to take. Null takes every story. */
    topics: jsonb('topics').$type<FeedTopics>(),
    enabled: boolean('enabled').notNull().default(true),
    lastPolledAt: timestamp('last_polled_at', { withTimezone: true }),
    lastError: text('last_error'),
  },
  (table) => [
    uniqueIndex('feed_sources_url_idx').on(table.url),
    index('feed_sources_enabled_idx').on(table.enabled),
  ],
)

// ---------------------------------------------------------------------------
// Relations — Drizzle relational query support
// ---------------------------------------------------------------------------
export const feedSourcesRelations = relations(feedSources, ({ many }) => ({
  inputs: many(inputs),
}))

export const inputsRelations = relations(inputs, ({ one }) => ({
  feedSource: one(feedSources, {
    fields: [inputs.feedSourceId],
    references: [feedSources.id],
  }),
  account: one(accounts, {
    fields: [inputs.accountId],
    references: [accounts.id],
  }),
}))

export const accountsRelations = relations(accounts, ({ many }) => ({
  inputs: many(inputs),
}))

// ---------------------------------------------------------------------------
// Inferred types for use across the codebase
// ---------------------------------------------------------------------------
export type Input = typeof inputs.$inferSelect
export type NewInput = typeof inputs.$inferInsert
export type Signal = typeof signals.$inferSelect
export type NewSignal = typeof signals.$inferInsert
export type Synthesis = typeof syntheses.$inferSelect
export type NewSynthesis = typeof syntheses.$inferInsert
export type Session = typeof sessions.$inferSelect
export type NewSession = typeof sessions.$inferInsert
export type LoginAttempt = typeof loginAttempts.$inferSelect
export type NewLoginAttempt = typeof loginAttempts.$inferInsert
export type DigestSubscriber = typeof digestSubscribers.$inferSelect
export type Account = typeof accounts.$inferSelect
export type NewAccount = typeof accounts.$inferInsert
export type FeedSource = typeof feedSources.$inferSelect
export type NewFeedSource = typeof feedSources.$inferInsert
