# Q-One Desktop — Zeichnung & Anmerkungen

[← Zurück zur Q-One Dokumentation](../README.md)

Die Module **Zeichnung** und **Anmerkungen** bilden den zentralen technischen Prüf-Arbeitsbereich in Q-One Desktop und verwandeln statische 2D-PDF-Zeichnungen in strukturierte, revisionsverfolgte **Annotsets** (Anmerkungssätze).

---

## 1. Durchgängiger Zeichnungs-Workflow

Q-One ist auf einen wiederholbaren Revisionslebenszyklus ausgelegt:

1. **Zeichnungsversion hochladen**: Hängen Sie eine 2D-PDF-Zeichnung an das aktive Teil an und weisen Sie ihr eine Versionsbezeichnung zu (z. B. `A`, `B`, `C`).
2. **Raster einrichten (optional)**: Definieren Sie seitenweise Zeichnungsrandzonen (`A1`, `B3` usw.) im Modus **Raster**, damit Diskussionen und Positionen auf Standard-Zeichnungskoordinaten verweisen können.
3. **Annotset erstellen & befüllen**: Versehen Sie alle Maße, Form- und Lagetoleranzen (GD&T), Anforderungen, Hinweise, Bezüge (Datums) und Prüfpunkte mit Positionsnummern (Balloons) – entweder interaktiv auf der PDF-Zeichenfläche oder gesammelt über die **Tabellenansicht** (Modul **Anmerkungen**).
4. **Prüfen & Probleme diskutieren**: Verwenden Sie **Prüfen (`K`)**, um Anmerkungen gegen den PDF-Text abzugleichen, sowie den Modus **Diskussion**, um mit `@` verknüpfte Fragen zu protokollieren und von `Offen` bis `Gelöst` zu verfolgen.
5. **Annotset auswählen & sperren**: Markieren Sie das offizielle Annotset als **Ausgewählt** und **sperren** Sie es, um einen unveränderlichen Schnappschuss für **Messtechnik-Design (MTD)** und **Messung**-Datensätze zu erzeugen.
6. **Bei neuen Revisionen iterieren**: Sobald eine neue PDF-Zeichnungsrevision eintrifft, laden Sie die neue Version hoch, **kopieren** Sie das vorherige Annotset und **fügen** Sie es auf der neuen Zeichnung ein, **verschieben (`M`)** Sie verlagerte Balloons, **vergleichen (`L`)** Sie Seite an Seite, **prüfen (`K`)** Sie gegen den neuen PDF-Text, aktualisieren und **sperren** Sie das neue Annotset.

### Arbeitsbereichsmodi & PDF-Anzeige für Annotsets

Innerhalb von **Zeichnung** bietet der obere Modus-Umschalter vier Ansichten für das aktive Annotset:

- **Seiten**: Übersichtlicher, ablenkungsfreier PDF-Seitenbetrachter (`Clean PDF`).
- **Raster**: Konfigurieren Sie seitenweise Zeilen-/Spalten-Randzonen (`+ X-Linie`, `+ Y-Linie`, `Auto-Raster`, `Alle automatisch`, `Raster kopieren` / `Raster einfügen`, Beschriftungsrichtung für Zeilen/Spalten und benutzerdefinierte Namen).
- **Anmerkung**: Interaktive PDF-Zeichenfläche mit Balloon-Überlagerungen, der rechten Seitenleiste **Anmerkungen** sowie Erstellungs- und Bearbeitungswerkzeugen.
- **Diskussion**: Auf das Annotset bezogene Themenstränge. Geben Sie `@` ein, um eine Seite (`@P1`), eine Rasterzone (`@P1-A1`) oder eine Anmerkung (`@#1`) zu erwähnen, klicken Sie auf eine Erwähnung, um auf dem PDF direkt dorthin zu springen und sie hervorzuheben, und schalten Sie Themen zwischen **Offen** und **Gelöst** um.

Verwenden Sie das Popover **Anzeige** in der Zeichnungs-Symbolleiste, um **Hintergrunddesign** (`Hell` / `Dunkel`), **Linienstärke** (`Original` / `Haarlinie` / `Benutzerdefiniert`), **Hoher Kontrast** (monochrome Linien & Bilder) und **Raster anzeigen** anzupassen.

---

## 2. Zeichnungsversionen hochladen & verwalten

Öffnen Sie die Seitenleiste **Zeichnungen** links im Modul **Zeichnung** (wechseln Sie über die Kopfzeile der Seitenleiste zwischen **Zeichnungen** und **Anmerkungen**):

- **Hochladen**: Klicken Sie auf **PDF-Zeichnung hochladen**, um eine `.pdf`-Datei für das aktive Teil zu importieren. Jede hochgeladene Datei erhält eine eigene Versionskarte mit Seitenanzahl und Anzahl der Annotsets.
- **Versionsbezeichnung bearbeiten**: Doppelklicken Sie auf das `Version:`-Badge (oder öffnen Sie das `⋯`-Menü der Version → **Version bearbeiten**), um einen Revisionscode wie `A`, `B`, `Rev 02` festzulegen.
- **Versionen sortieren**: Wechseln Sie zwischen **Benutzerdefiniert** (per Ziehen neu anordnen), **A → Z** und **Z → A**.
- **Als Neueste markieren**: Klicken Sie auf **Als Neueste festlegen** (oder **Als Neueste markieren** im `⋯`-Menü), um die aktuell offizielle Zeichnungsrevision mit dem **Neueste**-Badge zu kennzeichnen.
- **Zeichnung löschen**: Öffnen Sie das `⋯`-Menü der Version → **Zeichnung löschen**. Zeichnungen, auf die ein Messdatensatz verweist, können nicht gelöscht werden.

---

## 3. Annotsets erstellen & bearbeiten sowie Stapelbearbeitung im Tabellenmodus

### Annotsets verwalten

Jede Zeichnungsversion kann mehrere **Annotsets** enthalten (z. B. einen Arbeitsentwurf, einen KI-generierten Entwurf und eine gesperrte Freigabe):

- **Neues Annotset**: Klicken Sie auf einer Zeichnungskarte auf **Neues Annotset**, um ein leeres Annotset zu erstellen.
- **Umbenennen / Duplizieren / Löschen**: Doppelklicken Sie auf den Namen eines Annotsets, um es umzubenennen, oder nutzen Sie das `⋯`-Aktionsmenü für **Annotset duplizieren**, **Umbenennen** oder **Annotset löschen**. (Das einzige verbleibende Annotset einer Zeichnung, ein gesperrtes Annotset oder ein von einem Messdatensatz referenziertes Annotset kann nicht gelöscht werden.)

### Sechs Anmerkungsarten

| Art | Badge / Farbe | Wichtige Felder |
| --- | --- | --- |
| **Linear** | `LINEAR` (Smaragdgrün) | Balloon-ID, Typ (z. B. `CTF`), Menge (`Qty`), Nennmaß, `+Tol`, `-Tol`, Einheit (`mm`/`in`/`deg`), Beschreibung, verknüpfte Punkte & Hinweise |
| **GD&T** | `GD&T` (Cyan) | 14 ISO/ASME-Merkmale (Form, Profil, Richtung, Ort, Lauf), `⌀`-Zylinderzone, Toleranz, Materialbedingung (`MMC`/`LMC`/`RFS`), 1./2./3. Bezug (Datum), verknüpfte Punkte & Hinweise |
| **Anforderung** | `REQ` (Bernstein) | Nicht-lineare Vorgaben (z. B. Gewicht, Drehmoment, Winkel) mit konfigurierbarem **Eingabetyp** (`Numerisch`, `Text`, `PASS / FAIL`) für die Messung |
| **Hinweis** | `NOTE` (Himmelblau) | Hinweis-Nr. (z. B. `N1`) und Hinweistext; kann mit Maßen verknüpft werden |
| **Bezug** | `DATUM` (Bernstein) | Globale Bezugskennung (z. B. `A`, `B`, `C`) und Beschreibung; auswählbar in GD&T- und Punkt-Bezugsfeldern |
| **Punkt** | `POINT` (Violett) | Punkt-Nr. (z. B. `P1`), `X / Y / Z`-Koordinaten, Koordinatenbezüge; gruppierbar in **Punktgruppen** |

### Interaktive Zeichenflächen-Werkzeuge & Tastenkürzel

- **Schwenken (`C`) & Text (`V`)**: Schwenken durch Ziehen oder mit `WASD`, zoomen mit `Q` / `E`, einpassen mit `R` oder auf **Text (`V`)** umschalten, um Text aus dem PDF auszuwählen und zu kopieren.
- **Bereich markieren / Punkt markieren & Automatisch erkennen (`G`)**: Ziehen Sie auf dem PDF einen Rahmen um ein Maß (**Bereich markieren** / **Neu zeichnen**) oder klicken Sie, um einen Punkt zu setzen (**Punkt markieren** / **Neu positionieren**), und drücken Sie dann **`G`** (**Auto**), um PDF-Text zu extrahieren und Nennmaß, Toleranzen, GD&T oder Punktkoordinaten automatisch auszufüllen. Numerische Felder unterstützen auch `=Formel`-Auswertung (z. B. `=50/2` + `Enter`).
- **Punkteingabe (`P`)**: Schnelle Erfassung von Koordinatenpunkten auf einer Seite:
  1. Markieren Sie die vertikale Linie **`X = 0`**, die horizontale Linie **`Y = 0`** sowie einen entfernten **Ankerpunkt** mit seinen realen `Ref X`- und `Ref Y`-Werten.
  2. Klicken Sie auf **Platzieren** und klicken Sie nacheinander auf die Zeichnung – Q-One inkrementiert die Punkt-IDs automatisch und berechnet die realen Koordinaten.
  3. Nutzen Sie **Kopieren / Einfügen** für die Kalibrierung über Seiten hinweg oder **Neu berechnen**, um Koordinaten für eine bestehende Punktgruppe neu zu generieren.
- **Verknüpfte Punkte & Gemeinsame Definitionssets**: Verknüpfen Sie in einem Linear- oder GD&T-Editor Punkte und Hinweise derselben Seite. Wenn mehrere Punkte gemeinsam ein einzelnes Element definieren (z. B. 15 Punkte für 1 Ebenheitsfläche), erstellen Sie ein **Gemeinsames Definitionsset** (**Neues Set**) und ziehen Sie die Punkte hinein, sodass das gesamte Set als `1` für `Qty` zählt.
- **Stapelverschiebung (`M`)**: Klicken oder ziehen Sie ein Auswahlrechteck um mehrere Markierungen, bestätigen Sie die Auswahl mit `Space`, verschieben Sie die Gruppe gemeinsam und schließen Sie mit `Enter` ab.
- **Prüfen (`K`)**: Führen Sie **Auto-Prüfung** (ausgewählte Elemente oder **Alle automatisch prüfen**) aus, um gespeicherte Anmerkungsvorgaben mit dem zugrunde liegenden PDF-Text abzugleichen und Elemente als `Bestätigt`, `Verdächtig` oder `Markiert` zu kennzeichnen, oder fügen Sie Notizen zur **manuellen Prüfung** hinzu.
- **KI-gestützte Erstellung (MCP)**: Wenn unter **Datei > Einstellungen… > MCP** aktiviert, können externe KI-Clients bestehende Annotsets lesen und neue `AI Generate - `-Annotsets erstellen, ohne bestehende Annotsets jemals zu ändern oder zu löschen.

### Stapelbearbeitung im Tabellenmodus (`Anmerkungen` / `Tabellenansicht`)

Klicken Sie in der Anmerkungen-Seitenleiste auf **Tabellenansicht** – oder wechseln Sie in der Aktivitätsleiste zum Modul **Anmerkungen** –, um Anmerkungen in einer Tabellenansicht zu prüfen und im Stapel zu bearbeiten:

- **Ansichts- vs. Bearbeitungsmodus**: Durchsuchen Sie Daten sicher im Modus **Ansicht** oder wechseln Sie in den Modus **Bearbeiten**, um Zellen direkt zu ändern.
- **Kategorie-Tabs & Suche**: Filtern Sie nach `Alle`, `Linear`, `GD&T`, `Anforderung`, `Hinweis`, `Bezug` oder `Punkt` sowie per Volltextsuche nach ID, Wert oder Notizen.
- **Tabellenfunktionen**:
  - `Enter` oder `F2` zum Bearbeiten einer Zelle; `⌘/Ctrl+Z` und `⌘/Ctrl+⇧+Z` für Rückgängig/Wiederholen.
  - `⌘/Ctrl+C` / `X` / `V` für TSV-Kopieren/Ausschneiden/Einfügen mit Excel oder externen Tabellen (das Kontextmenü bietet außerdem **Mit Überschriften kopieren** und **Mit Überschriften & Vorgaben kopieren**).
  - `⌘/Ctrl+D` (**Nach unten ausfüllen**) oder Ziehen des Zell-Eckpunkts, um Werte nach unten auszufüllen.
  - **Zeile hinzufügen**, **Zeile darüber/darunter einfügen**, **Zeilen duplizieren**, **Zeilen löschen** und **Auf Zeichnung lokalisieren** (springt zurück zum Balloon auf dem PDF).
  - **Schutz vor doppelten IDs**: Kollidieren eingefügte oder bearbeitete IDs mit bestehenden Anmerkungen, fordert Q-One Sie auf, zwischen **Eingabe ablehnen** oder **Automatisch umbenennen** zu eindeutigen IDs zu wählen.

---

## 4. Annotsets auswählen, sperren und über Zeichnungsversionen kopieren

### Als Ausgewählt markieren

Jede Zeichnungsversion kann ein **Ausgewählt**-Annotset besitzen (gekennzeichnet mit einem **Ausgewählt**-Badge), das den offiziellen Anmerkungssatz dieser Zeichnungsversion darstellt. Öffnen Sie das `⋯`-Menü des Annotsets und klicken Sie auf **Als Ausgewählt markieren**.

### Annotset sperren

Klicken Sie auf **Sperren** (oder **Annotset sperren** im `⋯`-Menü), um ein Annotset dauerhaft einzufrieren:

- Gesperrte Annotsets zeigen ein Banner **Gesperrt (Schreibgeschützt)** und können weder bearbeitet noch gelöscht werden.
- **Warum sperren?** Sowohl **Messtechnik-Designs (MTD)** als auch **Messdatensätze** binden sich ausschließlich an **gesperrte Annotsets** und stellen so sicher, dass sich Messvorgaben und Balloon-IDs nach Beginn von Prüfung oder MSA niemals verschieben.
- **Später doch Änderungen nötig?** Klicken Sie bei einem gesperrten Annotset auf **Zum Bearbeiten duplizieren**, um eine bearbeitbare Kopie zu erstellen.

### Annotset in eine andere Zeichnungsversion kopieren

Wenn eine neue Zeichnungsrevision (`Rev B`) hochgeladen wird:

1. Öffnen Sie bei der vorherigen Zeichnungsversion (`Rev A`) das `⋯`-Menü des Quell-Annotsets und wählen Sie **Annotset kopieren**.
2. Wechseln Sie zur Ziel-Zeichnungsversion (`Rev B`) und klicken Sie auf **Einfügen** (oder `⋯` → **„<Name>“ einfügen**).
3. Verwenden Sie **Verschieben (`M`)**, um verlagerte Balloon-Positionen anzupassen, **Vergleichen (`L`)** für einen Side-by-Side-Diff im Git-Stil (`PDF synchronisieren` / `Freies PDF`, Filter `Alle` / `Änderungen`) sowie **Prüfen (`K`)**, um vor dem Sperren jedes Maß gegen den neuen PDF-Text zu verifizieren.

---

**Zurück**: [← Projekt & Teilebaum](./project.md) · **Weiter**: [Messtechnik-Design (MTD) →](./metrology.md)
