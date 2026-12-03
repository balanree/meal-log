import { sqliteTable, text, integer, real, uniqueIndex, index } from 'drizzle-orm/sqlite-core';
export const entries = sqliteTable('entries', {
  id: text('id').primaryKey(), userId: text('user_id').notNull(), requestId: text('request_id').notNull(),
  date: text('date').notNull(), meal: text('meal').notNull(), food: text('food').notNull(),
  portion: text('portion').notNull(), calories: integer('calories').notNull(),
  proteinG: real('protein_g'), carbsG: real('carbs_g'), fatG: real('fat_g'),
  status: text('status').notNull().default('eaten'),
  source: text('source').notNull(), notes: text('notes').notNull().default(''),
  version: integer('version').notNull().default(1), deleted: integer('deleted').notNull().default(0),
  createdAt: text('created_at').notNull(), updatedAt: text('updated_at').notNull(),
}, t => [uniqueIndex('entry_request').on(t.userId, t.requestId), index('entry_date').on(t.userId, t.date)]);
export const changes = sqliteTable('changes', {
  id: text('id').primaryKey(), userId: text('user_id').notNull(), requestId: text('request_id').notNull(),
  entryId: text('entry_id').notNull(), action: text('action').notNull(),
  before: text('before_json'), after: text('after_json').notNull(), createdAt: text('created_at').notNull(),
}, t => [uniqueIndex('change_request').on(t.userId, t.requestId), index('change_entry').on(t.userId, t.entryId)]);

export const goalSets = sqliteTable('goal_sets', {
  id: text('id').primaryKey(), userId: text('user_id').notNull(), requestId: text('request_id').notNull(),
  effectiveDate: text('effective_date').notNull(), version: integer('version').notNull(),
  calories: integer('calories'), proteinG: real('protein_g'), carbsG: real('carbs_g'), fatG: real('fat_g'),
  notes: text('notes').notNull().default(''), createdAt: text('created_at').notNull(),
}, t => [uniqueIndex('goal_request').on(t.userId, t.requestId), uniqueIndex('goal_version').on(t.userId, t.effectiveDate, t.version)]);
