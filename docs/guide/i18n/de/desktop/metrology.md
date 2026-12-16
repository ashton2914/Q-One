# Q-One Desktop — Messtechnik-Design (MTD)

[← Zurück zur Q-One Dokumentation](../README.md)

Das Modul **Messtechnik (MTD)** schlägt die Brücke zwischen Konstruktionszeichnungen und Produktionsqualitätsdaten. Es ermöglicht Ihnen festzulegen, wie jedes Maß im Labor und in der Fertigung gemessen wird, die Messsystemfähigkeit durch **Measurement System Analysis (MSA)** zu validieren und statistische Diagnosen zu prüfen, bevor Sie sich auf Produktionsmessungen verlassen.

---

## 1. Was ist MTD & wie wird ein Messsystem verifiziert und analysiert?

### Zweck des Messtechnik-Designs (MTD)

Eine Zeichnung definiert, *was* die Teile-Toleranzen sind; das **Messtechnik-Design** definiert, *wie* sie über zwei komplementäre Kanäle konsistent gemessen werden:

- **Labormessverfahren (`Lab`)**: Hochpräzise Labormethoden (z. B. KMG/CMM, optischer Projektor, spezielle Messvorrichtung).
- **Werkstatt-Prüfmittel (`Gage`)**: Prüfwerkzeuge an der Produktionslinie (z. B. Prüfstift, Grenzlehrdorn, Bügelmessschraube) mit festgelegter Prüffrequenz.

### Zwei MSA-Verifizierungsmethoden

Vor dem produktiven Einsatz eines Messsystems validieren **Verifizieren** und **Analysieren** dessen Wiederholpräzision, Vergleichspräzision und Genauigkeit:

| Studie | Gilt für | Methode | Zentrale Kennzahlen |
| --- | --- | --- | --- |
| **GRR** (Gage R&R) | **Variabel** (kontinuierliche numerische Ausgaben) | Zweifaktorielle ANOVA | Gesamt-GR&R `% Tol`, Gesamt-Gage R&R `% SV`, Anzahl unterscheidbarer Kategorien (`ndc`), Wiederhol- vs. Vergleichspräzision vs. Teile-zu-Teile-Streuung |
| **ARR** (Attribut-Übereinstimmung) | **Attributiv** (Gut/Schlecht-Ausgaben `OK` / `NG`) | Übereinstimmungsanalyse & Fleiss' Kappa | Innerhalb Prüfer %, Zwischen Prüfern %, Alle vs. Standard %, Fleiss' `κ`, Übersehungsrate (`β`), Fehlalarmrate (`α`) sowie Grauzone & analytisches %GRR bei Angabe numerischer Referenzwerte |

### Modullebenszyklus

MTD folgt einem gestuften dreistufigen Arbeitsablauf:

1. **Messtechnik-Design**: Erstellen Sie Labor- und Prüfmittelpläne, geometrische CAD-Abbildungen sowie Messschritte und klicken Sie anschließend auf **Design sperren**.
2. **Verifizieren**: Sobald das Design gesperrt ist, erfassen oder importieren Sie GRR-/ARR-Studienversuche.
3. **Analysieren**: Prüfen Sie automatisierte KPIs, Bewertungen (`PASS`, `MARGINAL`, `FAIL`) und Diagnosediagramme je Maß.

---

## 2. Messtechnik-Design in Q-One erstellen

### Voraussetzungen & Design erstellen

- Stellen Sie sicher, dass ein **aktives Teil** mit mindestens einem **gesperrten Annotset** unter **Zeichnung** vorhanden ist.
- Öffnen Sie **Messtechnik** in der Aktivitätsleiste und klicken Sie auf **Neues Design**.
- Geben Sie einen **Designnamen** ein und wählen Sie das **gesperrte Annotset**, an das gebunden werden soll.

### Maße auswählen

Neue MTD-Berichte starten leer, damit Sie ihren Umfang gezielt festlegen können:

1. Klicken Sie in der Maßliste auf **Maße hinzufügen**.
2. Wählen Sie Maße manuell aus oder nutzen Sie Filter für die Stapelauswahl: **Seite**, Anmerkungs-**Art**, **Balloon-Nr.**-Bereich (z. B. `1-10, 15`) und **Bereits hinzugefügte ausblenden**.
3. Klicken Sie auf **Ausgewählte hinzufügen**, um sie aufzunehmen. Das spätere Entfernen eines Maßes blendet es aus dem Bericht aus, ohne bereits erstellte Messdesign-Daten zu verlieren, falls Sie es erneut hinzufügen.

### Labor- und Werkstatt-Prüfmittelpläne erstellen

Erstellen Sie für jedes ausgewählte Maß Vorgaben in den Quadranten **Labormessverfahren** und **Werkstatt-Prüfmittel**:

- **Mehrere Pläne (`+ Plan`)**: Fügen Sie mehrere Kandidatenpläne je Kanal hinzu, schalten Sie um, welche Pläne aktiv/ausgewählt sind (mindestens einer muss ausgewählt bleiben), benennen Sie Pläne um oder löschen Sie sie.
- **Kanal-Metadaten**:
  - *Lab*: **Gerätename** (z. B. `Zeiss Contura CMM`) und **Vorrichtungsname** (z. B. `Datum A-B Nest`).
  - *Gage*: **Prüfmittelname** (z. B. `Pin Gage 25.00`) und **Prüffrequenz** (z. B. `100%`, `5 pcs / shift`).
- **Ausgabetyp**: Wählen Sie **Variabel** (leitet in Verifizieren/Analysieren zu **GRR**) oder **Attributiv** (leitet zu **ARR**).
- **Einspannzustand**: Wählen Sie `Frei`, `Eingeschränkt` oder `Fixiert`.
- **Messschritte**: Geben Sie einen Schritt ein und drücken Sie `⌘/Ctrl+Enter` (oder klicken Sie auf **Hinzufügen**). Sortieren Sie Schritte nach oben/unten und geben Sie `@` ein, um **MTD-Elemente** (`P1`, `L1`, Kreise, Ellipsen) oder **Anmerkungsmaße / -punkte** direkt in Schrittanweisungen zu verknüpfen.

### Labor- und Prüfmittel-Abbildungen erstellen

Verwenden Sie die Quadranten **Labor-Abbildungen** und **Prüfmittel-Abbildungen**, um Aufbau, Bezüge und Antastpfade zu veranschaulichen:

- **Quellen hinzufügen**: Klicken Sie auf **Verknüpfte Zeichnung hinzufügen**, um die gebundene PDF-Zeichnung einzubinden, auf **Bild hinzufügen**, um ein Foto oder einen CAD-Screenshot zu importieren, oder fügen Sie direkt aus der Zwischenablage ein (`⌘/Ctrl+V`).
- **CAD-Geometrie-Überlagerungswerkzeuge**:
  - **Auswählen / Rahmen** und **Hand / Schwenken** (`Vergrößern/Verkleinern`, `Ansicht zurücksetzen`, **Auf Maß fokussieren**).
  - **Punkt setzen (`P1…`)**: Klicken Sie, um Punkte zu setzen, oder geben Sie `@` ein, um einen Punkt aus einer anderen Abbildung oder einer Zeichnungs-`POINT`-Anmerkung zu referenzieren.
  - **Hilfslinie zeichnen (`L1…`)**: Punkte verbinden oder **Linie einpassen** ausführen.
  - Konstruktionswerkzeuge für **Kreis (3+ Pkt.)**, **Ellipse (4+ Pkt.)** und **Mittellinie (2 Linien oder 2 Pkt.)**.
  - **Verschieben & Skalieren** zum Anpassen von Überlagerungen sowie **Abbildung sperren / entsperren** zum Schutz fertiger Abbildungen.

### Design neu verknüpfen & sperren

- **Neu verknüpfen**: Wenn ein neueres gesperrtes Annotset freigegeben wird, öffnen Sie das `⋯`-Menü des Designs → **Neu verknüpfen**, um eine neue Kopie zu erstellen, die mit dem Ziel-Annotset verknüpft ist. Labor-/Prüfmittelschritte werden direkt übernommen, während PDF-Abbildungen mit dem Hinweis `Neu verknüpft: Ausrichtung prüfen` entsperrt werden.
- **Design sperren**: Wenn Ihre Messtechnikpläne und Abbildungen vollständig sind, klicken Sie auf **Design sperren**. Durch das Sperren werden alle Designvorgaben und Abbildungen dauerhaft eingefroren (nutzen Sie **Zum Bearbeiten duplizieren**, falls später Änderungen nötig sind) und **Verifizieren** sowie **Analysieren** werden freigeschaltet.

---

## 3. Verifizierungsdaten für Messsysteme erfassen (`Verifizieren`)

Schalten Sie den oberen Untermodul-Umschalter auf **Verifizieren** (erfordert ein gesperrtes Design):

1. **Studie & Kanal wählen**: Wählen Sie **GRR** (Variabel) oder **ARR** (Attributiv) und schalten Sie zwischen **Lab** und **Gage** um. Es werden nur Maße als Spalten angezeigt, deren Kanal-Ausgabetyp zur gewählten Studie passt.
2. **Studieneinstellungen konfigurieren**: Klicken Sie auf **Studieneinstellungen**, um Folgendes festzulegen:
   - *GRR-Standardwerte*: `10` Teile × `3` Prüfer × `3` Versuche, `6σ` Studienstreuung, Bestanden `≤ 10%`, Grenzwertig `≤ 30%`.
   - *ARR-Standardwerte*: `30` Teile × `3` Bewerter × `3` Versuche, Übereinstimmung Bestanden `≥ 90%`, Min. Fleiss' `κ ≥ 0.75`, Max. Übersehungsrate `β ≤ 2%`, Max. Fehlalarmrate `α ≤ 5%`.
3. **Zeilen generieren**: Klicken Sie auf **Übernehmen & Zeilen generieren**, um strukturierte `Teil × Prüfer × Versuch`-Zeilen anzulegen (vorhandene Werte bleiben beim Neugenerieren erhalten).
4. **Daten eingeben oder importieren**:
   - Geben Sie Werte direkt ein oder fügen Sie TSV-Daten aus Excel/KMG-Exporten ein.
   - Verwenden Sie **Nach unten ausfüllen**, **Zeile hinzufügen** oder **Zeile(n) löschen**.
   - Füllen Sie bei **ARR** die Zeile **Referenzstandards (`OK / NG`)** für jedes Teil aus (oder geben Sie numerische Referenzwerte ein, um analytische Grauzonen-Diagnosen freizuschalten). Sie können auch per Rechtsklick oder über **Auswahl auf OK setzen** / **Auswahl auf NG setzen** stapelweise zuweisen.
   - Klicken Sie auf **Aus Design importieren…**, um passende Verifizierungsspalten aus einem anderen Messtechnik-Design zu übernehmen, oder auf **Studiendaten leeren**, um Werte unter Beibehaltung der Einstellungen zurückzusetzen.

---

## 4. Verifizierungsdaten analysieren (`Analysieren`)

Wechseln Sie zu **Analysieren** und wählen Sie ein beliebiges Maß in der passenden Studie bzw. dem passenden Kanal aus, um Live-MSA-Ergebnisse und die Gesamtbewertung (**Verdict**: `PASS`, `MARGINAL`, `FAIL` oder `NO DATA`) einzusehen.

### GRR-Dashboard (Variabel)

- **KPI-Karten**: **Gesamt-GR&R (% Tol)**, **Gesamt-Gage R&R (% SV)**, **Unterscheidbare Kategorien (`ndc`)**, **% Tol beobachtet** und **% Wiederholwerte**.
- **Diagnosediagramme**:
  1. **Streuungskomponenten** (`Repeat` / `Repro` / `Part`)
  2. **Messwerte nach Teil**
  3. **Messwerte nach Prüfer**
  4. **Teil × Prüfer-Interaktion**
  5. **R-Karte (Spannweite)**
  6. **X̄-Karte (Mittelwert)**

### ARR-Dashboard (Attributiv)

- **KPI-Karten**: **Innerhalb Prüfer**, **Zwischen Prüfern**, **Alle vs. Standard**, **Fleiss' Kappa (`κ`)**, **Übersehungsrate (`β`)** und **Fehlalarm (`α`)**.
- **Diagnosen mit numerischer Referenz** (sofern in Verifizieren numerische Referenzwerte eingegeben wurden): **Grauzone (%Tol)**, **Grenzabstand (%Tol)**, **Analytisches %GRR**, **Erkennungswahrscheinlichkeitskurve** sowie automatisierte Diagnosekommentare (zur Unterscheidung zwischen hoher Prüfmittelfähigkeit, breiter Probenstreuung oder schwacher Fähigkeit).
- **Diagramme & Tabellen**: **Prüfer-Übereinstimmung (%)** und **Teileweise Übereinstimmungsmatrix**.

Verwenden Sie **In Zeichnung anzeigen**, **In Design anzeigen** und **In Analyse anzeigen**, um nahtlos zwischen Zeichnungsposition, Messplan und MSA-Ergebnissen eines Maßes zu springen.

---

**Zurück**: [← Zeichnung & Anmerkungen](./drawing.md) · **Weiter**: [Messung & Analyse →](./measurement.md)
