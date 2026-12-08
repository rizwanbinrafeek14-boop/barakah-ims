import { describe, expect, it } from 'vitest';
import { micError } from './calls';

describe('micError', () => {
  it('names the cause', () => {
    expect(micError({ name: 'NotAllowedError' }, 'answer calls')).toMatch(/blocked/);
    expect(micError({ name: 'NotFoundError' }, 'answer calls')).toMatch(/No microphone/);
    expect(micError({ name: 'NotReadableError' }, 'answer calls')).toMatch(/busy/);
    expect(micError(new Error('boom'), 'make calls')).toMatch(/boom/);
  });
});
