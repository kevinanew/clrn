/** Temporary historical Linux diagnostic. Only numeric phase observations may leave the runner unmasked. */
import type { Page, TestInfo } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';

type Viewport = { width: number; height: number };
type Observation = { elapsedMs: number; offsets: number[]; poll: number };
type Recording = {
  directory: string; project: string; repeat: number; videoStart: number;
  waitStart: number; waitEnd: number; poll: number; observations: Observation[];
  last: Observation | null; outcome: 'pending' | 'passed' | 'failed';
};
const recordings = new WeakMap<Page, Recording>();

/** Resolve a diagnostic-only directory, isolated by project and repeat.
 * @param info - Current Playwright test.
 */
function recordingDirectory(info: TestInfo): string {
  return path.join(process.env.RUNNER_TEMP ?? '', 'seat-guide-private', `${info.project.name}-${info.repeatEachIndex}`);
}

/** Configure video on the manually created context only for this diagnostic workflow.
 * @param info - Current Playwright test.
 * @param viewport - Whole browser viewport.
 */
export function seatGuideVideoOptions(info: TestInfo, viewport: Viewport) {
  if (process.env.CLRN_SEAT_GUIDE_DIAGNOSTIC !== 'true') return {};
  if (info.project.name !== 'mobile') return {};
  return { recordVideo: { dir: recordingDirectory(info), size: viewport } };
}

/** Register host timestamps and numeric diagnostics for each real table session.
 * @param page - Actual test page.
 * @param info - Current Playwright test.
 */
export function startSeatGuideDiagnostic(page: Page, info: TestInfo): void {
  if (process.env.CLRN_SEAT_GUIDE_DIAGNOSTIC !== 'true') return;
  const directory = recordingDirectory(info);
  mkdirSync(directory, { recursive: true });
  recordings.set(page, { directory, project: info.project.name, repeat: info.repeatEachIndex,
    videoStart: Date.now(), waitStart: 0, waitEnd: 0, poll: 0, observations: [], last: null, outcome: 'pending' });
}

/** Mark when the original assertion starts without advancing the page clock.
 * @param page - Actual test page.
 */
export function beginSeatGuideWait(page: Page): void {
  const recording = recordings.get(page);
  if (recording) recording.waitStart = Date.now();
}

/** Keep only actual numeric offsets, sampling every hundred original polls.
 * @param page - Actual test page.
 * @param offsets - Actual offsets read by the original assertion.
 */
export function observeSeatGuideOffsets(page: Page, offsets: number[]): void {
  const recording = recordings.get(page);
  if (!recording) return;
  const observation = { elapsedMs: Date.now() - recording.waitStart, offsets, poll: ++recording.poll };
  recording.last = observation;
  if (observation.poll % 100 === 1) recording.observations.push(observation);
}

/** Store the original assertion result and safe observations for explicit collection.
 * @param page - Actual test page.
 * @param outcome - Actual assertion result.
 */
export function finishSeatGuideWait(page: Page, outcome: 'passed' | 'failed'): void {
  const recording = recordings.get(page);
  if (!recording) return;
  recording.waitEnd = Date.now();
  recording.outcome = outcome;
  try { writeFileSync(path.join(recording.directory, 'seat-guide.json'), JSON.stringify(recording)); }
  catch { console.log('Seat-guide diagnostic file unavailable.'); }
}
