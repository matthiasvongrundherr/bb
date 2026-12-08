import { createHash } from "node:crypto";
import {
  getLastStoredTurnRequestEvent,
  listQueuedThreadMessages,
} from "@bb/db";
import { parseStoredTurnRequestEvent } from "../../src/services/threads/thread-events.js";
import {
  IDEMPOTENCY_KEY_HEADER,
  sendMessageResponseSchema,
} from "@bb/server-contract";
import { describe, expect, it } from "vitest";
import { listQueuedThreadCommands } from "../helpers/commands.js";
import { readJson } from "../helpers/json.js";
import { textInput } from "../helpers/prompt-input.js";
import {
  seedEnvironment,
  seedHostSession,
  seedProjectWithSource,
  seedThread,
  seedThreadRuntimeState,
} from "../helpers/seed.js";
import { withTestHarness, type TestAppHarness } from "../helpers/test-app.js";

function seedIdleThread(harness: TestAppHarness, value: string) {
  const { host } = seedHostSession(harness.deps, {
    id: `host-send-idempotency-${value}`,
  });
  const { project } = seedProjectWithSource(harness.deps, {
    hostId: host.id,
    path: `/tmp/send-idempotency-${value}`,
  });
  const environment = seedEnvironment(harness.deps, {
    hostId: host.id,
    projectId: project.id,
    path: `/tmp/send-idempotency-${value}`,
    status: "ready",
  });
  const thread = seedThread(harness.deps, {
    projectId: project.id,
    environmentId: environment.id,
    status: "idle",
  });
  seedThreadRuntimeState(harness.deps, {
    environmentId: environment.id,
    providerThreadId: `provider-send-idempotency-${value}`,
    threadId: thread.id,
  });
  return thread;
}

async function sendFollowUp(
  harness: TestAppHarness,
  threadId: string,
  headers: Record<string, string>,
): Promise<Response> {
  return harness.app.request(`/api/v1/threads/${threadId}/send`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({
      input: textInput("Run the tests"),
      mode: "queue-if-active",
      model: "gpt-5",
      permissionMode: "full",
      reasoningLevel: "medium",
      serviceTier: "default",
    }),
  });
}

async function readSendResponse(response: Response) {
  expect(response.status).toBe(200);
  return sendMessageResponseSchema.parse(await readJson(response));
}

// #8730: the browser re-sent a Send whose response it lost. The thread was
// already running the first copy, so the re-send queued a second one that
// started another turn when the first finished.
describe("send idempotency", () => {
  it("answers a re-sent Send with the first response instead of queueing a copy", async () => {
    await withTestHarness(async (harness) => {
      const thread = seedIdleThread(harness, "sequential");
      const headers = { [IDEMPOTENCY_KEY_HEADER]: "tap-1" };

      const first = await readSendResponse(
        await sendFollowUp(harness, thread.id, headers),
      );
      const resent = await readSendResponse(
        await sendFollowUp(harness, thread.id, headers),
      );

      expect(first).toMatchObject({ delivery: "sent" });
      expect(resent).toEqual(first);
      const stored = getLastStoredTurnRequestEvent(harness.db, thread.id);
      if (!stored) throw new Error("Expected the dispatched request");
      const received = parseStoredTurnRequestEvent(stored);
      expect(received.inputSources).toEqual([
        {
          queuedMessageId: null,
          inputSha256: createHash("sha256")
            .update(JSON.stringify(received.input))
            .digest("hex"),
          submission: {
            id: expect.any(String),
            receivedAt: expect.any(Number),
            submittedInputSha256: createHash("sha256")
              .update(JSON.stringify(textInput("Run the tests")))
              .digest("hex"),
            authentication: { kind: "in-process" },
          },
        },
      ]);
      expect(
        listQueuedThreadCommands(harness, "turn.submit", thread.id),
      ).toHaveLength(1);
      expect(listQueuedThreadMessages(harness.db, thread.id)).toEqual([]);

      expect(
        parseStoredTurnRequestEvent(
          getLastStoredTurnRequestEvent(harness.db, thread.id)!,
        ).inputSources,
      ).toEqual(received.inputSources);

      // A new tap carries a new key and still queues behind the running turn.
      const nextTap = await readSendResponse(
        await sendFollowUp(harness, thread.id, {
          [IDEMPOTENCY_KEY_HEADER]: "tap-2",
        }),
      );
      expect(nextTap).toMatchObject({ delivery: "queued" });
      expect(listQueuedThreadMessages(harness.db, thread.id)).toMatchObject([
        { inputSubmission: { authentication: { kind: "in-process" } } },
      ]);
      expect(
        listQueuedThreadMessages(harness.db, thread.id)[0]?.inputSubmission?.id,
      ).not.toBe(received.inputSources?.[0]?.submission?.id);
    });
  });

  it("holds a re-send that arrives while the first attempt is still running", async () => {
    await withTestHarness(async (harness) => {
      const thread = seedIdleThread(harness, "concurrent");
      const headers = { [IDEMPOTENCY_KEY_HEADER]: "tap-1" };

      const [first, resent] = await Promise.all([
        sendFollowUp(harness, thread.id, headers).then(readSendResponse),
        sendFollowUp(harness, thread.id, headers).then(readSendResponse),
      ]);

      expect(first).toMatchObject({ delivery: "sent" });
      expect(resent).toEqual(first);
      expect(
        listQueuedThreadCommands(harness, "turn.submit", thread.id),
      ).toHaveLength(1);
      expect(listQueuedThreadMessages(harness.db, thread.id)).toEqual([]);
    });
  });
});
