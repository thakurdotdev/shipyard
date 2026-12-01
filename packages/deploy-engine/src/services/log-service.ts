import { LogStreamer, type LogLevel } from './build/log-streamer';
export type { LogLevel } from './build/log-streamer';

/**
 * Deployment messages for a build's log. They go through the same queue as build output
 * (ids, retries, ordering), and each call waits until its line is delivered, so lines
 * the Control API writes between engine calls keep their place.
 */
export const LogService = {
  async stream(buildId: string, message: string, level: LogLevel = 'deploy') {
    console.log(`[Deploy:${buildId}] ${message.trimEnd()}`);
    LogStreamer.stream(buildId, '', message, level);
    await LogStreamer.flush(buildId);
  },

  /** A step of the deployment. */
  async step(buildId: string, step: string) {
    await this.stream(buildId, `📦 ${step}\n`, 'deploy');
  },

  /** A detail under the current step. */
  async detail(buildId: string, detail: string) {
    await this.stream(buildId, `   → ${detail}\n`, 'info');
  },

  async progress(buildId: string, message: string) {
    await this.stream(buildId, `⏳ ${message}\n`, 'info');
  },

  async success(buildId: string, message: string) {
    await this.stream(buildId, `✅ ${message}\n`, 'success');
  },

  async warning(buildId: string, message: string) {
    await this.stream(buildId, `⚠️ ${message}\n`, 'warning');
  },

  async error(buildId: string, message: string) {
    await this.stream(buildId, `❌ ${message}\n`, 'error');
  },
};
