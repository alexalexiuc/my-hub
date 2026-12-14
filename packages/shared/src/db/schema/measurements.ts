import { pgTable, serial, text, timestamp, real, uuid, index, integer } from 'drizzle-orm/pg-core';
import type { MeasurementTypeKey, MeasurementEntrySource } from '../../constants/measurements';
export {
  MeasurementTypes,
  measurementTypeKeys,
  MeasurementEntrySources,
  measurementEntrySourceValues,
} from '../../constants/measurements';
export type { MeasurementTypeKey, MeasurementEntrySource } from '../../constants/measurements';
import { users } from './users';

// ---------------------------------------------------------------------------
// Body Measurements tables
// ---------------------------------------------------------------------------
/** Time-series body measurements per user */
export const bodyMeasurements = pgTable(
  'body_measurements',
  {
    id: serial('id').primaryKey(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    typeKey: text('type_key').$type<MeasurementTypeKey>().notNull(),
    date: text('date').notNull(), // YYYY-MM-DD
    value: real('value').notNull(),
    notes: text('notes'),
    entrySource: text('entry_source').notNull().default('hub').$type<MeasurementEntrySource>(),
    /** Optional photo: path relative to the Hub's MEASUREMENT_PHOTOS_ROOT (`<userId>/<uuid>.<ext>`). */
    photoPath: text('photo_path'),
    photoMimeType: text('photo_mime_type'),
    photoByteSize: integer('photo_byte_size'),
    createdAt: timestamp('created_at').notNull().defaultNow(),
  },
  table => [
    index('idx_body_measurements_user').on(table.userId),
    index('idx_body_measurements_date').on(table.date),
    index('idx_body_measurements_user_date').on(table.userId, table.date),
    index('idx_body_measurements_user_type').on(table.userId, table.typeKey),
  ],
);
