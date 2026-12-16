# Q-One Desktop — Projekt & Teilebaum

[← Zurück zur Q-One Dokumentation](../README.md)

Das Modul **Projekt** bildet die Grundlage jedes Q-One Desktop-Arbeitsbereichs. Es verwaltet Ihr `.qone`-Projektarchiv, Sicherheit und Sperrmechanismen sowie den **Teilebaum (Baugruppen-Stückliste / BOM)**, der Teile und ihre 2D-Konstruktionszeichnungen strukturiert.

---

## 1. Struktur & Persistenz von `.qone`-Projektdateien

Jedes Q-One-Projekt wird als einzelne, portable **`.qone`**-Datei gespeichert – ein eigenständiges ZIP-Archiv, das Ihre technischen Metadaten zusammen mit allen angehängten Zeichnungen und Abbildungen bündelt.

### Inhalt eines `.qone`-Archivs

| Eintrag | Inhalt |
| --- | --- |
| `project.json` | Strukturierte Projektmetadaten: `parts`, `drawings`, `dimensions`, `pointGroups`, `measurements`, `metrologyDesigns`, `assets` und `workspaceState` (damit beim erneuten Öffnen das aktive Modul, Teil, die Zeichnung, der Zoom und die Scroll-Position wiederhergestellt werden). |
| `drawings/` | Eingebettete PDF-Konstruktionszeichnungen, die Teilen zugeordnet sind. |
| `assets/` | Eingebettete Bild-Assets (`PNG`, `JPEG`, `WebP`, `GIF`), die in Abbildungen des Messtechnik-Designs (MTD) importiert oder eingefügt wurden. |

### Speichern & Echtzeit-Autosave

- **Atomare Schreibvorgänge**: Beim Speichern wird zunächst in eine temporäre Datei geschrieben und anschließend das Ziel-`.qone`-Archiv atomar ersetzt, sodass ein Absturz oder Stromausfall eine vorhandene Datei nicht beschädigen kann.
- **Echtzeit-Autosave**: Standardmäßig aktiviert unter **Datei > Einstellungen… > Speichern**. Wenn für eine bereits gespeicherte `.qone`-Datei aktiviert, werden Änderungen automatisch in Echtzeit gespeichert.
- **Erstmaliges Speichern**: Brandneue, noch ungespeicherte Projekte erfordern ein initiales **Datei > Speichern** (`⌘/Ctrl+S`) oder **Datei > Speichern unter…**, um einen `.qone`-Speicherpfad festzulegen.

### Single-Writer-Sperrschutz

Um stilles Überschreiben zu verhindern, wenn dieselbe `.qone`-Datei in zwei Q-One-Fenstern oder über einen synchronisierten Ordner geöffnet wird:

- Beim Öffnen einer `.qone`-Datei wird eine exklusive Sperre angefordert, die Benutzer, Computer, Prozess-ID und Zeitstempel erfasst.
- Hält ein anderer Prozess die Sperre, zeigt Q-One den Dialog **Projektdatei ist gesperrt** mit den Details des Sperrhalters an.
- Sie können abbrechen oder **Entsperren erzwingen & Öffnen** wählen, um die Sperre zu übernehmen (falls der vorherige Prozess noch läuft, wird sein nächster Speichervorgang blockiert und er muss **Speichern unter…** verwenden).

### Optionale Archivverschlüsselung

Sie können sensible `.qone`-Archive mit der Schlüsselableitung **Argon2id** und der authentifizierten Verschlüsselung **XChaCha20-Poly1305** passwortschützen:

1. Öffnen Sie **Datei > Projektpasswort…**.
2. Wählen Sie **Passwort festlegen**, **Passwort ändern** oder **Passwort entfernen**.
3. Verschlüsselte `.qone`-Dateien zeigen ein **Verschlüsselt**-Badge an und fragen bei jedem Öffnen nach dem Passwort.

### Lokale Einstellungen vs. Projektdaten

Q-One trennt **Benutzereinstellungen** strikt von **Projektdaten**:

- **Projektdaten (`.qone`)**: Teile, Zeichnungen, Anmerkungen, Messtechnik-Designs, Messdatensätze und Ansichtsstatus des Arbeitsbereichs.
- **Benutzereinstellungen (`~/.config/qone/settings.json`)**: Sprache der Benutzeroberfläche (`Auto` oder explizites Gebietsschema), Autosave-Schalter, Sortiermodus der Zeichnungsliste, PDF-Anzeigevorgaben (Hell/Dunkel-Design, Linienstärke, hoher Kontrast, Rasterüberlagerung), UI-Zoom (`50%–200%`, `⌘/Ctrl + / - / 0`), MCP-Server-Konfiguration und Update-Kanal (`Stable` vs. `Pre-release`).

### Öffnen & Remote-Zusammenarbeit

- **Lokales Projekt öffnen**: Verwenden Sie **Datei > Projekt öffnen…** oder ziehen Sie eine `.qone`-Datei per Drag-and-Drop direkt in das Q-One-Fenster.
- **Remote-Server-Projekte**: Verwenden Sie **Datei > Q-One Server-Manager**, um sich über Ende-zu-Ende-verschlüsselten (`E2EE`) Transport mit einem selbstgehosteten **Q-One Server** zu verbinden, mit Teammitgliedern bei teilebasierter Zugriffssteuerung zusammenzuarbeiten und optional **Offline-`.qone`**-Kopien zu exportieren.

---

## 2. Teilebaum (Baugruppen-Stückliste / BOM)

Auf der **Projekt**-Arbeitsfläche können Sie eine visuelle **Baugruppen-Stücklisten-Hierarchie (BOM)** aufbauen, in der jeder Knoten ein Teil oder eine Unterbaugruppe darstellt.

### Teile erstellen & bearbeiten

1. Klicken Sie in einem leeren Projekt auf **Erstes Teil hinzufügen** (oder in der oberen Symbolleiste auf **Teil hinzufügen**).
2. **Direkt bearbeiten**: Doppelklicken Sie auf eine Teilekarte oder klicken Sie auf **Bearbeiten**, um Folgendes festzulegen:
   - **Teilebezeichnung** (z. B. `Metal C-Cover`)
   - **Teilenummer** (z. B. `M1292339`)
   - **Revision** (z. B. `Rev B`)
   - **Notizen** (Material-, Prozess-, Lieferantenhinweise)
   - **Zeichnungen**: Klicken Sie auf **PDF anhängen**, um eine oder mehrere 2D-PDF-Zeichnungen direkt an das Teil anzuhängen, auf **In Zeichnung öffnen**, um direkt zu einer Zeichnung zu springen, oder entfernen Sie eine Zeichnung.
3. Klicken Sie auf **Fertig**, um die Bearbeitung der Karte abzuschließen.

### Über- und Unterordnungen (Eltern-Kind-Hierarchien) aufbauen

Jede Teilekarte besitzt einen **linken Port** (Verbindung zum übergeordneten Teil) und einen **rechten Port** (Verbindung zu Unterteilen):

- **Unterteil anhängen**: Ziehen Sie eine Verbindungslinie vom **rechten Port** einer übergeordneten Karte auf eine andere Teilekarte, um das Ziel zu einem Unterteil zu machen.
- **Neu zuordnen oder zum Stammteil hochstufen**: Ziehen Sie den **linken Port** einer untergeordneten Karte auf eine andere übergeordnete Karte oder legen Sie ihn auf einer leeren Stelle der Arbeitsfläche ab, um die Verknüpfung zu lösen und das Teil zu einem **Stammteil** hochzustufen. Alternativ können Sie auf **Verknüpfung lösen** auf der Karte oder auf die Verbindungslinie klicken, um die Verbindung zu trennen.
- **Übergeordnetes Teil löschen**: Das Löschen eines Teils entfernt dieses Teil (sowie nach Bestätigung dessen angehängte Zeichnungen/Maße), während seine direkten Unterteile **getrennt und zu Stammteilen hochgestuft** werden – sie werden nicht gelöscht.

### Navigation auf der Arbeitsfläche

- Verwenden Sie die Steuerelemente unten rechts für **Verkleinern**, **Vergrößern** oder **Anpassen**, um den gesamten Stücklistenbaum in den Ansichtsbereich einzupassen.
- Ziehen Sie auf einer leeren Fläche der Arbeitsfläche, um bei großen Baugruppen zu schwenken.

### Teile aktivieren & Mehr-Fenster-Arbeitsabläufe

Module wie **Zeichnung**, **Anmerkungen**, **Messtechnik (MTD)** und **Messung** arbeiten jeweils mit dem aktuell **aktiven** Teil:

- **In diesem Fenster aktivieren**: Klicken Sie auf einer Teilekarte auf **Aktivieren**, um dieses Teil in den Modulen des Hauptfensters zu laden.
- **In neuem Fenster aktivieren / Teilefenster fokussieren**: Öffnen Sie über die Aktivierungsoptionen der Karte ein Teil in einem eigenen, unabhängigen Fenster, um mehrere Teile nebeneinander zu prüfen oder zu bearbeiten.
- **Abdockbare Module & Tabs**: Bei lokalen Projekten können Sie einzelne Module oder Tabs auch in separaten Fenstern öffnen (**In eigenem Fenster öffnen** / **Zurück ins Hauptfenster andocken**); alle Änderungen werden live mit dem Hauptprojektfenster synchronisiert.

---

**Weiter**: [Zeichnung & Anmerkungen →](./drawing.md)
