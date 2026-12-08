# Multiplayer: koniec gry i powrót do poczekalni

Problem: po końcu gry goście nie wiedzieli, co dalej, a prowadzący musiał zaczynać od zera (kategoria i poziom znikały).

Rozwiązanie: po końcu gry goście widzą wynik i tekst „Czekamy, aż prowadzący zagra ponownie albo wróci do poczekalni”. Prowadzący ma „Zagraj ponownie” (wraca do poczekalni z tą samą kategorią i poziomem). Gość, który wyszedł przed końcem, nie wpływa na grę.

## Ryzyka

### 1. Kategoria i poziom znikają po końcu gry
**Ryzyko:** po „Zagraj ponownie” pokój jest pusty w ustawieniach.
**Zabezpieczenie:** serwer `end` zmienia tylko `started`; kategoria i poziom zostają.
**Test:** `server/src/__tests__/game-rooms.test.ts › ustawienia pokoju: poziom i koniec gry › kategoria i poziom przetrwają koniec gry`.

### 2. Gość zostaje na planszy po końcu
**Ryzyko:** gość nie wraca do poczekalni i nie widzi wyniku.
**Zabezpieczenie:** Plansza z wynikiem zostaje, aż prowadzący zagra ponownie albo wyjdzie (wtedy `room` z `started: false` ją odmontowuje).
**Test:** `server/src/__tests__/game-app.test.ts › koniec gry przez hosta: pokój w poczekalni i game-ended u gościa` (istniejący).

### 3. Gość myśli, że może zagrać ponownie
**Ryzyko:** gość widzi przycisk, który nic nie robi.
**Zabezpieczenie:** przycisk „Zagraj ponownie” jest tylko u hosta (`onPlayAgain`); gość dostaje tekst (`waitingNote` w `Scoreboard`).
**Test:** przegląd kodu (`PotatoBoard.tsx`, `Scoreboard.tsx`).

### 4. Komunikat o końcu zostaje na zawsze
**Ryzyko:** `endedBy` wisi w poczekalni po kolejnej grze.
**Zabezpieczenie:** nowy stan pokoju kasuje `endedBy`.
**Test:** `multiplayer/__tests__/RoomClient-game-test.ts › game-ended ustawia endedBy, a następny stan pokoju go kasuje` (istniejący).

### 5. Logi
**Ryzyko:** logi zdradzą wynik albo nicki.
**Zabezpieczenie:** serwer loguje kod pokoju; wynik idzie tylko do lokalnych statystyk.
**Test:** przegląd kodu.
