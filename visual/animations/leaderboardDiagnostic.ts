/** Historical desktop diagnostic; private video and approved numeric metadata stay isolated. */
import type { Page, TestInfo } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Viewport = { width: number; height: number };
type Click = { at: number; x: number; y: number };
type Recording = {
  directory: string; project: string; repeat: number; start: number; click: Click | null;
  waitStart: number; waitEnd: number; outcome: 'pending' | 'passed' | 'failed';
};
const recordings = new WeakMap<Page, Recording>();

/** Resolve the isolated recording directory for this test repeat.
 * @param info - Actual Playwright test.
 */
function directory(info: TestInfo): string {
  return path.join(process.env.RUNNER_TEMP ?? '', 'leaderboard-private', `${info.project.name}-${info.repeatEachIndex}`);
}

/** Record only the authorized historical desktop panels diagnostic.
 * @param info - Current Playwright test.
 * @param viewport - Actual browser viewport.
 */
export function leaderboardVideoOptions(info: TestInfo, viewport: Viewport) {
  if (process.env.CLRN_LEADERBOARD_DIAGNOSTIC !== 'true' || info.project.name !== 'desktop'
    || info.title !== 'texas panels animations') return {};
  return { recordVideo: { dir: directory(info), size: viewport } };
}

/** Keep real host clock offsets independently of the frozen browser clock.
 * @param page - Actual browser page.
 * @param info - Current test run.
 */
export function startLeaderboardDiagnostic(page: Page, info: TestInfo): void {
  if (process.env.CLRN_LEADERBOARD_DIAGNOSTIC !== 'true' || info.project.name !== 'desktop'
    || info.title !== 'texas panels animations') return;
  const output = directory(info);
  mkdirSync(output, { recursive: true });
  recordings.set(page, { directory: output, project: info.project.name, repeat: info.repeatEachIndex,
    start: Date.now(), click: null, waitStart: 0, waitEnd: 0, outcome: 'pending' });
}

/** Record the actual coordinates passed to the existing mouse click.
 * @param page - Actual browser page.
 * @param target - Existing test locator description.
 * @param point - Coordinates submitted to Playwright.
 */
export function recordLeaderboardClick(page: Page, target: string, point: { x: number; y: number }): void {
  const recording = recordings.get(page);
  if (recording && target.includes('texas-holdem-leaderboard-button') && !recording.click) {
    recording.click = { at: Date.now(), x: point.x, y: point.y };
  }
}

/** Preserve the original wait predicate and failure unchanged while recording its actual outcome.
 * @param page - Actual browser page.
 * @param wait - Original assertion.
 */
export async function observeLeaderboardWait(page: Page, wait: () => Promise<void>): Promise<void> {
  const recording = recordings.get(page);
  if (!recording) return wait();
  recording.waitStart = Date.now();
  try {
    await wait();
    recording.outcome = 'passed';
  } catch (error) {
    recording.outcome = 'failed';
    throw error;
  } finally {
    recording.waitEnd = Date.now();
    try { writeFileSync(path.join(recording.directory, 'leaderboard.json'), JSON.stringify(recording)); }
    catch { console.log('Leaderboard diagnostic metadata unavailable.'); }
  }
}
