# Multiplayer: przejęcie prowadzenia, gdy host wyjdzie

Problem: gdy prowadzący wychodził w trakcie gry, cała gra przepadała.

Rozwiązanie: serwer przekazuje prowadzenie najdłużej obecnemu (`hostChanged`), a gra trwa. Każda migawka hosta niesie kolejność talii jako numery pytań w zestawie (`deckOrder`) i liczbę pytań (`questionCount`). Nowy host bierze ostatnią migawkę, odtwarza talię z lokalnego zestawu o nazwie z pokoju i wznawia grę od bieżącej fazy. Bieżące pytanie zaczyna się od nowa, odpowiedź z tej tury przepada.

Numery zamiast id: id pytań z własnych zestawów są różne na każdym telefonie.

## Ryzyka

### 1. Inne pytania u nowego hosta
**Ryzyko:** nowy host ma inny zestaw o tej samej nazwie albo zmieniony.
**Zabezpieczenie:** przejęcie sprawdza liczbę pytań z migawki; przy niezgodności nie wznawia i kończy grę (`CannotResume`, `end`).
**Test:** `multiplayer/game/__tests__/takeover-test.ts › przejęcie prowadzenia › pytania o innej liczbie niż w migawce: przejęcia nie ma`.

### 2. Brak migawki u nowego hosta
**Ryzyko:** nowy host nigdy nie dostał migawki i nie ma talii.
**Zabezpieczenie:** bez migawki `canResume()` jest fałszem i host zaczyna zwykłą grę przez `beginHost`; przejęcia wtedy nie ma (nie ma czego wznawiać).
**Test:** `multiplayer/game/__tests__/takeover-test.ts › przejęcie prowadzenia › bez migawki nie ma czego wznawiać`.

### 3. Numer pytania spoza zestawu
**Ryzyko:** złośliwa albo zepsuta migawka wskaże nieistniejące pytanie.
**Zabezpieczenie:** `readSnapshot` odrzuca numery ujemne, niecałkowite i większe niż `questionCount`; talia nieczytelna daje `null` (bez przejęcia).
**Test:** `multiplayer/game/__tests__/takeover-test.ts › kolejność talii w migawce › numer spoza zestawu: talia nieznana (bez przejęcia)`.

### 4. Migawka za duża dla serwera
**Ryzyko:** talia z tysiącami numerów przekroczy 16 KiB, a serwer zamknie połączenie hosta.
**Zabezpieczenie:** limit `MAX_DECK_LENGTH` (5000) i test: 2000 numerów mieści się w 16 KiB.
**Test:** `multiplayer/game/__tests__/takeover-test.ts › sync i rozmiar migawki › migawka z 2000 numerami mieści się w limicie wiadomości serwera (16 KiB)`; `… › za długa talia jest odrzucana`.

### 5. Gość nie widzi nowego prowadzącego
**Ryzyko:** po przejęciu gość nadal wysyła akcje do starego hosta.
**Zabezpieczenie:** serwer kieruje akcje do aktualnego hosta (`hostOf`); nowy host od razu rozsyła migawkę (`publish`).
**Test:** `multiplayer/game/__tests__/takeover-test.ts › przejęcie prowadzenia › nowy host od razu rozsyła migawkę z talią`; `server/src/__tests__/game-rooms.test.ts › wyjście w trakcie gry › host wychodzi w grze: gra trwa, a prowadzenie przechodzi na następnego`.

### 6. Stary host wraca i gra się dubluje
**Ryzyko:** dawny host wraca i ma drugą grę.
**Zabezpieczenie:** wyjście hosta zwalnia jego miejsce; powrót po wyjściu nie przywraca prowadzenia.
**Test:** przegląd kodu (serwer: `leave` zdejmuje gracza).

### 7. Logi
**Ryzyko:** logi zdradzą treść pytań.
**Zabezpieczenie:** loguje się liczbę pytań i fazę, nie treść.
**Test:** przegląd kodu.
