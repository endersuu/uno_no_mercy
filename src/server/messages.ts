import type { LocalizedMessage, Reply } from "../shared/types.js";

/** A stable translation key travels with the legacy Chinese error text. */
export class GameError extends Error {
  readonly localizedMessage: LocalizedMessage;
  constructor(
    key: string,
    fallback: string,
    params?: LocalizedMessage["params"],
  ) {
    super(fallback);
    this.name = "GameError";
    this.localizedMessage = { key, ...(params ? { params } : {}) };
  }
}

export function failureReply(error: unknown): Extract<Reply, { ok: false }> {
  return error instanceof GameError
    ? { ok: false, error: error.message, message: error.localizedMessage }
    : {
        ok: false,
        error: "请求失败。",
        message: { key: "server.error.requestFailed" },
      };
}
