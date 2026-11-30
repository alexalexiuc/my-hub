import { isIsoDateStr, measurementValueError } from '@my-hub/shared/utils';

export type MeasurementFormErrors = { value?: string; date?: string };

/**
 * Checks a measurement form before it is sent: the value must be a number inside its type's
 * plausible range and the date a real day no later than `today`. The range check is the shared
 * one the server uses; checking here first means a typo gets a message next to the field
 * instead of a toast.
 */
export function validateMeasurementForm(
  form: { typeKey: string; value: string; date: string },
  today: string,
): MeasurementFormErrors {
  const errors: MeasurementFormErrors = {};
  if (form.value.trim() !== '') {
    errors.value = measurementValueError(form.typeKey, Number(form.value)) ?? undefined;
  }
  if (!isIsoDateStr(form.date)) errors.date = 'Pick a date';
  else if (form.date > today) errors.date = "Can't be in the future";
  return errors;
}
