import { createHash } from "node:crypto";
import type {
  InputSubmission,
  MessageInputSource,
  PromptInput,
} from "@bb/domain";
import type { QueuedThreadMessageRow } from "@bb/db";

type InputRow = Pick<
  QueuedThreadMessageRow,
  "id" | "content" | "inputSubmission"
>;

function digest(serializedInput: string): string {
  return createHash("sha256").update(serializedInput).digest("hex");
}

export function messageInputSources(
  input: PromptInput[],
  submission: InputSubmission | null,
  rows: readonly InputRow[] | null,
): MessageInputSource[] {
  if (rows !== null && rows.length > 0) {
    return rows.map((row) => ({
      queuedMessageId: row.id,
      inputSha256: digest(row.content),
      submission: row.inputSubmission,
    }));
  }
  return [
    {
      queuedMessageId: null,
      inputSha256: digest(JSON.stringify(input)),
      submission,
    },
  ];
}
