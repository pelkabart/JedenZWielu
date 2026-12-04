# Multiplayer: rozgrywka „Gorący Ziemniak” w pokoju

## Decyzja architektoniczna
**Host autorytatywny.** Telefon prowadzącego (pierwszy gracz w pokoju) uruchamia tę samą grę co w solo: `PotatoController`, boty, lektora i losowanie. Pozostali gracze wysyłają akcje (odpowiedź, wskazanie, odbicie, „Gramy!”) przez serwer do hosta, a host rozsyła do wszystkich migawkę widoku (`game-state`). Serwer nie liczy gry: sprawdza nadawcę (członek pokoju, rola hosta, czy gra trwa) i przekazuje wiadomości.

Dlaczego tak: silnik i sterownik już istnieją i są przetestowane, a serwer w pamięci (`max-replicas 1`) zostaje prosty. Koszt: gra umiera, gdy host wyjdzie albo straci połączenie (ryzyko 6).

Moduły: `src/game/potato/multiplayer.ts` (stół), `src/multiplayer/game/` (`hostGame.ts`, `remoteGame.ts`, `snapshot.ts`, `gameSkins.ts`, `multiplayerGame.ts`), `src/components/multiplayer/MultiplayerBoard.tsx`, `src/components/potato/PotatoBoard.tsx`. Serwer: `server/src/rooms.ts`, `server/src/app.ts`, `server/src/protocol.ts`.

## Ustalenia zasad (wersja pierwsza)
- Stół ma zawsze 5 miejsc: ludzie z pokoju, reszta to boty (tak jak solo).
- Start: host, minimum 2 osoby w pokoju. Po starcie pokój jest zamknięty dla nowych graczy.
- Koniec gry (MP): gdy odpadną wszyscy ludzie (w solo: gdy odpadnie człowiek, bez zmian). Opcja `humanEnd: 'all'` w sterowniku.
- Pauza nie jest wspólna. Gość nie zatrzymuje gry innym; „opuścić grę?” kończy tylko jego udział. Host, który schowa aplikację, pauzuje grę dla wszystkich (świadomie).
- Lektor (głos) działa tylko na telefonie hosta.
- Skórki: boty mają skórki z profilu; ludzie dostają postać, którą wybrali (`multiplayer-postac.md`), a resztę po kolei z puli. Host rozsyła identyfikatory.
- Poziom stały: „normalny”. Pytania: kategoria wybrana przez prowadzącego w poczekalni (`multiplayer-kategoria-hosta.md`).

## Co może pójść nie tak i jak to zabezpieczamy

### 1. Gracz podszywa się pod innego (wysyła akcję w cudzej turze)
**Ryzyko:** klient wysyła odpowiedź albo wskazanie nie będąc w turze, np. przekazuje ziemniaka za kogoś innego.
**Zabezpieczenie:** serwer sam dopisuje `from` (id z połączenia, nie z treści wiadomości). Host sprawdza, czy `from` to aktualny `holderId` (odpowiedź, odbicie) albo `awaitingPick.chooserId` (wskazanie), a nadawca jest człowiekiem przy stole. Inaczej akcja jest odrzucona i logowana jako `warn`.
**Test:** `hostGame-test.ts › gość spoza stołu (np. bot) nie wykonuje żadnej akcji`, `› odpowiedź od gracza, który nie trzyma ziemniaka: odrzucona`, `› wskazanie od gracza, który nie wygrał pytania: odrzucone`; `game-app.test.ts › akcja gościa trafia do hosta z nadawcą dopisanym przez serwer`; integracja: `game-integration-test.ts › gość, który nie trzyma ziemniaka, nie zmienia gry`.

### 2. Klient wysyła śmieci albo przerośnięte wiadomości
**Ryzyko:** zły typ akcji, brak pól, zła struktura, wielki JSON zapychający serwer.
**Zabezpieczenie:** `parseClientMessage` (serwer) i `parseServerMessage` (aplikacja) odrzucają nieznane typy i złe kształty. Limit 16 KiB na wiadomość zostaje. Tekst odpowiedzi przycinany do 64 znaków.
**Test:** `game-app.test.ts › źle zbudowana akcja: missing-field, bez przekazania do hosta`; `RoomClient-game-test.ts › parseServerMessage: odrzuca` (5 przypadków).

### 3. Akcja przychodzi, gdy gra nie trwa
**Ryzyko:** `game-action` albo `game-state` przed startem albo po końcu gry: stan wisi albo lobby się zmienia.
**Zabezpieczenie:** serwer odrzuca `game-action` i `game-state` z `not-started`, dopóki `room.started` jest fałszem.
**Test:** `game-app.test.ts › akcja przed startem i migawka przed startem: not-started`; `game-rooms.test.ts › akcje gry są dozwolone tylko dla członków trwającej gry`.

### 4. Ktoś inny niż host startuje albo rozsyła stan
**Ryzyko:** zwykły gracz wysyła `start`, `end` albo `game-state` i podmienia widok wszystkim.
**Zabezpieczenie:** `start`, `end` i `game-state` wymagają roli hosta (`not-host`). Host to pierwszy członek pokoju.
**Test:** `game-rooms.test.ts › startuje tylko host, gdy w pokoju są co najmniej dwie osoby`, `› tylko host kończy grę, i tylko gdy trwa`; `game-app.test.ts › gość nie startuje gry: not-host`, `› migawkę wysyła tylko host: gość dostaje not-host`.

### 5. Dwa starty albo dołączenie w trakcie gry
**Ryzyko:** host kliknie „Zagraj” dwa razy, albo nowy gracz wejdzie w trwającą grę i dostanie stan bez kontekstu.
**Zabezpieczenie:** drugi `start` daje `already-started`, `join` do pokoju w grze daje `room-started`. Gra kończy się tylko przez `end` hosta (albo gdy host wyjdzie).
**Test:** `game-rooms.test.ts › drugi start w trakcie gry: already-started`, `› nowy gracz dostaje room-started, zamiast wejść w środek gry`; `game-app.test.ts › dołączenie w trakcie gry: room-started`.

### 6. Host wychodzi (lub gubi połączenie) w trakcie gry
**Ryzyko:** gracze zostają z zamrożonym ekranem, bo nikt nie wysyła już stanu.
**Zabezpieczenie:** serwer wysyła pozostałym `game-ended` z powodem `host-left` i zdejmuje `started`. Aplikacja zwalnia grę i wraca do poczekalni. Następny w kolejności może zagrać od nowa.
**Test:** `game-rooms.test.ts › host wychodzi w grze: gra się kończy, a korona przechodzi na następnego`; `game-app.test.ts › host wychodzi w grze: pozostali dostają game-ended host-left`; `multiplayerGame-test.ts › pokój przestaje grać: gra hosta się zatrzymuje, a widok gościa znika`.

### 7. Gracz wychodzi w trakcie gry
**Ryzyko:** jego tura wisi na zawsze i gra się blokuje.
**Zabezpieczenie:** brak specjalnego kodu. Jego tura kończy się czasem odpowiedzi (`answerBy(null)`), a wskazanie losowym rywalem (`pickAtRandom`), więc gra idzie dalej, a gracz odpada po szansach. Gra toczy się dalej, dopóki żyje któryś człowiek.
**Test:** `game-rooms.test.ts › gość wychodzi w grze: gra trwa dalej`; `multiplayer-controller-test.ts › all (multiplayer): gra toczy się, dopóki żyje drugi człowiek`.

### 8. Różnice zegarów między telefonami
**Ryzyko:** pasek czasu u gościa pokazuje złe wartości, bo zegary telefonów się różnią.
**Zabezpieczenie:** gość nie porównuje zegarów. Przy odbiorze liczy przesunięcie `czas odbioru − sentAt` i dodaje je do `deadline` i `sprintEndsAt`. Błąd to opóźnienie sieci (kilkaset milisekund).
**Test:** `remoteGame-test.ts › przesuwa czas licznika o różnicę zegarów hosta i telefonu`.

### 9. Talia pytań wysłana do wszystkich
**Ryzyko:** cała baza pytań (751 pytań) w każdej migawce: przekroczenie 16 KiB na serwerze i duży ruch.
**Zabezpieczenie:** migawka nie zawiera talii (`deck: []`). Boty i losowanie działają tylko na hoście. Gość widzi bieżące pytanie i opcje ABCD (już policzone przez hosta).
**Test:** `remoteGame-test.ts › nie niesie talii pytań i mieści się w limicie wiadomości serwera` (najgorszy przypadek: 751 pytań po 200 znaków).

### 10. Błędne skórki u gościa
**Ryzyko:** host przydziela skórkę, której gość nie ma (inna wersja aplikacji) albo identyfikator spoza katalogu.
**Zabezpieczenie:** gość mapuje identyfikator na skórkę z własnego katalogu. Brak skórki = rysunek zastępczy (`null`), jak w solo.
**Test:** `remoteGame-test.ts › nieznany identyfikator daje rysunek zastępczy, nie błąd`; `› identyfikatory skórek wracają u gościa do tych samych obiektów z katalogu`.

### 11. Zła migawka psuje ekran gościa
**Ryzyko:** wiadomość bez stołu, zła faza albo brak czasu wysypuje widok.
**Zabezpieczenie:** `readSnapshot` sprawdza kształt (czas, skórki, stół z listą graczy i fazą). Zła migawka jest pomijana z `warn`, poprzedni widok zostaje.
**Test:** `remoteGame-test.ts › readSnapshot odrzuca migawkę bez stołu, czasu albo skórek`; `multiplayerGame-test.ts › zła migawka jest pomijana, widok zostaje pusty`.

### 12. Lektor mówi na kilku telefonach naraz
**Ryzyko:** dwa telefony czytają to samo pytanie w różnym czasie.
**Zabezpieczenie:** lektor tworzy się tylko na hoście (`useNarratedGame` w `HostBoard`). Gość nie ma `PotatoNarrator`.
**Test:** przegląd kodu (`MultiplayerBoard.tsx`: `GuestBoard` nie woła `useNarratedGame`). Nie ma testu automatycznego.

### 13. Nicki i identyfikatory w logach
**Ryzyko:** logi z całą migawką albo nickami.
**Zabezpieczenie:** serwer loguje kod pokoju, liczbę graczy, `from`-id i rodzaj akcji. Aplikacja loguje małe wartości (id, faza, przesunięcie czasu), nigdy całej migawki ani nicków.
**Test:** przegląd kodu. Logi serwera: `game-app.test.ts` nie sprawdza treści logów.

### 14. Migawka dociera do ekranu, który już nie istnieje
**Ryzyko:** spóźniona migawka po wyjściu z gry przerysowuje odmontowany ekran (ten sam błąd Fabric co w 7.76).
**Zabezpieczenie:** `leave()` odpina obsługę socketu; po wyjściu zdarzenia gry nie docierają. Plansza gry jest częścią ekranu poczekalni, więc nie zmienia trasy przy starcie ani końcu gry (nie ma ekranu, który by znikał w trakcie).
**Test:** `RoomClient-game-test.ts › po wyjściu z pokoju zdarzenia gry już nie docierają`.

## Ograniczenia wersji pierwszej (świadome)
- Brak ponownego połączenia do gry: zerwane połączenie gracza oznacza, że jego seat idzie na czasy, a nie wraca do gry.
- Host odchodzi = koniec gry dla wszystkich, bez migracji stanu gry.
- Brak wyboru poziomu w pokoju (stały poziom „normalny”). Kategorię wybiera prowadzący.
- Gość nie ma ekranu ładowania skórek; obrazki wczytują się w locie.
- Komunikat dla gości po końcu gry opisuje `multiplayer-koniec-gry-komunikat.md`.
