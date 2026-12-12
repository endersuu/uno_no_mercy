import type { Page } from "@playwright/test";
import { Rooms } from "../../src/server/rooms";
import { failureReply } from "../../src/server/messages";
import type { Card, Reply, RoomAction } from "../../src/shared/types";
import { mountView, type FixtureCommand } from "./view-fixture";

export const card = (
  id: string,
  value = 3,
  color: Card["color"] = "red",
): Card => ({
  id,
  kind: "number",
  color,
  value,
});
export const deferred = () => {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => (resolve = done));
  return { promise, resolve };
};

/** Use the actual room/rules implementation behind the test-only transport.
 * Only the initial deal is fixed; all commands, revisions and public views
 * thereafter come from production Rooms, without a production fixture endpoint.
 */
export function match(playerCount = 2, ownCount = 2) {
  const rooms = new Rooms(() => {});
  const host = rooms.create("seat-0", "自己");
  for (let seat = 1; seat < playerCount; seat++)
    rooms.join(host.room, `seat-${seat}`, `对手${seat}的长昵称`);
  const room = rooms.rooms.get(host.room)!;
  for (let seat = 0; seat < playerCount; seat++)
    rooms.update(`seat-${seat}`, room.revision, { type: "ready", ready: true });
  rooms.update("seat-0", room.revision, { type: "start" });
  const game = room.game!;
  game.hands = Array.from({ length: playerCount }, (_, seat) =>
    Array.from({ length: seat === 0 ? ownCount : 3 }, (_, index) =>
      card(
        `seat-${seat}-card-${index}`,
        (index % 8) + 1,
        index ? "blue" : "red",
      ),
    ),
  );
  game.discard = [card("opening-card", 5)];
  game.color = "red";
  game.deck = Array.from({ length: 80 }, (_, index) =>
    card(`deck-${index}`, 8, "green"),
  );
  game.activity = [];
  const pages = new Map<number, Page>();
  const commands: { seat: number; command: FixtureCommand }[] = [];
  let before:
    ((seat: number, command: FixtureCommand) => Promise<void>) | undefined;
  let after:
    ((seat: number, command: FixtureCommand) => Promise<void>) | undefined;
  const view = (seat = 0) => structuredClone(rooms.view(room, seat));
  const publish = async () => {
    // Snapshot each public view before yielding: a concurrent UNO may advance
    // the room while a prior play's state is being delivered to another page.
    const deliveries = [...pages].map(([seat, page]) => ({
      page,
      state: view(seat),
    }));
    await Promise.all(
      deliveries.map(({ page, state }) =>
        page.evaluate(
          (state) => (window as any).__setViewportState(state),
          state,
        ),
      ),
    );
  };
  return {
    game,
    host,
    disconnect(seat: number) {
      rooms.disconnect(`seat-${seat}`);
    },
    commands,
    view,
    publish,
    beforeCommand(callback: typeof before) {
      before = callback;
    },
    afterCommand(callback: typeof after) {
      after = callback;
    },
    async mount(page: Page, seat = 0) {
      await mountView(page, view(seat), undefined, async (_event, command) => {
        commands.push({ seat, command });
        let reply: Reply = {
          ok: true,
          room: host.room,
          token: `fixture-${seat}`,
        };
        try {
          await before?.(seat, command);
          if (command.type === "action" && command.action) {
            rooms.update(`seat-${seat}`, command.revision, command.action);
            await publish();
          }
          if (command.type === "debug-export")
            reply = {
              ok: true,
              snapshot: rooms.debugSnapshot(`seat-${seat}`, command.roundId),
            };
          if (command.type === "leave") rooms.leave(`seat-${seat}`);
          if (command.type === "join" && command.room) {
            const restored = rooms.join(
              command.room,
              `seat-${seat}`,
              "",
              command.token,
            );
            await publish();
            return { ok: true, ...restored };
          }
        } catch (error) {
          return failureReply(error);
        }
        // Once published, a lost ACK is a transport failure, not a rejected move.
        await after?.(seat, command);
        return reply;
      });
      pages.set(seat, page);
    },
    actions(type: RoomAction["type"]) {
      return commands.filter(({ command }) => command.action?.type === type);
    },
  };
}
