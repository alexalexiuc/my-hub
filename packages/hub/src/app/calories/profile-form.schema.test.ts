import { describe, expect, it } from 'vitest';
import { ProfileFormSchema, buildFormValues, formToProfileBody, macroGoalErrors } from './profile-form.schema';

const BLANK = buildFormValues(null, undefined);

describe('ProfileFormSchema', () => {
  it('refuses a minimum above the maximum, on the minimum field', () => {
    const result = ProfileFormSchema.safeParse({ ...BLANK, goalMinCalories: '2200', goalMaxCalories: '1800' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['goalMinCalories']);
  });

  it('accepts either bound alone, or min equal to max', () => {
    expect(ProfileFormSchema.safeParse({ ...BLANK, goalMinCalories: '2200' }).success).toBe(true);
    expect(ProfileFormSchema.safeParse({ ...BLANK, goalMinCalories: '2000', goalMaxCalories: '2000' }).success).toBe(
      true,
    );
  });

  it('refuses out-of-range values with a message on the field', () => {
    const result = ProfileFormSchema.safeParse({
      ...BLANK,
      goalType: 'weight_loss',
      goalWeeklyRateKg: '2.5',
      age: '500',
      heightCm: '5000',
    });
    expect(result.success).toBe(false);
    const byField = Object.fromEntries(result.error!.issues.map(i => [i.path[0], i.message]));
    expect(byField.goalWeeklyRateKg).toBe('Rate must be between 0.1 and 2');
    expect(byField.age).toMatch(/Age must be between/);
    expect(byField.heightCm).toMatch(/Height must be between/);
  });

  // Hidden for a maintain goal, the field and its error can't be seen, so Save silently did nothing.
  it("doesn't range-check the rate and goal weight of a goal that has neither", () => {
    const hidden = { goalWeeklyRateKg: '3', goalTargetWeightKg: '5' };
    expect(ProfileFormSchema.safeParse({ ...BLANK, goalType: 'maintain', ...hidden }).success).toBe(true);
    expect(ProfileFormSchema.safeParse({ ...BLANK, goalType: 'weight_gain', ...hidden }).success).toBe(false);
  });

  // The API takes whole years: 30.5 passed here and came back as a 400.
  it('refuses a fractional age', () => {
    const result = ProfileFormSchema.safeParse({ ...BLANK, age: '30.5' });
    expect(result.error?.issues[0]?.message).toBe('Age must be a whole number');
  });
});

describe('formToProfileBody', () => {
  it('sends no rate or goal weight for a goal without them, whatever the hidden fields hold', () => {
    const values = { ...BLANK, goalWeeklyRateKg: '0.5', goalTargetWeightKg: '80' };
    expect(formToProfileBody({ ...values, goalType: 'maintain' }, 'g', null)).toMatchObject({
      goalWeeklyRateKg: null,
      goalTargetWeightKg: null,
    });
    expect(formToProfileBody({ ...values, goalType: 'weight_loss' }, 'g', null)).toMatchObject({
      goalWeeklyRateKg: 0.5,
      goalTargetWeightKg: 80,
    });
  });

  it('rounds the gym-day bonus to whole kcal', () => {
    expect(formToProfileBody({ ...BLANK, gymDayCalorieBonus: '250.6' }, 'g', null).gymDayCalorieBonus).toBe(251);
  });

  it('converts % macros to grams against max calories', () => {
    const body = formToProfileBody(
      { ...BLANK, goalMaxCalories: '2000', goalProtein: '30', goalCarbs: '40', goalFat: '30' },
      '%',
      2000,
    );
    expect(body).toMatchObject({ goalProtein: 150, goalCarbs: 200, goalFat: 67 });
  });

  it('sends null for cleared goals and basics so saving clears them', () => {
    expect(formToProfileBody(BLANK, 'g', null)).toMatchObject({
      age: null,
      sex: null,
      heightCm: null,
      activityLevel: null,
      goalType: null,
      goalMinCalories: null,
      goalProtein: null,
    });
  });
});

describe('macroGoalErrors', () => {
  // In % mode the grams only exist after conversion, so the schema can't see them; the API caps them at 2,000 g.
  it('flags a macro goal the API would refuse, once converted to grams', () => {
    const values = { ...BLANK, goalMaxCalories: '20000', goalFat: '100' };
    expect(macroGoalErrors(formToProfileBody(values, '%', 20000))).toEqual([
      ['goalFat', "Fat can't be more than 2000 g a day"],
    ]);
    expect(macroGoalErrors(formToProfileBody({ ...BLANK, goalProtein: '180' }, 'g', null))).toEqual([]);
  });
});
