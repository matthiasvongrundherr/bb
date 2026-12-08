import { z } from "zod";

export const accessCredentialKindValues = [
  "browser",
  "device",
  "local-browser",
  "device-browser",
] as const;
export const accessCredentialKindSchema = z.enum(accessCredentialKindValues);
export type AccessCredentialKind = z.infer<typeof accessCredentialKindSchema>;

export const inputAuthenticationSchema = z.union([
  z
    .object({
      kind: z.literal("credential"),
      credentialId: z.string().min(1),
      credentialKind: accessCredentialKindSchema,
    })
    .strict(),
  z
    .object({
      kind: z.enum([
        "local",
        "connect-session",
        "plugin",
        "machine",
        "oauth",
        "open",
        "in-process",
        "anonymous",
      ]),
    })
    .strict(),
]);
export type InputAuthentication = z.infer<typeof inputAuthenticationSchema>;

export const inputSubmissionSchema = z
  .object({
    id: z.uuid(),
    receivedAt: z.number().int().nonnegative(),
    submittedInputSha256: z.string().regex(/^[0-9a-f]{64}$/),
    authentication: inputAuthenticationSchema,
  })
  .strict();
export type InputSubmission = z.infer<typeof inputSubmissionSchema>;

export const messageInputSourceSchema = z
  .object({
    queuedMessageId: z.string().min(1).nullable(),
    inputSha256: z.string().regex(/^[0-9a-f]{64}$/),
    submission: inputSubmissionSchema.nullable(),
  })
  .strict();
export type MessageInputSource = z.infer<typeof messageInputSourceSchema>;
