# Multiplayer: wybrana postać gracza przy stole

Problem: w solo człowiek gra postacią wybraną na ekranie `/skins`. W multiplayer host przydzielał ludziom skórki po kolei z puli, więc wybór gracza był ignorowany.

Rozwiązanie: każdy klient wysyła swoją skórkę do serwera (`set-skin`), serwer trzyma ją przy graczu i pokazuje w liście pokoju (`PlayerView.skinId`). Host przy starcie gry bierze skórki z listy. Gdy dwie osoby wybiorą tę samą, druga dostaje następną wolną z puli. Brak wyboru = pula po kolei, jak dotąd.

## Ryzyka

### 1. Klient wysyła cudzą albo nieistniejącą skórkę
**Ryzyko:** ktoś wpisze id skórki, której nie ma w katalogu, albo długi tekst.
**Zabezpieczenie:** serwer przyjmuje tylko tekst do 64 znaków albo `null` (inaczej `missing-field`). Host sprawdza id w swoim katalogu; nieznane id jest ignorowane i gracz dostaje skórkę z puli.
**Test:** `server/src/__tests__/game-app.test.ts › set-skin z liczbą zamiast tekstu: missing-field`; `multiplayer/game/__tests__/gameSkins-test.ts › nieznane id skórki wraca do puli`.

### 2. Dwie osoby z tą samą skórką
**Ryzyko:** dwóch graczy przy stole z tą samą postacią, nie da się ich odróżnić.
**Zabezpieczenie:** `assignGameSkins` przydziela każdą skórkę z puli co najwyżej raz, dopóki pula ma wolne. Dopiero po wyczerpaniu puli wraca do kolejności.
**Test:** `multiplayer/game/__tests__/gameSkins-test.ts › dwóch graczy z tą samą skórką: pierwszy dostaje ją, drugi kolejną wolną`.

### 3. Zmiana skórki w trakcie gry zmienia stół
**Ryzyko:** gracz zmienia postać w trakcie gry, a u innych zmienia się mimika albo obrazek.
**Zabezpieczenie:** host przydziela skórki tylko przy starcie gry (`beginHost`). Drugie wywołanie zwraca tę samą grę, więc późniejsza zmiana wyboru w pokoju nie przestawia stołu. Zmiana zapisuje się w pokoju i działa dopiero od następnej gry.
**Test:** `multiplayer/game/__tests__/multiplayerGame-test.ts › drugi beginHost nie tworzy nowej gry, zwraca istniejącą`; `› beginHost przydziela gracza skórkę, którą wybrał w pokoju`.

### 4. Gracz bez wyboru
**Ryzyko:** gracz nie wybrał postaci (pierwsze uruchomienie), a stół ma pusty przydział.
**Zabezpieczenie:** `skinId` to `null`; wtedy gracz dostaje skórkę z puli tak jak dotąd.
**Test:** `multiplayer/game/__tests__/gameSkins-test.ts › gracz bez wybranej skórki dostaje wolną z puli`.

### 5. Lobby nie wysyła skórki po wejściu do pokoju
**Ryzyko:** gracz wszedł do pokoju, ale serwer nie zna jego skórki, więc host przydziela mu przypadkową.
**Zabezpieczenie:** ekran poczekalni wysyła `set-skin` zawsze, gdy stan zmienia się na „w pokoju” albo zmienia się wybrana skórka.
**Test:** `multiplayer/__tests__/RoomClient-game-test.ts › setSkin wysyła set-skin w pokoju, a poza pokojem nic nie wysyła`.

### 6. Logi zdradzają wybór gracza
**Ryzyko:** w logach trafiają nicki albo pełne listy skórek.
**Zabezpieczenie:** loguje się tylko `connectionId`, kod pokoju i sam fakt zmiany, bez id skórki. Po stronie hosta loguje się liczbę przydzielonych z wyboru.
**Test:** przegląd kodu (logi nie są sprawdzane automatycznie).
