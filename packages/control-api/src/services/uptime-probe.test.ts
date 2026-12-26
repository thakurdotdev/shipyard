import { describe, expect, it, spyOn, mock } from 'bun:test';
import https from 'node:https';
import { validatePublicEndpoint, performCheck } from './uptime-probe';

describe('public uptime probes', () => {
  it('rejects private endpoints and mixed address sets', async () => {
    for (const input of [
      'http://127.0.0.1',
      'https://[::1]/',
      'https://[::ffff:127.0.0.1]/',
      'http://169.254.169.254',
      'https://service.internal',
      'https://user@example.com',
    ]) {
      await expect(validatePublicEndpoint(input)).rejects.toThrow();
    }
    const resolve = async () => [
      { address: '203.0.113.1', family: 4 },
      { address: '10.0.0.1', family: 4 },
    ];
    await expect(validatePublicEndpoint('https://example.com', resolve)).rejects.toThrow();
  });
  it('connects using the checked address with the original Host and TLS name', async () => {
    const request = spyOn(https, 'request').mockImplementation((() => {
      throw new Error('test transport');
    }) as typeof https.request);
    const resolve = mock(async () => [{ address: '203.0.113.1', family: 4 }]);
    try {
      const check = await performCheck('https://app.example.com:444/ready?app=1', 5, {}, resolve);
      expect(check.error).toBe('test transport');
      expect(request.mock.calls[0][0]).toMatchObject({
        hostname: '203.0.113.1',
        servername: 'app.example.com',
        headers: { Host: 'app.example.com:444' },
        path: '/ready?app=1',
      });
      expect(resolve).toHaveBeenCalledTimes(1);
    } finally {
      request.mockRestore();
    }
  });
});
