/**
 * Pure checks for body measurements, shared by the measurement service and the Hub form.
 *
 * Exports:
 *   measurementValueError — why a value is implausible for its measurement type, or null
 */
import { measurementTypeDefinitionsByKey, type MeasurementTypeKey } from '../constants/measurements';

/**
 * Why `value` can't be a real reading of `typeKey` (e.g. "Weight must be between 20 and 400 kg"),
 * or null when it is plausible. An unknown type has no range and is never refused here.
 */
export function measurementValueError(typeKey: string, value: number): string | null {
  const definition = measurementTypeDefinitionsByKey[typeKey as MeasurementTypeKey];
  if (!definition) return null;
  const { label, unit, min, max } = definition;
  return Number.isFinite(value) && value >= min && value <= max
    ? null
    : `${label} must be between ${min} and ${max} ${unit}`;
}
