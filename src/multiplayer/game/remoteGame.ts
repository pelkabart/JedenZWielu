import type { PotatoControls } from '@/components/potato/PotatoBoard';
import type { PotatoView } from '@/game/potato/controller/PotatoController';
import { createLogger } from '@/lib/log';
import type { GameAction } from '@/multiplayer/protocol';

import type { ReadSnapshot } from './snapshot';
import type { SkinIds } from './gameSkins';

const log = createLogger('multiplayer-gracz');

const shift = (time: number | null, offset: number) => (time === null ? null : time + offset);

/**
 * Stół widziany przez gracza, który nie prowadzi. Nic tu nie liczy: akcje wysyła do hosta,
 * a widok to ostatnia migawka od hosta. Stałe czasy (pasek, sprint) przelicza na swój zegar.
 * Pauzy nie ma: wstrzymanie gry byłoby wspólne, a klient nie ma nad nią władzy.
 */
export class RemoteGame implements PotatoControls {
  private view: PotatoView | null = null;
  private skinIds: SkinIds = {};
  private last: ReadSnapshot | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly send: (action: GameAction) => void) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** `null`, dopóki host nie wysłał pierwszej migawki. */
  getView = (): PotatoView | null => this.view;

  getSkinIds = (): SkinIds => this.skinIds;

  /** Ostatnia migawka (potrzebna, gdy ten telefon przejmie prowadzenie). */
  getSnapshot = (): ReadSnapshot | null => this.last;

  /**
   * Nowa migawka od hosta. Zegar hosta i telefonu mogą się różnić, więc czasy przesuwamy o różnicę
   * między odbiorem a chwilą wysłania (opóźnienie sieci wchodzi w błąd, ale to kilkaset milisekund).
   */
  applySnapshot(snapshot: ReadSnapshot, receivedAt: number) {
    const offset = receivedAt - snapshot.sentAt;
    const { view } = snapshot;
    this.view = {
      ...view,
      deadline: shift(view.deadline, offset),
      sprintEndsAt: shift(view.sprintEndsAt, offset),
    };
    this.skinIds = snapshot.skinIds;
    this.last = snapshot;
    log.debug('Migawka stołu', { phase: view.game.phase, offsetMs: Math.round(offset) });
    for (const listener of this.listeners) listener();
  }

  submitAnswer(text: string) {
    if (text.trim() === '') return;
    this.send({ kind: 'answer', text });
  }

  pick(targetId: string) {
    this.send({ kind: 'pick', targetId });
  }

  blindPass(targetId: string) {
    this.send({ kind: 'blindPass', targetId });
  }

  acceptRound() {
    this.send({ kind: 'accept' });
  }

  pause() {}

  unpause() {}
}
