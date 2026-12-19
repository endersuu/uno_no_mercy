import type { Action, Reply } from "../shared/types";
import type { OrdinaryAction } from "./selectors";
import type { Command, Transport } from "./transport";
import { t } from "./i18n";

export type SessionCommand = Extract<
  Command,
  { type: "create" | "join" | "leave" }
>;
type OrdinaryCommand =
  SessionCommand | { type: "action"; revision: number; action: OrdinaryAction };

interface Callbacks {
  syncControls(): void;
  render(): void;
  toast(message: string): void;
  requestFailed(reply: Extract<Reply, { ok: false }>): void;
}

export function createCommands(transport: Transport, ui: Callbacks) {
  // Keep the request lock and its UI feedback tied to the same lifetime.
  let pending: OrdinaryCommand | null = null;

  async function send(
    data: OrdinaryCommand,
    recovering = false,
  ): Promise<Reply> {
    if (!transport.connected) {
      ui.toast(t("ui.networkOffline"));
      return { ok: false, error: "offline" };
    }
    pending = data;
    ui.syncControls();
    try {
      const reply = await transport.request(data, 6000);
      if (
        !reply.ok &&
        !(recovering && reply.message?.key === "server.error.seatInUse")
      )
        ui.requestFailed(reply);
      return reply;
    } catch {
      // An unconfirmed action may already have been applied. Never replay it.
      ui.toast(t("ui.requestUnconfirmed"));
      transport.disconnect();
      transport.connect();
      return { ok: false, error: "timeout" };
    } finally {
      pending = null;
      ui.render();
    }
  }

  return {
    send,
    get busy() {
      return pending !== null;
    },
    get pendingAction(): Action | null {
      if (pending?.type !== "action") return null;
      const action = pending.action;
      switch (action.type) {
        case "transferHost":
        case "seat":
        case "watch":
        case "ready":
        case "rematch":
        case "start":
        case "pause":
        case "resume":
          return null;
        default:
          return action;
      }
    },
  };
}
