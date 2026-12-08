import { realClock, type Clock } from '@/game/clock';
import type { PotatoController } from '@/game/potato/controller/PotatoController';
import type { SkinAssignment } from '@/skins/assignSkins';
import { createLogger } from '@/lib/log';
import type { GameAction, GameSnapshot } from '@/multiplayer/protocol';

import { skinIdsOf, type SkinIds } from './gameSkins';
import { buildSnapshot, type DeckInfo } from './snapshot';

const log = createLogger('multiplayer-host');

export type RejectReason = 'not-a-player' | 'not-holder' | 'not-chooser';

/**
 * Gra po stronie hosta: sterownik z botami i lektorem, a obok sprawdzanie akcji gości.
 * Sterownik pilnuje zasad, więc tu sprawdzamy tylko, czy nadawca może to zrobić teraz (czyja tura, kto wybiera).
 * Każda zmiana stanu leci do wszystkich jako migawka.
 */
export class HostGame {
  readonly skins: SkinAssignment;
  private readonly skinIds: SkinIds;
  private readonly unsubscribe: () => void;

  constructor(
    readonly controller: PotatoController,
    skins: SkinAssignment,
    private readonly send: (snapshot: GameSnapshot) => void,
    private readonly clock: Clock = realClock,
    /** Kolejność talii w zestawie, żeby następny prowadzący odtworzył pytania. */
    private readonly deck: DeckInfo = { order: [], questionCount: 0 },
  ) {
    this.skins = skins;
    this.skinIds = skinIdsOf(skins);
    this.unsubscribe = controller.subscribe(() => this.publish());
  }

  /** Wysyła aktualny widok do wszystkich. Wołane przy każdej zmianie sterownika. */
  publish() {
    this.send(buildSnapshot(this.controller.getView(), this.skinIds, this.clock.now(), this.deck));
  }

  /** Akcja gracza `from` (serwer dopisał nadawcę). Zwraca `true`, gdy poszła do sterownika. */
  handleAction(from: string, action: GameAction): boolean {
    const view = this.controller.getView();
    const { game, awaitingPick } = view;
    const reject = (reason: RejectReason) => {
      log.warn('Odrzucona akcja gracza', { from, kind: action.kind, reason });
      return false;
    };
    if (!game.players.some((p) => p.id === from && p.isHuman)) return reject('not-a-player');

    switch (action.kind) {
      case 'answer':
        if (game.holderId !== from) return reject('not-holder');
        this.controller.submitAnswer(action.text);
        return true;
      case 'blindPass':
        if (game.holderId !== from) return reject('not-holder');
        this.controller.blindPass(action.targetId);
        return true;
      case 'pick':
        if (awaitingPick?.chooserId !== from) return reject('not-chooser');
        this.controller.pick(action.targetId);
        return true;
      case 'accept':
        // Planszę rundy może zamknąć każdy człowiek przy stole, nie tylko trzymający ziemniaka.
        this.controller.acceptRound();
        return true;
      case 'sync':
        // Gość wrócił po zerwaniu: wysyłamy aktualną migawkę do wszystkich, bez zmiany stanu gry.
        this.publish();
        return true;
    }
  }

  dispose() {
    this.unsubscribe();
    this.controller.stop();
  }
}
