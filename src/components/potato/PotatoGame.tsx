import { router } from 'expo-router';

import { PotatoBoard } from '@/components/potato/PotatoBoard';
import { HUMAN_ID } from '@/game/potato/solo';
import type { Difficulty, Question } from '@/game/types';
import { usePotatoController } from '@/hooks/usePotatoController';

type Props = {
  difficulty: Difficulty;
  /** Pytania wybranej kategorii. */
  questions: Question[];
  /** Nazwa wybranej kategorii (do pulpitu i statystyk). */
  categoryName?: string | null;
  onPlayAgain: () => void;
};

/** Gra solo: sterownik z botami na tym telefonie. Cała plansza jest w `PotatoBoard`. */
export function PotatoGame({ difficulty, questions, categoryName, onPlayAgain }: Props) {
  const { controller, view, skins, silenceHost, loading, onFrameLoad } = usePotatoController(difficulty, questions);

  /** Wyjście z gry: zatrzymuje zegary i wraca do menu. */
  const leave = () => {
    controller.stop();
    if (router.canDismiss()) router.dismissAll();
    else router.replace('/');
  };

  return (
    <PotatoBoard
      source={{ controls: controller, view, skins, meId: HUMAN_ID, isHost: true, silenceHost, loading, onFrameLoad }}
      difficulty={difficulty}
      categoryName={categoryName}
      multiplayer={false}
      onPlayAgain={onPlayAgain}
      onExit={leave}
    />
  );
}
