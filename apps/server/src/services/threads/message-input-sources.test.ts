import { describe, expect, it } from "vitest";
import type { PromptInput } from "@bb/domain";
import { messageInputSources } from "./message-input-sources.js";
import {
  inputAuthentication,
  inputSubmission,
  type RequestAccess,
} from "../../request-access.js";

const input: PromptInput[] = [
  { type: "text", text: "review this change", mentions: [] },
];
const localSubmission = inputSubmission(
  {
    get: () => ({ kind: "owner", via: "local" }),
  },
  input,
);
const pluginSubmission = inputSubmission(
  {
    get: () => ({ kind: "owner", via: "plugin" }),
  },
  input,
);

describe("source of the delivered input", () => {
  it("preserves the writers of equal queued texts in either delivery order", () => {
    const local = {
      id: "q_local",
      content: JSON.stringify(input),
      inputSubmission: localSubmission,
    } as const;
    const plugin = {
      ...local,
      id: "q_plugin",
      inputSubmission: pluginSubmission,
    } as const;
    for (const group of [
      [local, plugin],
      [plugin, local],
    ]) {
      const sources = messageInputSources(input, null, group);
      expect(sources.map((source) => source.queuedMessageId)).toEqual(
        group.map((row) => row.id),
      );
      expect(sources.map((source) => source.submission)).toEqual(
        group.map((row) => row.inputSubmission),
      );
      expect(sources[0]!.inputSha256).toBe(sources[1]!.inputSha256);
    }
  });

  it("binds the complete structured content, including attachment and visibility metadata", () => {
    const first = messageInputSources(input, localSubmission, null);
    const changed = messageInputSources(
      [{ ...input[0]!, visibility: "agent-only" }],
      localSubmission,
      null,
    );
    expect(changed[0]!.inputSha256).not.toBe(first[0]!.inputSha256);
    expect(first[0]!.inputSha256).toBe(localSubmission.submittedInputSha256);
    expect(changed[0]!.inputSha256).not.toBe(
      changed[0]!.submission?.submittedInputSha256,
    );
    expect(
      messageInputSources(input, null, [
        {
          id: "historic",
          content: JSON.stringify(input),
          inputSubmission: null,
        },
      ])[0]!.submission,
    ).toBeNull();
  });

  it("records only information the access middleware verified", () => {
    for (const access of [
      { kind: "owner", via: "local" },
      { kind: "owner", via: "open" },
      { kind: "machine", via: "host-key", hostId: "host_test" },
      { kind: "owner", via: "plugin" },
      { kind: "owner", via: "connect" },
    ] satisfies RequestAccess[]) {
      const fact = inputAuthentication({ get: () => access });
      expect(fact.kind).toBe(
        access.kind === "machine"
          ? "machine"
          : access.via === "connect"
            ? "connect-session"
            : access.via,
      );
    }
  });
});
