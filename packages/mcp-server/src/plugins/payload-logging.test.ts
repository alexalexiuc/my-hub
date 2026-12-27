import { describe, expect, it } from 'vitest';
import { REDACTED_PLACEHOLDER } from '../config/constants';
import { redactSensitiveFields } from './payload-logging';

describe('redactSensitiveFields', () => {
  it('keeps the birth date of a tool call out of the logs', () => {
    const call = (birthDate: string) => ({
      method: 'tools/call',
      params: { name: 'calories_update_profile', arguments: { birthDate, heightCm: 178 } },
    });
    expect(redactSensitiveFields(call('1990-05-14'))).toEqual(call(REDACTED_PLACEHOLDER));
  });
});
