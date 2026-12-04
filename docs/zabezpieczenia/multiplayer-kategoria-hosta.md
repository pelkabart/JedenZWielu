# Multiplayer: prowadzący wybiera kategorię w poczekalni

Problem: gra w pokoju zawsze brała domyślny zestaw pytań. Prowadzący nie mógł wybrać kategorii, choć w solo ją wybiera.

Rozwiązanie: w poczekalni prowadzący widzi przycisk „Kategoria: …” i przełącza go na następną kategorię z listy. Wybór zostaje tylko na jego telefonie, bo to on prowadzi grę i to na jego telefonie są pytania. Serwer i pozostali gracze nie dostają pytań (migawka ich nie zawiera), więc nie trzeba zmieniać protokołu.

## Ryzyka

### 1. Wybrana kategoria została usunięta
**Ryzyko:** prowadzący wybrał własną kategorię, a potem ją usunął. Gra szuka zestawu, którego nie ma.
**Zabezpieczenie:** `resolveSetId` wraca do domyślnej kategorii, jeśli wybranej nie ma na liście. Istniejący `questionsForSet` i tak zwraca pytania domyślne, z ostrzeżeniem w logach.
**Test:** `components/multiplayer/__tests__/categoryChoice-test.ts › usunięta kategoria wraca do domyślnej`.

### 2. Przełączanie kategorii, gdy lista jeszcze się nie wczytała
**Ryzyko:** lista kategorii jest pusta przy pierwszym wejściu, przycisk nie ma dokąd przełączać.
**Zabezpieczenie:** `nextSetId` przy pustej liście zwraca wybraną wartość bez zmian (czyli domyślną); przycisk jest nieaktywny, dopóki lista jest pusta.
**Test:** `components/multiplayer/__tests__/categoryChoice-test.ts › pusta lista nie zmienia wyboru` (`nextSetId`) i `› pusta lista (jeszcze się nie wczytała) daje domyślną` (`resolveSetId`). Przycisk jest nieaktywny przy pustej liście (`lobby.tsx`).

### 3. Zmiana kategorii w trakcie gry
**Ryzyko:** prowadzący zmienia kategorię, gdy gra trwa, i pytania w połowie partii się zmieniają.
**Zabezpieczenie:** wybór czyta się tylko przy starcie gry (`HostBoard` tworzy grę raz). Przycisk jest w poczekalni, a w trakcie gry jej nie ma.
**Test:** przegląd kodu: `MultiplayerBoard` przekazuje `setId` tylko przy tworzeniu gry.

### 4. Gość myśli, że wybrał kategorię
**Ryzyko:** gość widzi przycisk kategorii i sądzi, że wpływa na grę.
**Zabezpieczenie:** przycisk jest tylko u prowadzącego. Gość widzi komunikat „Czekamy, aż prowadzący zacznie grę”.
**Test:** przegląd kodu (lobby pokazuje przycisk tylko dla `isHost`).

### 5. Logi
**Ryzyko:** w logach trafiają pytania albo ich treść.
**Zabezpieczenie:** loguje się tylko id kategorii i liczbę pytań.
**Test:** przegląd kodu.

## Goście widzą kategorię (wersja 2)

Problem: goście nie wiedzą, w jakiej kategorii gra prowadzący.

Rozwiązanie: prowadzący wysyła nazwę wybranej kategorii do serwera (`set-category`), serwer trzyma ją w pokoju (`RoomView.category`) i rozsyła do wszystkich. Poczekalnia pokazuje gościom „Kategoria: …” (a przed wyborem „prowadzący jeszcze nie wybrał”). Pytania nadal zostają tylko u prowadzącego, serwer dostaje samą nazwę.

### 6. Nazwę kategorii wysyła ktoś inny niż prowadzący
**Ryzyko:** gość podmienia nazwę kategorii w pokoju.
**Zabezpieczenie:** serwer przyjmuje `set-category` tylko od hosta (`not-host`), sprawdza, czy pokój nie gra (`already-started`).
**Test:** `server/src/__tests__/game-rooms.test.ts › tylko host ustawia kategorię, i tylko w poczekalni`; `game-app.test.ts › set-category od gościa: not-host`.

### 7. Za długa albo zła nazwa
**Ryzyko:** nazwa nie jest tekstem albo jest bardzo długa i zapycha pokój.
**Zabezpieczenie:** serwer przyjmuje tekst, obcina do 64 znaków (jak inne pola); liczba albo brak pola daje `missing-field`.
**Test:** `server/src/__tests__/game-app.test.ts › set-category bez nazwy: missing-field`.

### 8. Stary serwer albo stary klient bez pola
**Ryzyko:** pokój bez `category` psuje poczekalnię albo wysyłanie.
**Zabezpieczenie:** aplikacja traktuje brak pola jak `null` i pokazuje „prowadzący jeszcze nie wybrał”.
**Test:** `multiplayer/__tests__/RoomClient-game-test.ts › room bez category ze starego serwera przechodzi`.

### 9. Logi
**Ryzyko:** w logach trafia nazwa kategorii.
**Zabezpieczenie:** loguje się tylko kod pokoju i długość nazwy.
**Test:** przegląd kodu.
