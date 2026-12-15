import { expect } from '@playwright/test';
import type { APIRequestContext } from '@playwright/test';

const MAILPIT_URL = process.env.E2E_MAILPIT_URL ?? 'http://localhost:8025';

export interface MailpitMessage {
  ID: string;
  Subject: string;
  Text: string;
  HTML: string;
}

async function find(request: APIRequestContext, query: string): Promise<{ ID: string }[]> {
  const response = await request.get(
    `${MAILPIT_URL}/api/v1/search?query=${encodeURIComponent(query)}`,
  );
  expect(response.status()).toBe(200);
  const { messages } = (await response.json()) as { messages: { ID: string }[] };
  return messages;
}

const search = (request: APIRequestContext, to: string) => find(request, `to:"${to}"`);

async function read(request: APIRequestContext, id: string): Promise<MailpitMessage> {
  const response = await request.get(`${MAILPIT_URL}/api/v1/message/${id}`);
  return (await response.json()) as MailpitMessage;
}

// MH-24: how many emails to an address have the text in their subject, right now.
export async function emailCountAbout(
  request: APIRequestContext,
  to: string,
  subject: string,
): Promise<number> {
  return (await find(request, `to:"${to}" subject:"${subject}"`)).length;
}

// MH-24: the staff get the alerts of every hike, so a test looks only at the emails whose subject
// has a text of its own (the name of its hiker). Waits until there are exactly `count` of them: an
// alert is emailed to each staff member in turn, so with many staff accounts this takes a while.
export async function waitForEmailsAbout(
  request: APIRequestContext,
  to: string,
  subject: string,
  count = 1,
): Promise<MailpitMessage[]> {
  let ids: string[] = [];
  await expect
    .poll(
      async () => {
        ids = (await find(request, `to:"${to}" subject:"${subject}"`)).map((m) => m.ID);
        return ids.length;
      },
      { timeout: 90_000 },
    )
    .toBe(count);
  return Promise.all(ids.map((id) => read(request, id)));
}

// How many emails Mailpit holds for an address right now.
export async function emailCount(request: APIRequestContext, to: string): Promise<number> {
  return (await search(request, to)).length;
}

// The API sends the email after answering, so it can arrive a moment later: waits until
// there are exactly `count` emails for the address, then returns them.
export async function waitForEmails(
  request: APIRequestContext,
  to: string,
  count: number,
): Promise<MailpitMessage[]> {
  let ids: string[] = [];
  await expect
    .poll(async () => {
      ids = (await search(request, to)).map((m) => m.ID);
      return ids.length;
    })
    .toBe(count);
  return Promise.all(ids.map((id) => read(request, id)));
}
