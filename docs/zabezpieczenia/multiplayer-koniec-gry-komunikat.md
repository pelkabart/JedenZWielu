# Multiplayer: komunikat dla gości, gdy gra się skończy

Problem: gdy prowadzący wychodzi albo kończy grę, gracze wracali do poczekalni bez słowa. Nie było wiadomo, czy coś się stało.

Rozwiązanie: po `game-ended` poczekalnia pokazuje krótką informację („Prowadzący wyszedł z pokoju, więc gra się skończyła” albo „Prowadzący zakończył grę”). Komunikat nie pokazuje się prowadzącemu, bo sam zakończył grę. Znika przy następnym stanie pokoju (start, dołączenie, wyjście).

## Ryzyka

### 1. Komunikat zostaje na zawsze
**Ryzyko:** informacja o końcu gry wisi w poczekalni po kolejnej grze.
**Zabezpieczenie:** `endedBy` jest częścią stanu pokoju. Każda nowa wiadomość `room` tworzy stan od nowa, więc komunikat znika. Start nowej gry też go kasuje.
**Test:** `multiplayer/__tests__/RoomClient-game-test.ts › game-ended ustawia endedBy, a następny stan pokoju go kasuje`.

### 2. Komunikat przychodzi przed listą graczy
**Ryzyko:** `game-ended` dojdzie, zanim pokój ma aktualny stan, i komunikat zostanie zgubiony albo przypisany do złego stanu.
**Zabezpieczenie:** `game-ended` działa tylko na stanie „w pokoju”. Poza pokojem jest ignorowany z ostrzeżeniem.
**Test:** `multiplayer/__tests__/RoomClient-game-test.ts › game-ended przed pokojem nie tworzy stanu w pokoju`.

### 3. Prowadzący widzi komunikat po własnym zakończeniu
**Ryzyko:** prowadzący dostaje `game-ended host-ended` i widzi „Prowadzący zakończył grę”.
**Zabezpieczenie:** poczekalnia pokazuje komunikat tylko, gdy gracz nie jest prowadzącym.
**Test:** przegląd kodu (`lobby.tsx`: warunek `!isHost`).

### 4. Teksty
**Ryzyko:** zły albo nieznany powód zakończenia daje pusty komunikat albo błędny tekst.
**Zabezpieczenie:** `messageForGameEnd` ma osobny tekst dla `host-left`; każdy inny powód dostaje tekst o zakończeniu przez prowadzącego. Typ `GameEndReason` ma tylko te dwa powody, a `parseServerMessage` odrzuca inne.
**Test:** `multiplayer/__tests__/RoomClient-game-test.ts › messageForGameEnd: osobny tekst dla wyjścia i dla zakończenia`.

### 5. Logi
**Ryzyko:** logi zdradzą nicki albo treść.
**Zabezpieczenie:** loguje się tylko powód (już działa w `RoomClient`).
**Test:** przegląd kodu.
