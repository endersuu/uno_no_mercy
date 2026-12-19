import { COLORS, type Action, type Card, type View } from "../shared/types";
import { DECK_SIZE } from "../shared/deck";
import { cardMarkup } from "./cards";
import { t, colorName } from "./i18n";
import { getRules, getCardGuide } from "./rules";
import type { OrdinaryAction } from "./selectors";
import { esc, tx, playerName, occupiedPlayers, on } from "./ui";

interface DialogState {
  readonly view: View | null;
  readonly online: boolean;
  readonly busy: boolean;
  readonly presenting: boolean;
}

interface DialogIntents {
  action(a: OrdinaryAction): Promise<boolean>;
  render(): void;
  cancelPendingUno(): void;
  leave(room: string | null): Promise<boolean>;
  previewSound(): void;
}

const dialog = (id: string) =>
  document.querySelector<HTMLDialogElement>(`#${id}`)!;

export function createDialogs(read: () => DialogState, intents: DialogIntents) {
  const { action, render, cancelPendingUno } = intents;
  let pending: Card | null = null;
  let colorRevision: number | null = null;
  let targetChoice: {
    action: Extract<Action, { type: "play" | "catch" }>;
    revision: number;
    targets: number[];
  } | null = null;

  // Invalidate choices as soon as a state arrives, even during card motion.
  function observe(view: View) {
    if (
      (targetChoice && targetChoice.revision !== view.revision) ||
      (colorRevision !== null && colorRevision !== view.revision) ||
      view.phase !== "playing" ||
      view.pausedBy !== null ||
      view.disconnected
    )
      closeChoices();
  }

  function catchUno() {
    const { view: state } = read();
    if (!state || state.spectator) return;
    chooseTargets(
      { type: "catch" },
      state.catchTargets ?? (state.canCatch ? [1 - state.me] : []),
    );
  }
  async function playCard(cardId: string) {
    const { view: state } = read();
    if (!state || state.spectator) return;
    const c = state.hand.find((card) => card.id === cardId);
    if (!c) return;
    if (c.kind === "number" && c.value === 7 && state.hand.length > 1) {
      chooseTargets(
        { type: "play", cardId: c.id },
        occupiedPlayers(state)
          .filter((p) => p.seat !== state.me && !p.eliminated)
          .map((p) => p.seat),
      );
      return;
    }
    if (!c.color && c.kind !== "roulette") {
      chooseColor(c);
      return;
    }
    if (await action({ type: "play", cardId: c.id })) {
      render();
    }
  }
  async function openRules() {
    cancelPendingUno();
    const { view: state, online } = read();
    if (
      online &&
      state?.phase === "playing" &&
      !state.spectator &&
      !state.players[state.me]?.eliminated &&
      state.pausedBy === null
    ) {
      if (!(await action({ type: "pause" }))) return;
    }
    if (!dialog("rules").open) dialog("rules").showModal();
  }
  function chooseColor(c: Card | null) {
    const { view: state, busy, presenting } = read();
    if (
      !state ||
      state.spectator ||
      busy ||
      presenting ||
      state.players[state.me]?.eliminated
    )
      return;
    pending = c;
    colorRevision = state.revision;
    document.querySelector("#color-title")!.textContent = c
      ? t("ui.chooseColor")
      : t("ui.chooseRouletteColor");
    dialog("colors").showModal();
  }
  function closeChoices() {
    pending = null;
    colorRevision = null;
    targetChoice = null;
    dialog("colors").close();
    dialog("targets").close();
  }
  async function submitChosenAction(
    a: Extract<Action, { type: "play" | "catch" }>,
  ) {
    if (await action(a)) {
      render();
    }
  }
  function chooseTargets(
    a: Extract<Action, { type: "play" | "catch" }>,
    targets: number[],
  ) {
    const { view: state, busy, presenting } = read();
    if (
      !state ||
      busy ||
      presenting ||
      state.spectator ||
      state.players[state.me]?.eliminated ||
      !targets.length
    )
      return;
    if (targets.length === 1) {
      void submitChosenAction({ ...a, target: targets[0] });
      return;
    }
    targetChoice = { action: a, revision: state.revision, targets };
    renderTargetOptions();
    dialog("targets").showModal();
  }
  function renderTargetOptions() {
    const { view: state } = read();
    if (!targetChoice || !state) return;
    document.querySelector("#target-title")!.textContent = t(
      targetChoice.action.type === "play" ? "ui.chooseSwap" : "ui.chooseCatch",
    );
    document.querySelector("#target-options")!.innerHTML = targetChoice.targets
      .map((target) => {
        const player = state.players[target],
          name = playerName(player);
        return `<button class="target-option" data-target="${target}"><span class="avatar">${esc(name[0] ?? "?")}</span><span><b>${esc(name)}</b><small>${tx("ui.handCount", { count: player.count })}</small></span><span aria-hidden="true">→</span></button>`;
      })
      .join("");
  }
  on("target-options", "click", (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      "[data-target]",
    );
    if (!button) return;
    const { view: state } = read();
    const choice = targetChoice,
      target = Number(button.dataset.target);
    if (
      !choice ||
      !state ||
      choice.revision !== state.revision ||
      !choice.targets.includes(target)
    )
      return;
    closeChoices();
    void submitChosenAction({ ...choice.action, target });
  });
  async function leaveRoom() {
    cancelPendingUno();
    if (await intents.leave(read().view?.room ?? null)) dialog("leave").close();
  }

  const ruleTabs = ["cards", "match"] as const;
  let selectedRulesTab: (typeof ruleTabs)[number] = "cards";
  function selectRulesTab(selected: (typeof ruleTabs)[number], focus = false) {
    selectedRulesTab = selected;
    for (const name of ruleTabs) {
      const tab = document.getElementById(`${name}-tab`)!;
      tab.setAttribute("aria-selected", String(name === selected));
      tab.tabIndex = name === selected ? 0 : -1;
      document.getElementById(`${name}-panel`)!.hidden = name !== selected;
      if (name === selected && focus) tab.focus();
    }
  }
  function renderDialogs() {
    const focus = document.activeElement as HTMLElement | null;
    const focusedId = focus?.id,
      focusedTarget = focus?.dataset.target,
      focusedColor = focus?.dataset.color;
    const rulesScroll = dialog("rules").scrollTop;
    document
      .querySelectorAll<HTMLElement>("[data-i18n]")
      .forEach((el) => (el.textContent = t(el.dataset.i18n!)));
    document
      .querySelectorAll<HTMLElement>("[data-i18n-aria]")
      .forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nAria!)));
    document.querySelector("#rules-content")!.innerHTML = `
    <p class="deck-summary">${tx("ui.deckTotal", { total: DECK_SIZE })}</p>
    <div class="rules-tabs" role="tablist" aria-label="${tx("ui.rulesTabs")}">
      <button id="cards-tab" role="tab" aria-selected="true" aria-controls="cards-panel">${tx("ui.cardGuideTab")}</button>
      <button id="match-tab" role="tab" aria-selected="false" aria-controls="match-panel" tabindex="-1">${tx("ui.matchRulesTab")}</button>
    </div>
    <div id="cards-panel" role="tabpanel" aria-labelledby="cards-tab" tabindex="0">
      <p class="guide-intro">${tx("ui.cardGuideIntro")}</p>
      <div class="card-guide-list">${getCardGuide()
        .map(
          (entry) =>
            `<article class="card-guide-entry">${cardMarkup(entry.example)}<div><h3>${esc(entry.title)}</h3><div class="card-guide-quantity"><span class="card-count">${tx("ui.cardCount", { count: entry.count, total: DECK_SIZE })}</span>${entry.countDetail ? `<span class="card-count-detail">${esc(entry.countDetail)}</span>` : ""}</div><p>${esc(entry.effect)}</p><p class="card-guide-note">${esc(entry.note)}</p></div></article>`,
        )
        .join("")}</div>
      <aside class="guide-reminders"><h3>${tx("ui.remindersTitle")}</h3><p>${tx("ui.remindersPlay")}</p><p>${tx("ui.remindersChallenge")}</p></aside>
    </div><div id="match-panel" role="tabpanel" aria-labelledby="match-tab" tabindex="0" hidden>${getRules()
      .map(
        ([title, body]) =>
          `<section><h3>${esc(title)}</h3><p>${esc(body)}</p></section>`,
      )
      .join("")}</div>`;
    selectRulesTab(selectedRulesTab);
    for (const name of ruleTabs) {
      on(`${name}-tab`, "click", () => selectRulesTab(name));
      on(`${name}-tab`, "keydown", (event) => {
        const key = (event as KeyboardEvent).key;
        if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(key)) return;
        event.preventDefault();
        selectRulesTab(
          key === "Home"
            ? "cards"
            : key === "End"
              ? "match"
              : name === "cards"
                ? "match"
                : "cards",
          true,
        );
      });
    }
    document.querySelector("#color-title")!.textContent = t(
      pending ? "ui.chooseColor" : "ui.chooseRouletteColor",
    );
    document.querySelector("#color-options")!.innerHTML = COLORS.map(
      (color) =>
        `<button class="${color}" data-color="${color}">${esc(colorName(color))}</button>`,
    ).join("");
    renderTargetOptions();
    dialog("rules").scrollTop = rulesScroll;
    if (focusedId)
      document.getElementById(focusedId)?.focus({ preventScroll: true });
    else if (focusedTarget)
      document
        .querySelector<HTMLElement>(`#targets [data-target="${focusedTarget}"]`)
        ?.focus({ preventScroll: true });
    else if (focusedColor)
      document
        .querySelector<HTMLElement>(`#colors [data-color="${focusedColor}"]`)
        ?.focus({ preventScroll: true });
  }

  // These controls live outside #app and survive every board render.
  on("preview-sound", "click", intents.previewSound);
  on("close-rules", "click", () => dialog("rules").close());
  on("rules-done", "click", () => dialog("rules").close());
  on("cancel-color", "click", closeChoices);
  on("cancel-target", "click", closeChoices);
  on("colors", "cancel", closeChoices);
  on("targets", "cancel", closeChoices);
  on("stay", "click", () => dialog("leave").close());
  on("confirm-leave", "click", () => leaveRoom());
  on("color-options", "click", async (event) => {
    const button = (event.target as Element).closest<HTMLButtonElement>(
      "[data-color]",
    );
    const { view: state } = read();
    if (!button || !state || colorRevision !== state.revision) return;
    const color = button.dataset.color as (typeof COLORS)[number],
      chosenCard = pending;
    closeChoices();
    if (chosenCard) {
      if (await action({ type: "play", cardId: chosenCard.id, color })) {
        render();
      }
    } else await action({ type: "roulette", color });
  });

  return {
    playCard,
    catchUno,
    openRules,
    leaveRoom,
    confirmLeave: () => dialog("leave").showModal(),
    chooseRoulette: () => chooseColor(null),
    closeChoices,
    observe,
    render: renderDialogs,
  };
}
