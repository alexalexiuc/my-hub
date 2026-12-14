/**
 * Body measurement service.
 *
 * Exports:
 *   logMeasurement       — inserts a single body measurement row
 *   logMeasurementsBatch — inserts multiple measurements sharing one createdAt timestamp
 *   getMeasurements      — fetches measurements with type/date/entrySource filters
 *   getMeasurementById   — one measurement the user owns, or null
 *   getLatestMeasurementsPerType — latest value per measurement type for a user
 *   updateMeasurement    — patches type/value/date/notes on one measurement
 *   deleteMeasurement    — deletes a single measurement by id + userId
 *   deleteAllUserMeasurements — bulk delete all measurements for a user
 *   setMeasurementPhoto  — attaches (or replaces) the photo of one measurement
 *   clearMeasurementPhoto — detaches the photo of one measurement
 *   MeasurementInputError — an out-of-range value, or a date that isn't a real, non-future day
 */
import { and, desc, eq, between } from 'drizzle-orm';
import { db } from '../../db/client';
import { bodyMeasurements } from '../../db/schema/measurements';
import type { MeasurementTypeKey, MeasurementEntrySource } from '../../db/schema/measurements';
import type { BodyMeasurement, NewBodyMeasurement } from '../../types';
import { measurementTypeDefinitionsByKey } from '../../constants';
import { omitUndefined } from '../../utils/objects';
import { MeasurementTypes } from '../../constants';
import { freezeDayTargets } from '../calories/day-targets';
import { UserInputError } from '../../utils/errors';
import { isIsoDateStr, latestPossibleTodayStr } from '../../utils/dates';
import { measurementValueError } from '../../utils/measurements';
import { isFutureDateForUser } from '../users/users';

/** Thrown for a measurement that cannot be a real reading: out of its type's range, or not on a real, past day. */
export class MeasurementInputError extends UserInputError {}

/*
 * The date column is text, so "garbage" sorted after every real date and became the "latest"
 * weigh-in: one bad automation call set every calorie target from a weight of −90. Every write
 * path (Hub, automation, MCP) comes through here, so the rule holds whichever one is used.
 */
function assertValidMeasurement(item: { typeKey?: MeasurementTypeKey; value?: number; date?: string }): void {
  if (item.date !== undefined) {
    if (!isIsoDateStr(item.date)) throw new MeasurementInputError(`"${item.date}" is not a real date (YYYY-MM-DD)`);
    if (item.date > latestPossibleTodayStr()) {
      throw new MeasurementInputError(`A measurement can't be dated in the future (${item.date})`);
    }
  }
  const valueError =
    item.value !== undefined && item.typeKey !== undefined ? measurementValueError(item.typeKey, item.value) : null;
  if (valueError) throw new MeasurementInputError(valueError);
}

/**
 * Validates measurements about to be written for `userId`. A date that is today somewhere on
 * Earth but tomorrow for the user is judged by their own today: the UTC+14 bound alone let a
 * user in UTC−5 log tomorrow's weigh-in on a Monday evening (`isFutureDateForUser`; a known
 * `timezone` saves looking the user up).
 */
async function assertValidMeasurements(
  userId: string,
  items: { typeKey?: MeasurementTypeKey; value?: number; date?: string }[],
  timezone?: string | null,
): Promise<void> {
  items.forEach(assertValidMeasurement);
  const latest = items.reduce<string>((max, i) => (i.date !== undefined && i.date > max ? i.date : max), '');
  if (latest && (await isFutureDateForUser(userId, latest, timezone))) {
    throw new MeasurementInputError(`A measurement can't be dated in the future (${latest})`);
  }
}

export interface GetMeasurementsFilter {
  typeKey?: MeasurementTypeKey;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
  entrySource?: MeasurementEntrySource;
}

export interface MeasurementWithType extends BodyMeasurement {
  typeLabel: string;
  typeUnit: string;
}

function withTypeMetadata(row: BodyMeasurement): MeasurementWithType {
  const type = measurementTypeDefinitionsByKey[row.typeKey] || { label: row.typeKey, unit: '' };
  return {
    ...row,
    value: roundMeasurementValue(row.value),
    typeLabel: type.label,
    typeUnit: type.unit,
  };
}

/** Rounds a measurement value to 4 decimal places to avoid IEEE 754 floating-point artifacts. */
function roundMeasurementValue(value: number): number {
  return Math.round(value * 10000) / 10000;
}

/**
 * Inserts one body measurement; throws `MeasurementInputError` for an implausible value or a bad or
 * future date. Pass the user's `timezone` when the caller has it (null = none set), so no user
 * lookup is needed.
 */
export async function logMeasurement(
  data: Omit<NewBodyMeasurement, 'id' | 'createdAt'>,
  { timezone }: { timezone?: string | null } = {},
): Promise<BodyMeasurement> {
  await assertValidMeasurements(data.userId, [data], timezone);
  // A new weigh-in moves every live calorie range; past days keep the one they had.
  if (data.typeKey === MeasurementTypes.Weight) await freezeDayTargets(data.userId);
  const [row] = await db
    .insert(bodyMeasurements)
    .values({ ...data, value: roundMeasurementValue(data.value) })
    .returning();
  if (!row) throw new Error('Insert did not return a row');
  return { ...row, value: roundMeasurementValue(row.value) };
}

/**
 * Inserts multiple measurements in one query, all sharing the same createdAt
 * timestamp. Used by the automation endpoint to keep batch entries correlated.
 */
export async function logMeasurementsBatch(
  userId: string,
  items: Array<{ typeKey: MeasurementTypeKey; value: number; date: string; notes?: string }>,
  entrySource: MeasurementEntrySource,
): Promise<BodyMeasurement[]> {
  await assertValidMeasurements(userId, items);
  if (items.some(i => i.typeKey === MeasurementTypes.Weight)) await freezeDayTargets(userId);
  const now = new Date();
  const rows = await db
    .insert(bodyMeasurements)
    .values(
      items.map(item => ({
        userId,
        typeKey: item.typeKey,
        value: roundMeasurementValue(item.value),
        date: item.date,
        notes: item.notes,
        entrySource,
        createdAt: now,
      })),
    )
    .returning();
  return rows.map(row => ({ ...row, value: roundMeasurementValue(row.value) }));
}

export async function getMeasurements(
  userId: string,
  filter: GetMeasurementsFilter = {},
): Promise<MeasurementWithType[]> {
  const { typeKey, dateFrom, dateTo, limit = 100, entrySource } = filter;

  const conditions = [eq(bodyMeasurements.userId, userId)];
  if (typeKey !== undefined) conditions.push(eq(bodyMeasurements.typeKey, typeKey));
  if (entrySource !== undefined) conditions.push(eq(bodyMeasurements.entrySource, entrySource));
  if (dateFrom !== undefined && dateTo !== undefined) {
    conditions.push(between(bodyMeasurements.date, dateFrom, dateTo));
  } else if (dateFrom !== undefined) {
    conditions.push(between(bodyMeasurements.date, dateFrom, '9999-12-31'));
  } else if (dateTo !== undefined) {
    conditions.push(between(bodyMeasurements.date, '0001-01-01', dateTo));
  }

  const rows = await db
    .select({
      id: bodyMeasurements.id,
      userId: bodyMeasurements.userId,
      typeKey: bodyMeasurements.typeKey,
      date: bodyMeasurements.date,
      value: bodyMeasurements.value,
      notes: bodyMeasurements.notes,
      entrySource: bodyMeasurements.entrySource,
      photoPath: bodyMeasurements.photoPath,
      photoMimeType: bodyMeasurements.photoMimeType,
      photoByteSize: bodyMeasurements.photoByteSize,
      createdAt: bodyMeasurements.createdAt,
    })
    .from(bodyMeasurements)
    .where(and(...conditions))
    .orderBy(desc(bodyMeasurements.date), desc(bodyMeasurements.createdAt))
    .limit(limit);

  return rows.map(withTypeMetadata);
}

/** One measurement the user owns, or null. */
export async function getMeasurementById(id: number, userId: string): Promise<BodyMeasurement | null> {
  const [row] = await db
    .select()
    .from(bodyMeasurements)
    .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)));
  return row ? { ...row, value: roundMeasurementValue(row.value) } : null;
}

/** Returns the latest measurement value for each type the user has recorded */
export async function getLatestMeasurementsPerType(userId: string): Promise<MeasurementWithType[]> {
  const allRows = await db
    .select({
      id: bodyMeasurements.id,
      userId: bodyMeasurements.userId,
      typeKey: bodyMeasurements.typeKey,
      date: bodyMeasurements.date,
      value: bodyMeasurements.value,
      notes: bodyMeasurements.notes,
      entrySource: bodyMeasurements.entrySource,
      photoPath: bodyMeasurements.photoPath,
      photoMimeType: bodyMeasurements.photoMimeType,
      photoByteSize: bodyMeasurements.photoByteSize,
      createdAt: bodyMeasurements.createdAt,
    })
    .from(bodyMeasurements)
    .where(eq(bodyMeasurements.userId, userId))
    .orderBy(desc(bodyMeasurements.date), desc(bodyMeasurements.createdAt));

  // Keep only the latest entry per typeKey
  const seen = new Set<MeasurementTypeKey>();
  const latest: MeasurementWithType[] = [];
  for (const row of allRows) {
    if (!seen.has(row.typeKey)) {
      seen.add(row.typeKey);
      latest.push(withTypeMetadata(row));
    }
  }
  return latest;
}

export async function deleteAllUserMeasurements(userId: string): Promise<number> {
  const rows = await db
    .delete(bodyMeasurements)
    .where(eq(bodyMeasurements.userId, userId))
    .returning({ id: bodyMeasurements.id });
  return rows.length;
}

/**
 * Patch one measurement the user owns. `undefined` leaves a field alone; `notes` may be set to
 * `null` to clear it. Returns null when no row with that id belongs to the user.
 */
export async function updateMeasurement(
  id: number,
  userId: string,
  data: Partial<Pick<BodyMeasurement, 'typeKey' | 'value' | 'date' | 'notes'>>,
): Promise<BodyMeasurement | null> {
  // Type and value are judged together, so a patch carrying only one is completed from the row:
  // a new value against the stored type, and a new type against the stored value (turning 8,000
  // steps into a weight must not produce an 8,000 kg weigh-in).
  const stored =
    (data.value === undefined) !== (data.typeKey === undefined) ? await queryStoredTypeAndValue(id, userId) : null;
  await assertValidMeasurements(userId, [
    { ...data, typeKey: data.typeKey ?? stored?.typeKey, value: data.value ?? stored?.value },
  ]);
  // The row may be (or become) a weigh-in, which only a read would tell; freezing first keeps past
  // ranges put, and after the first freeze it stores at most the days since the last one.
  await freezeDayTargets(userId);
  const [row] = await db
    .update(bodyMeasurements)
    // Rounded like a new entry, so an edit stores no float noise either.
    .set(omitUndefined({ ...data, value: data.value === undefined ? undefined : roundMeasurementValue(data.value) }))
    .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)))
    .returning();
  return row ? { ...row, value: roundMeasurementValue(row.value) } : null;
}

async function queryStoredTypeAndValue(
  id: number,
  userId: string,
): Promise<{ typeKey: MeasurementTypeKey; value: number } | undefined> {
  const [row] = await db
    .select({ typeKey: bodyMeasurements.typeKey, value: bodyMeasurements.value })
    .from(bodyMeasurements)
    .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)));
  return row;
}

export async function deleteMeasurement(id: number, userId: string): Promise<BodyMeasurement | null> {
  await freezeDayTargets(userId);
  const [row] = await db
    .delete(bodyMeasurements)
    .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)))
    .returning();
  return row ?? null;
}

export interface MeasurementPhotoInfo {
  photoPath: string;
  photoMimeType: string;
  photoByteSize: number;
}

/**
 * Attaches a stored photo to a measurement the user owns, replacing any earlier one. Returns the measurement and
 * the replaced photo's path (for the caller to delete the old file), or null when no such measurement belongs to
 * the user. The file itself lives on the Hub's disk; this only records where.
 */
export async function setMeasurementPhoto(
  id: number,
  userId: string,
  photo: MeasurementPhotoInfo,
): Promise<{ measurement: BodyMeasurement; previousPhotoPath: string | null } | null> {
  return db.transaction(async tx => {
    const [current] = await tx
      .select({ photoPath: bodyMeasurements.photoPath })
      .from(bodyMeasurements)
      .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)))
      .for('update');
    if (!current) return null;
    const [row] = await tx
      .update(bodyMeasurements)
      .set(photo)
      .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)))
      .returning();
    if (!row) return null;
    return { measurement: { ...row, value: roundMeasurementValue(row.value) }, previousPhotoPath: current.photoPath };
  });
}

/**
 * Detaches the photo from a measurement the user owns. Returns the removed photo's path (null when it had none),
 * or undefined when no such measurement belongs to the user.
 */
export async function clearMeasurementPhoto(id: number, userId: string): Promise<string | null | undefined> {
  return db.transaction(async tx => {
    const [current] = await tx
      .select({ photoPath: bodyMeasurements.photoPath })
      .from(bodyMeasurements)
      .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)))
      .for('update');
    if (!current) return undefined;
    await tx
      .update(bodyMeasurements)
      .set({ photoPath: null, photoMimeType: null, photoByteSize: null })
      .where(and(eq(bodyMeasurements.id, id), eq(bodyMeasurements.userId, userId)));
    return current.photoPath;
  });
}
