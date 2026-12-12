import { expect, type Page } from "@playwright/test";
import { build } from "esbuild";
import { readFile } from "node:fs/promises";
import type { Reply, RoomAction, View } from "../../src/shared/types";

export interface FixtureCommand {
  type: string;
  room?: string;
  roundId?: string;
  token?: string;
  revision: number;
  action?: RoomAction;
}

let bundle:
  Promise<{ script: string; style: string; html: string }> | undefined;
async function fixtureBundle() {
  bundle ??= (async () => {
    const result = await build({
      entryPoints: ["src/client/main.ts"],
      bundle: true,
      write: false,
      outfile: "viewport-fixture.js",
      format: "iife",
      platform: "browser",
      plugins: [
        {
          name: "deterministic-transport",
          setup(plugin) {
            plugin.onResolve({ filter: /^socket\.io-client$/ }, () => ({
              path: "socket",
              namespace: "viewport",
            }));
            plugin.onLoad({ filter: /.*/, namespace: "viewport" }, () => ({
              loader: "js",
              contents: `
            export function io() {
              const listeners = new Map();
              let view = structuredClone(window.__viewportFixture);
              let initial = true;
              window.__viewportCommands = [];
              window.__viewportRequests = [];
              window.__viewportEvents = [];
              const emit = (name, value) => {
                if (name !== 'state') window.__viewportEvents.push(name);
                const handlers = listeners.get(name) ?? [];
                for (const fn of handlers) fn(value);
                return handlers.length;
              };
              window.__setViewportState = (next) => { view = next; return emit('state', view); };
              const socket = {
                connected: false,
                on(name, fn) { const list = listeners.get(name) ?? []; list.push(fn); listeners.set(name, list); return socket; },
                connect() {
                  socket.connected = true;
                  queueMicrotask(() => {
                    emit('connect');
                    // On reconnect, only a successful seat join publishes state.
                    if (initial) emit('state', view);
                    initial = false;
                  });
                  return socket;
                },
                disconnect() { socket.connected = false; emit('disconnect'); return socket; },
                timeout(ms) {
                  return { emitWithAck: (name, command) => socket.emitWithAck(name, command, ms) };
                },
                async emitWithAck(name, command, timeoutMs) {
                  window.__viewportRequests.push({ name, kind: command.action?.type ?? command.type, timeoutMs });
                  window.__viewportCommands.push(structuredClone(command));
                  if (window.__viewportTransport) {
                    const reply = await window.__viewportTransport(name, command);
                    if (reply.ok) window.__viewportEvents.push('ack:' + command.type);
                    return reply;
                  }
                  const action = command.action;
                  if (action?.type === 'pause' || action?.type === 'resume') {
                    view = { ...view, revision: view.revision + 1, pausedBy: action.type === 'pause' ? 0 : null };
                    emit('state', view);
                  }
                  return { ok: true, room: view.room, token: 'fixture-token' };
                }
              };
              return socket;
            }
          `,
            }));
          },
        },
      ],
    });
    return {
      script: result.outputFiles.find((file) => file.path.endsWith(".js"))!
        .text,
      style: result.outputFiles.find((file) => file.path.endsWith(".css"))!
        .text,
      html: (await readFile("src/client/index.html", "utf8")).replace(
        /<script type="module" src="\/main.ts"><\/script>/,
        "",
      ),
    };
  })();
  return bundle;
}
/** Render the actual client against a deterministic, test-only public transport. */
export async function mountView(
  page: Page,
  view: View,
  safeArea?: { top: number; bottom: number },
  transport?: (name: string, command: FixtureCommand) => Promise<Reply>,
) {
  const { script, style, html } = await fixtureBundle();
  await page.route("**/viewport-harness", (route) =>
    route.fulfill({ contentType: "text/html", body: html }),
  );
  await page.goto("/viewport-harness");
  if (transport) await page.exposeFunction("__viewportTransport", transport);
  await page.addStyleTag({
    content: safeArea
      ? style.replace(
          /env\(safe-area-inset-(top|bottom),\s*0px\)/g,
          (_, edge: "top" | "bottom") => `${safeArea[edge]}px`,
        )
      : style,
  });
  await page.evaluate((view) => {
    (window as any).__viewportFixture = view;
  }, view);
  await page.addScriptTag({ content: script });
  await expect(page.locator(".game")).toBeVisible();
  await expect(page.locator("#app")).toHaveAttribute("data-animating", "false");
}
