import { describe, it, expect, afterEach } from 'bun:test';
import { isDevRuntime, isDeveloperFeedbackEnabled, isSmithCliEnabled, isEmbeddedServerEnabled } from '../feature-flags.ts';

const ORIGINAL_ENV = {
  NODE_ENV: process.env.NODE_ENV,
  SMITH_DEBUG: process.env.SMITH_DEBUG,
  SMITH_FEATURE_DEVELOPER_FEEDBACK: process.env.SMITH_FEATURE_DEVELOPER_FEEDBACK,
  SMITH_FEATURE_SMITH_CLI: process.env.SMITH_FEATURE_SMITH_CLI,
  SMITH_FEATURE_EMBEDDED_SERVER: process.env.SMITH_FEATURE_EMBEDDED_SERVER,
};

afterEach(() => {
  if (ORIGINAL_ENV.NODE_ENV === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = ORIGINAL_ENV.NODE_ENV;

  if (ORIGINAL_ENV.SMITH_DEBUG === undefined) delete process.env.SMITH_DEBUG;
  else process.env.SMITH_DEBUG = ORIGINAL_ENV.SMITH_DEBUG;

  if (ORIGINAL_ENV.SMITH_FEATURE_DEVELOPER_FEEDBACK === undefined) delete process.env.SMITH_FEATURE_DEVELOPER_FEEDBACK;
  else process.env.SMITH_FEATURE_DEVELOPER_FEEDBACK = ORIGINAL_ENV.SMITH_FEATURE_DEVELOPER_FEEDBACK;

  if (ORIGINAL_ENV.SMITH_FEATURE_SMITH_CLI === undefined) delete process.env.SMITH_FEATURE_SMITH_CLI;
  else process.env.SMITH_FEATURE_SMITH_CLI = ORIGINAL_ENV.SMITH_FEATURE_SMITH_CLI;

  if (ORIGINAL_ENV.SMITH_FEATURE_EMBEDDED_SERVER === undefined) delete process.env.SMITH_FEATURE_EMBEDDED_SERVER;
  else process.env.SMITH_FEATURE_EMBEDDED_SERVER = ORIGINAL_ENV.SMITH_FEATURE_EMBEDDED_SERVER;
});

describe('feature-flags runtime helpers', () => {
  it('isDevRuntime returns true for explicit dev NODE_ENV', () => {
    process.env.NODE_ENV = 'development';
    delete process.env.SMITH_DEBUG;

    expect(isDevRuntime()).toBe(true);
  });

  it('isDevRuntime returns true for SMITH_DEBUG override', () => {
    process.env.NODE_ENV = 'production';
    process.env.SMITH_DEBUG = '1';

    expect(isDevRuntime()).toBe(true);
  });

  it('isDeveloperFeedbackEnabled honors explicit override false', () => {
    process.env.NODE_ENV = 'development';
    process.env.SMITH_FEATURE_DEVELOPER_FEEDBACK = '0';

    expect(isDeveloperFeedbackEnabled()).toBe(false);
  });

  it('isDeveloperFeedbackEnabled honors explicit override true', () => {
    process.env.NODE_ENV = 'production';
    delete process.env.SMITH_DEBUG;
    process.env.SMITH_FEATURE_DEVELOPER_FEEDBACK = '1';

    expect(isDeveloperFeedbackEnabled()).toBe(true);
  });

  it('isDeveloperFeedbackEnabled falls back to dev runtime when no override', () => {
    process.env.NODE_ENV = 'production';
    process.env.SMITH_DEBUG = '1';
    delete process.env.SMITH_FEATURE_DEVELOPER_FEEDBACK;

    expect(isDeveloperFeedbackEnabled()).toBe(true);
  });

  it('isSmithCliEnabled defaults to false when no override is set', () => {
    delete process.env.SMITH_FEATURE_SMITH_CLI;

    expect(isSmithCliEnabled()).toBe(false);
  });

  it('isSmithCliEnabled honors explicit override true', () => {
    process.env.SMITH_FEATURE_SMITH_CLI = '1';

    expect(isSmithCliEnabled()).toBe(true);
  });

  it('isSmithCliEnabled honors explicit override false', () => {
    process.env.SMITH_FEATURE_SMITH_CLI = '0';

    expect(isSmithCliEnabled()).toBe(false);
  });

  it('isEmbeddedServerEnabled defaults to false when no override is set', () => {
    delete process.env.SMITH_FEATURE_EMBEDDED_SERVER;

    expect(isEmbeddedServerEnabled()).toBe(false);
  });

  it('isEmbeddedServerEnabled honors explicit override true', () => {
    process.env.SMITH_FEATURE_EMBEDDED_SERVER = '1';

    expect(isEmbeddedServerEnabled()).toBe(true);
  });

  it('isEmbeddedServerEnabled honors explicit override false', () => {
    process.env.SMITH_FEATURE_EMBEDDED_SERVER = '0';

    expect(isEmbeddedServerEnabled()).toBe(false);
  });
});
