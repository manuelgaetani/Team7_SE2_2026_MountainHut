import { randomInt } from 'node:crypto';
import type { Page } from '@playwright/test';

// The date of the availability page (MH-04) is a calendar that moves one month at a time, so its
// tests need a day a few dozen months ahead, not the far years of the other suites. 2028-2030 is
// used by no other suite (the seed stays around December 2026) and still gives 1096 days, so two
// parallel tests practically never draw the same one.
export function calendarDate(): string {
  const d = new Date(Date.UTC(2028, 0, 1) + randomInt(0, 1096) * 86_400_000);
  return d.toISOString().slice(0, 10);
}

// Fills the availability form of /availability and sends it. The party stepper starts at 2.
export async function checkAvailability(
  page: Page,
  { date, time, partySize }: { date: string; time: string; partySize: number },
): Promise<void> {
  await page.goto('/availability');
  const form = page.locator('.availability-form');

  await form.getByLabel('Date').click();
  const calendar = page.locator('.calendar');
  const day = calendar.locator(`[data-day="${date}"]`);
  for (let months = 0; (await day.count()) === 0 && months < 120; months += 1) {
    await calendar.getByRole('button', { name: 'Next month' }).click();
  }
  await day.click();

  await form.getByLabel('Time', { exact: true }).fill(time);
  const step = partySize > 2 ? 'More guests' : 'Fewer guests';
  for (let i = 0; i < Math.abs(partySize - 2); i += 1) {
    await form.getByRole('button', { name: step }).click();
  }
  await form.getByRole('button', { name: 'Check availability' }).click();
}
