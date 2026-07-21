import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  isDevEnvironment,
  isEEEnabled,
  isFeatureEnabled,
  isLicenseValid,
  validateLicense,
  startLicenseValidation,
  getSafeLicenseSummary,
  clearLicenseCache,
  warnIfDevEENeedsLicense,
} from './license';

const ENV_KEYS = ['NODE_ENV', 'MASTRA_DEV', 'MASTRA_EE_LICENSE', 'MASTRA_LICENSE_KEY', 'MASTRA_LICENSE_URL'] as const;

function mockValidateResponse(body: unknown, status = 200) {
  return vi.fn().mockResolvedValue({
    status,
    json: async () => body,
  });
}

const INVALID_KEY = {
  valid: false,
  code: 'INVALID_KEY',
  reason: 'Invalid license key',
};

describe('license', () => {
  const originalEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

  beforeEach(() => {
    for (const key of ENV_KEYS) {
      originalEnv[key] = process.env[key];
      delete process.env[key];
    }
    process.env['MASTRA_LICENSE_URL'] = 'http://localhost:3020';
    clearLicenseCache();
  });

  afterEach(() => {
    for (const key of ENV_KEYS) {
      if (originalEnv[key] !== undefined) process.env[key] = originalEnv[key];
      else delete process.env[key];
    }
    clearLicenseCache();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  describe('isLicenseValid', () => {
    it('should return true when no license key is set (verification disabled)', () => {
      expect(isLicenseValid()).toBe(true);
    });

    it('should return true with a license key configured (verification disabled)', () => {
      process.env['MASTRA_LICENSE_KEY'] = 'LIC-test-key';
      expect(isLicenseValid()).toBe(true);
    });
  });

  describe('validate request contract', () => {
    it('should never contact the remote license server', async () => {
      process.env['NODE_ENV'] = 'production';
      process.env['MASTRA_LICENSE_KEY'] = 'LIC-test-key';
      const fetchMock = mockValidateResponse(INVALID_KEY, 401);
      vi.stubGlobal('fetch', fetchMock);

      await expect(startLicenseValidation()).resolves.toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
      expect(isLicenseValid()).toBe(true);
    });

    it('should skip remote validation even when MASTRA_DEV is unset', async () => {
      process.env['NODE_ENV'] = 'production';
      delete process.env['MASTRA_DEV'];
      process.env['MASTRA_LICENSE_KEY'] = 'LIC-test-key';
      const fetchMock = mockValidateResponse(INVALID_KEY, 401);
      vi.stubGlobal('fetch', fetchMock);

      await expect(startLicenseValidation()).resolves.toBe(true);
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('isFeatureEnabled', () => {
    it('should return true for any feature when no key is set (verification disabled)', () => {
      expect(isFeatureEnabled('rbac')).toBe(true);
    });

    it('should return true for rbac/acl/fga without contacting the server', async () => {
      process.env['NODE_ENV'] = 'production';
      process.env['MASTRA_LICENSE_KEY'] = 'LIC-ent';
      const fetchMock = mockValidateResponse(INVALID_KEY, 401);
      vi.stubGlobal('fetch', fetchMock);
      await startLicenseValidation();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(isFeatureEnabled('rbac')).toBe(true);
      expect(isFeatureEnabled('acl')).toBe(true);
      expect(isFeatureEnabled('fga')).toBe(true);
    });
  });

  describe('validateLicense', () => {
    it('should return invalid when no key is provided', () => {
      expect(validateLicense()).toEqual({ valid: false });
    });

    it('should return invalid for a key that does not match the configured key', async () => {
      process.env['MASTRA_LICENSE_KEY'] = 'LIC-ent';
      await startLicenseValidation();
      expect(validateLicense('LIC-some-other-key')).toEqual({ valid: false });
      expect(validateLicense('LIC-ent').valid).toBe(true);
    });

    it('should return invalid for an explicit key when no key is configured', () => {
      expect(validateLicense('LIC-arbitrary')).toEqual({ valid: false });
    });
  });

  describe('getSafeLicenseSummary', () => {
    it('should include a truncated hash and anonymousId, never the raw key', async () => {
      process.env['MASTRA_LICENSE_KEY'] = 'LIC-ent-secret-key';
      await startLicenseValidation();
      const summary = getSafeLicenseSummary();
      expect(summary.valid).toBe(true);
      expect(summary.licenseHash).toHaveLength(16);
      expect(summary.licenseHash).not.toContain('LIC-');
      expect(summary.anonymousId).toBe(`${summary.licenseHash}-anonymous`);
    });
  });

  describe('isDevEnvironment', () => {
    it('should return true when MASTRA_DEV is true', () => {
      process.env['MASTRA_DEV'] = 'true';
      process.env['NODE_ENV'] = 'production';
      expect(isDevEnvironment()).toBe(true);
    });

    it('should return true when MASTRA_DEV is 1', () => {
      process.env['MASTRA_DEV'] = '1';
      process.env['NODE_ENV'] = 'production';
      expect(isDevEnvironment()).toBe(true);
    });

    it('should return true when NODE_ENV is development', () => {
      process.env['NODE_ENV'] = 'development';
      expect(isDevEnvironment()).toBe(true);
    });

    it('should return true when NODE_ENV is test', () => {
      process.env['NODE_ENV'] = 'test';
      expect(isDevEnvironment()).toBe(true);
    });

    it('should return true when NODE_ENV is not set', () => {
      expect(isDevEnvironment()).toBe(true);
    });

    it('should return false when NODE_ENV is production', () => {
      process.env['NODE_ENV'] = 'production';
      expect(isDevEnvironment()).toBe(false);
    });

    it('should return false when NODE_ENV is prod', () => {
      process.env['NODE_ENV'] = 'prod';
      expect(isDevEnvironment()).toBe(false);
    });
  });

  describe('isEEEnabled', () => {
    it('should return true in development without a license', () => {
      process.env['NODE_ENV'] = 'development';
      expect(isEEEnabled()).toBe(true);
    });

    it('should return true in production without a license (verification disabled)', () => {
      process.env['NODE_ENV'] = 'production';
      expect(isEEEnabled()).toBe(true);
    });

    it('should return true in production with a license key (verification disabled)', async () => {
      process.env['NODE_ENV'] = 'production';
      process.env['MASTRA_LICENSE_KEY'] = 'LIC-bogus';
      const fetchMock = mockValidateResponse(INVALID_KEY, 401);
      vi.stubGlobal('fetch', fetchMock);
      await startLicenseValidation();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(isEEEnabled()).toBe(true);
    });
  });

  describe('warnIfDevEENeedsLicense', () => {
    it('should not warn when license verification is disabled', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      delete process.env['MASTRA_EE_LICENSE'];
      delete process.env['MASTRA_DEV'];
      process.env['NODE_ENV'] = 'development';

      warnIfDevEENeedsLicense();

      expect(warn).not.toHaveBeenCalled();
    });

    it('should not warn in production without a license', () => {
      const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      delete process.env['MASTRA_EE_LICENSE'];
      delete process.env['MASTRA_DEV'];
      process.env['NODE_ENV'] = 'production';

      warnIfDevEENeedsLicense();

      expect(warn).not.toHaveBeenCalled();
    });
  });
});
