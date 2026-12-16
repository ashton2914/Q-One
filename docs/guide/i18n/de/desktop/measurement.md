# Q-One Desktop — Messung & Analyse

[← Zurück zur Q-One Dokumentation](../README.md)

Das Modul **Messung** erfasst tatsächliche Prüfergebnisse – Erstmusterprüfung (**FAI**), Prozessfähigkeit (**CPK**) und **Allgemeine** Messungen –, verankert an einem unveränderlichen **gesperrten Annotset**, und bietet statistische Echtzeitanalysen, Verteilungsdiagramme und Fähigkeitsübersichten.

---

## 1. Messberichte (Datensätze) hinzufügen & verwalten

### Voraussetzungen & Datensatz erstellen

- Stellen Sie sicher, dass ein **aktives Teil** mit mindestens einem **gesperrten Annotset** unter **Zeichnung** vorhanden ist.
- Öffnen Sie **Messung** in der Aktivitätsleiste und klicken Sie auf **Neu** (**Neue Messung**).
- Konfigurieren Sie:
  - **Datensatztyp**: `FAI`, `CPK` oder `Allgemein` (legt fest, welche Statistiken und Zusammenfassungsansichten aktiviert sind).
  - **Datensatzname**: z. B. `T1 FAI — 5 pcs` oder `MP CPK — 32 pcs`.
  - **Verankertes gesperrtes Annotset**: Der unveränderliche Zeichnungs-/Anmerkungsschnappschuss, gegen den dieser Datensatz misst.

### Attribute anpassen & Stichprobendaten erfassen

- **Attributspalten**: Klicken Sie auf **Attribut hinzufügen**, um vorangestellte Metadatenspalten (wie `Cavity`, `Lot`, `Operator`, `Date`) anzulegen. Ziehen Sie Spaltenüberschriften zum Neuanordnen, doppelklicken Sie zum Umbenennen oder löschen Sie eine Spalte über ihr Menü.
- **Stichprobenzeilen**: Klicken Sie auf **Zeile hinzufügen**, um Proben anzuhängen, Zeilen zu duplizieren oder zu löschen (mindestens eine Zeile bleibt stets erhalten). Sie können TSV-Blöcke direkt aus Excel- oder KMG-Berichten kopieren und einfügen.
- **Eingabemodi für Anforderungen**: Klicken Sie bei `Anforderung`-Anmerkungen auf das Spaltenmodus-Badge, um zwischen **Numerisch (`NUM`)**, **Text (`TXT`)** und **PASS / FAIL (`P/F`)** umzuschalten.

### Datensätze verwalten & neu verknüpfen

Über das `⋯`-Aktionsmenü eines Datensatzes:

- **Datensatz duplizieren**: Klont den Datensatz (einschließlich Attributen, Messbereich und Stichprobenwerten).
- **Typ ändern**: Schaltet einen bestehenden Datensatz zwischen `FAI`, `CPK` und `Allgemein` um.
- **Annotset neu verknüpfen…**: Wenn ein neueres gesperrtes Annotset veröffentlicht wird, erstellen Sie eine **zerstörungsfreie neu verknüpfte Kopie**, die am neuen Annotset verankert ist. Q-One zeigt zuvor eine **Vorschau der Auswirkungen der Neuverknüpfung** mit **Hinzugefügten**, **Geänderten** und **Entfernten** Spalten sowie erhaltenen, betroffenen und gelöschten Zellenzahlen an, bevor die neue Kopie erstellt wird.
- **Datensatz löschen**: Entfernt den Datensatz nach Bestätigung dauerhaft.

---

## 2. Messbereich konfigurieren (Tab `Messbereich`)

Große Zeichnungen enthalten oft Dutzende oder Hunderte von Anmerkungen, während ein bestimmter Prüfbericht möglicherweise nur eine Teilmenge abdeckt (z. B. `CTF`-Maße oder Merkmale auf Seite 2). Verwenden Sie den Tab **Messbereich**, um zu steuern, welche Anmerkungen als Spalten erscheinen, ohne erfasste Daten zu verlieren:

- **Filterfacetten**: Grenzen Sie die Checkliste nach **Art** (`Linear`, `GD&T`, `Anforderung`), **Typ** (Maßtyp wie `CTF` oder `Ohne Typ`), **Seite**, **Status** (`Im Bereich`, `Ausgeblendet`, `Mit Daten`) oder Freitextsuche ein.
- **Stapel- & Zeilenaktionen**:
  - Aktivieren oder deaktivieren Sie einzelne Anmerkungs-Kontrollkästchen oder nutzen Sie **Alle auswählen** / **Alle abwählen**.
  - Verwenden Sie **Als Bereich setzen** (nur die aktuell passenden Anmerkungen einschließen und alle anderen ausblenden), **Treffer einschließen** oder **Treffer ausschließen**.
- **Zerstörungsfreie Garantie**: Durch das Ausschließen einer Anmerkung werden ihre Spalten in der Tabelle und in der Zusammenfassung ausgeblendet, ohne bereits in `rows[].values` gespeicherte Werte zu löschen.
- **Zusatzpunkte**: Verknüpfte Punktspalten im Tab **Zusatz** folgen automatisch den im Messbereich enthaltenen GD&T-Anmerkungen.
- Klicken Sie auf **Tabelle öffnen**, um direkt zurück zur Tabelle **Maße** zu springen.

---

## 3. Messdaten analysieren (`Maße`, `Zusatz` & `Maßdetails`)

### Datentabellen & angeheftete Statistiken

Wechseln Sie zwischen dem Tab **Maße** (primäre messbare Maße) und dem Tab **Zusatz** (einzelne verknüpfte Punkte für GD&T-Merkmale):

- **Spaltenaktionen**: Öffnen Sie das Menü einer beliebigen Spalte für **In Zeichnung anzeigen**, **In Anmerkungen anzeigen** oder **Zusatzpunkte anzeigen**.
- **Angeheftete Statistikzeilen**: Heften Sie Statistikzeilen direkt unterhalb der Vorgabe-Kopfzeile an oder lösen Sie sie wieder, um alle Spalten sofort im Blick zu haben:
  - **Allgemein**: `Max`, `Min`, `Mean`, `Std Dev`.
  - **FAI**: `Max`, `Min`, `Mean`, `Std Dev`, `Max % Tol`, `Min % Tol` und **`Judgment`** (`PASS`, `ALERT` ab ≥ 65 % Toleranzauslastung oder `REJECT`).
  - **CPK**: `Max`, `Min`, `Mean`, `Std Dev`, `Cp`, `CpkU`, `CpkL`, `Cpk`, `Actual Yield` und `Est. Yield`.

### Rechte Seitenleiste „Maßdetails“

Wählen Sie eine oder mehrere Maßspalten in der Tabelle aus, um sie in der einklappbaren, größenveränderbaren Seitenleiste **Maßdetails** zu prüfen:

- **Zeichnungsvorschau**: Live-Ausschnittvorschau des PDFs, zentriert auf die Markierung des ausgewählten Maßes. Vergrößern/verkleinern, Ansicht zurücksetzen oder den Fokus zwischen dem Maß, seinen verknüpften Punkten und verknüpften Hinweisen wechseln.
- **Statistikkarte**: Zeigt die vollständigen CPK-, FAI- oder allgemeinen Statistiken für die aktive Spalte.
- **Verteilung & Glockenkurve**: Stellt ein Stichproben-Histogramm mit überlagerter Normalverteilungskurve sowie Nominal-/LSL-/USL-Markierungen dar (die Glockenkurve erfordert mindestens 2 verschiedene numerische Stichprobenwerte mit `σ > 0`).
- **Boxplot**: Zeigt Quartile, Median und Whisker. Aktivieren Sie **Normalisieren**, um Werte in `% der Spezifikationstoleranz` (`-100%` LSL bis `+100%` USL) umzurechnen und Maße unterschiedlicher Nenngrößen auf derselben Skala zu vergleichen.
- **Mehrspalten-Vergleich**: Wählen Sie mehrere Spalten aus (oder klicken Sie bei Mehrfachmaßen wie `4X` oder verknüpften Punktgruppen auf **Alle erweitern**), um deren Boxplots und Statistiken nebeneinander zu vergleichen; klicken Sie auf einen Eintrag in der Vergleichsliste, um ihn einzeln zu prüfen.

---

## 4. Zusammenfassungsberichte anzeigen (Tab `Zusammenfassung`)

Bei **CPK**-Datensätzen fasst der Tab **Zusammenfassung** die Prozessfähigkeit über alle im Messbereich enthaltenen Maßspalten zusammen:

- **CPK-Fähigkeitsübersicht**:
  - Zeigt die **ausgewertete Abdeckung** (`evaluated / total`) sowie ein **N/A**-Badge (Spalten ohne gültigen `Cpk` – etwa nicht-numerische Spalten oder Spalten mit unzureichenden Daten – werden aus den Nennern der Fähigkeitsprozentsätze ausgeschlossen).
  - Zeigt vier interaktive Fähigkeitsstufen-Karten:
    - **`≥ 1.33 (4σ)`** — Fähig
    - **`1.00 – 1.33`** — Grenzwertig
    - **`< 1.00`** — Nicht fähig
    - **`N/A`** — Nicht ausgewertet / Nicht-numerisch
- **Tabelle „Maß-Fähigkeitszusammenfassung“**:
  - Klicken Sie oben auf eine beliebige Stufenkarte, um die Tabelle auf diese Fähigkeitsstufe zu filtern (oder klicken Sie auf **Alle anzeigen**).
  - Sortieren Sie Spalten nach `ID`, `Cpk`, `Cp`, `Mean`, `Std Dev`, `Actual Yield`, `Est. Yield` oder Stichprobenanzahl (`n`).
  - **Einfachklick** auf eine Zeile prüft deren Zeichnungsvorschau und Verteilungsdiagramme in der Seitenleiste **Maßdetails**; ein **Doppelklick** oder Klick auf die Schaltfläche **Lokalisieren (`↗`)** springt direkt zu dieser Spalte in der Tabelle **Maße**.

---

**Zurück**: [← Messtechnik-Design (MTD)](./metrology.md) · [Zurück zum Dokumentationszentrum ↑](../README.md)
