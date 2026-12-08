# Statystyki gracza (zapis na telefonie)

Krok 12, w wersji bez kont. Każdy telefon zapisuje wyniki gier, w których grał człowiek (solo i multiplayer). Statystyki są na tym telefonie i nie są przenoszone między urządzeniami. Ranking między graczami wymagałby konta albo bazy na serwerze, a tego nie robimy.

Zapisane są tylko podsumowania (data, kategoria, poziom, tryb, miejsce, punkty). Pytań ani odpowiedzi nie zapisujemy.

## Ryzyka

### 1. Ten sam wynik zapisany dwa razy
**Ryzyko:** plansza zapisuje wynik przy każdym odświeżeniu widoku po zakończeniu.
**Zabezpieczenie:** zapis jest jednorazowy dla danego id gry (`gameId`).
**Test:** `stats/__tests__/gameStats-test.ts › ten sam wynik dwa razy nie dubluje wpisu`.

### 2. Uszkodzony zapis
**Ryzyko:** plik ze statystykami jest uszkodzony i aplikacja się wysypuje.
**Zabezpieczenie:** zły plik jest traktowany jak pusty, a błąd idzie do logów (jak w ustawieniach głośności).
**Test:** `stats/__tests__/gameStats-test.ts › GameStatsStore: odczyt › uszkodzony zapis: start z pustą listą`.

### 3. Lista rośnie bez końca
**Ryzyko:** pamięć i plik rosną bez ograniczeń.
**Zabezpieczenie:** zapisujemy najwyżej 200 ostatnich gier.
**Test:** `stats/__tests__/gameStats-test.ts › najwyżej MAX_GAME_RECORDS wpisów: najstarsze odpadają`.

### 4. Wynik gościa liczony tak samo jak hosta
**Ryzyko:** gość zapisuje wynik z migawki, która nie jest końcowym rankingiem.
**Zabezpieczenie:** wynik zapisuje się dopiero, gdy stan to `finished`, a miejsce bierze się z `ranking` tej samej migawki.
**Test:** `stats/__tests__/gameStats-test.ts › wynik z migawki końcowej › w trakcie gry wyniku nie ma`; `… › po końcu miejsce bierze się z rankingu, punkty gracza z gry`.

### 5. Logi
**Ryzyko:** logi zdradzą nicki.
**Zabezpieczenie:** logi mają tylko liczby i tryb.
**Test:** przegląd kodu.
