# Multiplayer: poziom z pokoju i kategoria na planszy

Problem: poziom był stały („normalny”) i goście nie wiedzieli, w jakiej kategorii gra prowadzący.

Rozwiązanie: prowadzący wybiera poziom w poczekalni (przycisk „Poziom: …”, cykl Łatwy → Normalny → Ekspert). Serwer trzyma go w pokoju (`RoomView.difficulty`). Gra hosta i widok gościa biorą poziom z pokoju, więc format odpowiedzi (wybór ABCD albo wpisywanie) jest taki sam u wszystkich. Nad planszą, w pasku, widać kategorię i poziom.

## Ryzyka

### 1. Gość ma inny poziom niż host
**Ryzyko:** gość zobaczy ABCD, a host wpisywanie (albo odwrotnie).
**Zabezpieczenie:** poziom idzie z pokoju, nie z ustawień telefonu; host tworzy grę z `room.difficulty`.
**Test:** `server/src/__tests__/game-rooms.test.ts › ustawienia pokoju: poziom i koniec gry › poziom w pokoju: tylko host, tylko w poczekalni`; `game-app.test.ts › poziom w pokoju › set-difficulty od gościa: not-host; od hosta trafia do wszystkich`.

### 2. Zmiana poziomu w trakcie gry
**Ryzyko:** prowadzący zmieni poziom w połowie partii.
**Zabezpieczenie:** serwer odrzuca zmianę, gdy gra trwa (`already-started`); przycisk jest tylko w poczekalni.
**Test:** `game-rooms.test.ts › poziom w pokoju: tylko host, tylko w poczekalni` (sprawdza `already-started`).

### 3. Nieznany poziom od klienta
**Ryzyko:** klient wyśle poziom spoza listy.
**Zabezpieczenie:** `parseClientMessage` przyjmuje tylko `easy`, `normal`, `expert`; inne daje `missing-field`.
**Test:** `game-app.test.ts › poziom w pokoju › set-difficulty z nieznaną wartością: missing-field`.

### 4. Stary serwer bez pola poziomu
**Ryzyko:** pokój bez `difficulty` psuje poczekalnię.
**Zabezpieczenie:** brak pola to `normal` (`difficultyOf`).
**Test:** `components/multiplayer/__tests__/categoryChoice-test.ts › poziom w pokoju › brak albo nieznany poziom (starszy serwer) to „normalny”`.

### 5. Nazwa kategorii na planszy jest za długa albo pusta
**Ryzyko:** pasek się rozjedzie albo pokaże pustą nazwę.
**Zabezpieczenie:** `PotatoBoard` łączy kategorię i poziom przez `filter(Boolean)`, więc brak kategorii nie zostawia kropki; etykieta jest jedną linią tekstu (jak poprzedni poziom).
**Test:** przegląd kodu (`PotatoBoard.tsx`, pasek `styles.meta`).

### 6. Logi
**Ryzyko:** logi zdradzą nazwę kategorii.
**Zabezpieczenie:** serwer loguje kod pokoju i poziom; aplikacja loguje poziom i liczbę pytań.
**Test:** przegląd kodu.
