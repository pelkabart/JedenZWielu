# Multiplayer: powrót po zerwaniu połączenia w trakcie gry

Problem: telefon traci zasięg w trakcie gry i wypada z pokoju. Gracz traci miejsce i nie wraca do gry.

Rozwiązanie: serwer przy zerwaniu w grze zostawia miejsce na 30 s (`GRACE_MS`). Każdy gracz dostaje swój sekret (`token`) tylko we własnej wiadomości `room`. Klient wraca wiadomością `resume` z kodem i sekretem. Po powrocie prosi hosta o świeżą migawkę (`sync`). Poza grą zerwanie działa jak dotąd (miejsce znika od razu).

## Ryzyka

### 1. Ktoś cudzym sekretem wraca na miejsce innego gracza
**Ryzyko:** gracz podaje kod pokoju i zgaduje id, żeby przejąć czyjeś miejsce.
**Zabezpieczenie:** sekret ma 128 bitów (`randomBytes(16)`) i idzie tylko do właściciela; `resume` sprawdza token, a nie id.
**Test:** `server/src/__tests__/game-rooms.test.ts › zerwanie i powrót › powrót z cudzym albo złym tokenem: resume-failed`; `game-app.test.ts › zerwanie w trakcie gry i powrót › powrót z cudzym tokenem: resume-failed`.

### 2. Sekret w cudzej wiadomości
**Ryzyko:** serwer wyśle token do wszystkich w pokoju.
**Zabezpieczenie:** `broadcastRoom` dokleja `token` osobno do każdego gracza (`rooms.tokenOf`).
**Test:** `server/src/__tests__/game-app.test.ts › sekret do powrotu jest tylko u właściciela › każdy gracz dostaje w swojej wiadomości swój token, nie cudzy`.

### 3. Miejsce wisi w pokoju bez końca
**Ryzyko:** gracz, który nie wrócił, blokuje pokój.
**Zabezpieczenie:** po 30 s serwer zdejmuje gracza (`finalizeLeave`), a zegar jest anulowany przy powrocie i przy zamknięciu serwera.
**Test:** `game-app.test.ts › zerwanie w trakcie gry i powrót › w grze miejsce czeka i znika po upływie czasu`.

### 4. Zerwanie poza grą zostawia miejsce
**Ryzyko:** w poczekalni gracz wisi po zerwaniu.
**Zabezpieczenie:** `detach` działa tylko przy `started`.
**Test:** `game-rooms.test.ts › zerwanie i powrót › poza grą zerwanie nie zostawia miejsca`; `game-app.test.ts › … › poza grą rozłączony gracz znika z pokoju od razu`.

### 5. Host wraca po przejęciu prowadzenia
**Ryzyko:** dawny host wraca i ma prowadzenie obok nowego.
**Zabezpieczenie:** po wyjściu hosta prowadzenie przechodzi na następnego; powrót dawnego hosta daje mu już zwykłe miejsce.
**Test:** `game-rooms.test.ts › zerwanie i powrót › host wraca przed przejęciem: zostaje hostem` (przed przejęciem).

### 6. Gość po powrocie widzi starą planszę
**Ryzyko:** gość przegapił tury i widzi nieaktualny stół.
**Zabezpieczenie:** po powrocie klient wysyła `sync`, a host odpowiada świeżą migawką; gość zastępuje widok.
**Test:** `multiplayer/__tests__/RoomClient-resume-test.ts › zerwanie w trakcie gry › powrót przywraca stan w pokoju i prosi hosta o migawkę`; `multiplayer/game/__tests__/takeover-test.ts › sync i rozmiar migawki › sync od gracza: host rozsyła migawkę ponownie, bez zmiany stanu gry`.

### 7. Gra zrywa się przy próbach powrotu
**Ryzyko:** pierwsza nieudana próba kasuje partię na telefonie hosta albo gościa.
**Zabezpieczenie:** `MultiplayerGame` nie zwalnia gry w stanie `reconnecting`; plansza zostaje z komunikatem „Łączę ponownie…”. Po wyczerpaniu prób (`RESUME_ATTEMPTS` = 3) pokazuje się błąd.
**Test:** `multiplayer/__tests__/RoomClient-resume-test.ts › zerwanie w trakcie gry › po 3 nieudanych próbach pokazuje błąd`; przegląd kodu (`multiplayerGame.ts`, `onRoomChange`).

### 8. Stare gniazdo zamyka się po powrocie
**Ryzyko:** telefon wraca na nowe połączenie, a stare (jeszcze uznawane za żywe) zamyka się później. Jego zamknięcie odłączyłoby gracza, który już wrócił.
**Zabezpieczenie:** `resume` odpina stary socket od gracza, a zamknięcie zdejmuje miejsce tylko wtedy, gdy trzyma je to samo połączenie.
**Test:** `server/src/__tests__/game-app.test.ts › stare gniazdo po powrocie › zamknięcie starego gniazda po powrocie nie odłącza gracza, który już wrócił`.

### 9. Logi
**Ryzyko:** logi zdradzą token.
**Zabezpieczenie:** tokenu nigdzie nie logujemy; logi mają kod pokoju, numer próby i powód.
**Test:** przegląd kodu.
