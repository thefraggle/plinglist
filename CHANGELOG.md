# Changelog

All notable changes to **Plinglist** are documented in this file.

## [0.2.6] - 2027-01-02

### Deutsch
- Zuverlässige Synchronisation für Gäste in geteilten Listen: Beitritte über einen Einladungslink halten geteilte Einkaufs- und Standardlisten sauber von eigenen Listen getrennt, sodass neue Aufgaben, Bearbeitungen und Erledigungen sofort in beide Richtungen übertragen werden.

### English
- Reliable bidirectional sync for guests in shared lists: joining via an invite link keeps shared grocery and default lists cleanly separated from your own lists, so new tasks, edits, and completions sync smoothly in both directions.

## [0.2.5] - 2026-12-29

### Deutsch
- Zuverlässigere Papierkorb-Bereinigung bei der Synchronisation: Automatisch bereinigte Papierkorb-Einträge werden auch bei abweichenden Geräteuhren zuverlässig auf alle gekoppelten Geräte übertragen.

### English
- More reliable trash cleanup across synced devices: automatically scrubbed expired trash items now propagate reliably to all paired devices even when device clocks differ.

## [0.2.4] - 2026-12-28

### Deutsch
- Sauberes Schließen der Drei-Spalten-Detailansicht auf großen Bildschirmen ohne kurzes Nachblenden beim Zuklappen.

### English
- Clean instant closing of the three-column detail view on wide screens without a brief modal flash.

## [0.2.3] - 2026-12-28

### Deutsch
- Stabilere Drei-Spalten-Ansicht auf großen Bildschirmen: Aufgaben wechseln nahtlos im Seitenpanel, ein zweiter Klick schließt die Details sauber, und Tastaturkürzel bleiben aktiv.
- Korrigierte einzeilige Darstellung der Aufgabenzeilen in Mein Tag sowie sichtbarer Erledigt-Kreis direkt in den Aufgabendetails.

### English
- Smoother three-column layout on wide screens: switch tasks seamlessly in the side panel, click the active task again to close details cleanly, and keep keyboard shortcuts active.
- Fixed single-line task row alignment in My Day and visible completion circle inside task details.

## [0.2.2] - 2026-12-28

### Deutsch
- Drei-Spalten-Ansicht auf großen Bildschirmen: Aufgabendetails öffnen sich direkt neben der Liste und speichern Änderungen beim Aufgabenwechsel automatisch.
- Klarere Vorschläge in Mein Tag: Überfällige und heute fällige Aufgaben werden sofort als Zähler angezeigt und lassen sich gesammelt übernehmen.
- Direktes Abhaken in den Details und mehrzeiliges Einfügen von Teilschritten.

### English
- Three-column layout on wide screens: task details open right next to your list and save changes automatically as you switch between tasks.
- Clearer suggestions in My Day: overdue and due-today tasks are highlighted with instant counts and one-tap bulk add.
- Check off tasks directly inside task details and paste multi-line checklists as subtasks at once.

## [0.2.1] - 2026-12-23

### Deutsch
- Zuverlässigere Synchronisation und Datenschutzpflege: Strengere Zeitstempel-Prüfung, geschützte Workspace-Löschung bei fehlender Verbindung und automatische Server-Bereinigung abgelaufener Papierkorb- und Sicherungsdaten.
- Schnellere Desktop-Spracherkennung beim Start sowie klarere Hinweise in den App-Einstellungen.

### English
- More reliable sync and privacy cleanup: stricter timestamp validation, safer workspace reset when offline, and automatic server-side cleanup of expired trash and backup data.
- Faster desktop language detection on startup and clearer app settings labels.

## [0.2.0] - 2026-12-22

### Deutsch
- Eigene Wiederholungs-Intervalle (z. B. alle 2 Wochen oder alle 3 Monate) inklusive Erhalt beim Microsoft-To-Do- & Wunderlist-Import.
- Wischgesten mit Symbol-Badges (rechts = Mein Tag / Morgen, links = Papierkorb mit Rückgängig) sowie langes Gedrückthalten für Mehrfachauswahl.
- Schnelleingabe erkennt Kurzdaten (`15.01.`) und Uhrzeiten (`morgen 09:00`); aktualisierte In-App-Hilfe in 22 Sprachen.

### English
- Custom repeat intervals (e.g. every 2 weeks or every 3 months), preserved during Microsoft To Do & Wunderlist JSON imports.
- Touch swipe gestures with live icon badges (right = My Day / tomorrow, left = Trash with undo) plus long-press multi-select.
- Quick-add now parses short dates (`15.01.`, `jan 15`) and reminder times (`tomorrow 09:00`); updated in-app Help in 22 languages.

## [0.1.65] - 2026-12-22

### Deutsch
- Sichereres Rückgängigmachen nach dem Abhaken: Setzt den Abschlussverlauf beim ersten Erledigen sauber zurück und fängt zwischenzeitlich gelöschte oder schreibgeschützte Aufgaben ohne Fehler ab.
- Robusterer Microsoft-To-Do-Import: Ungültige numerische HTML-Entities in Notizen brechen den Import nicht mehr ab, sondern bleiben unverändert erhalten.

### English
- Safer completion undo: cleanly resets completion history on first-time completions and safely ignores tasks deleted or made read-only during the undo window.
- More resilient Microsoft To Do import: out-of-range numeric HTML entities in notes no longer abort the import and are preserved as-is.

## [0.1.64] - 2026-12-17

### Deutsch
- Ruhigerer Start und flüssigeres Scrollen: Kein unnötiges Neuladen beim Start und geschütztes Scrollen in der Seitenleiste.
- Feinschliff bei Darstellung und Fenstern: Monochrome Symbole für Erinnerungen und Notizen, feststehende Dialog-Köpfe, größere Tipflächen sowie sofortige Darstellung nach Desktop-Bereichswechseln.
- Aktualisierte randlose Systemleisten-Integration für moderne Geräte.

### English
- Smoother startup and scrolling: eliminates unnecessary reload flashes on launch and keeps sidebar scrolling responsive.
- UI and window polish: monochrome reminder and note icons, sticky dialog headers, larger touch targets, and instant rendering after switching desktop spaces.
- Updated edge-to-edge system bar handling for modern devices.

## [0.1.63] - 2026-12-16

### Deutsch
- Zuverlässigerer Sync für große Sammlungen: Auch Workspaces mit über 1.000 Listen werden vollständig synchronisiert, ohne dass Einträge übersprungen werden.
- Ruhigere Vorschläge: Auto-Vorschläge beim Anlegen lassen sich per X dauerhaft ausblenden, und Vorschläge für heute klappen beim Klick daneben automatisch zu.
- Bessere App-Optimierung und Speicherpflege für geringeren Ressourcenverbrauch.

### English
- More reliable sync for large workspaces: workspaces with over 1,000 lists now sync completely without skipping items.
- Cleaner suggestions: quick-add suggestions can be dismissed permanently, and today's suggestions collapse automatically when clicking outside.
- Improved app optimization and memory cleanup for lower resource usage.

## [0.1.62] - 2026-12-14

### Deutsch
- Klarere Navigation: Vollwertige Seitenleisten-Taste oben links, eigenständiges Listen-Symbol unten, fest verankerte Kopf- und Fußzeile in der Seitenleiste sowie Wischgeste vom linken Rand.
- Sauberere Rückgängig-Hinweise: Neue Meldungen ersetzen die vorherige ohne Stapeln; direktes Ent-Haken räumt neu erzeugte Wiederholungen sauber auf.
- Schneller Geräte koppeln: Teilen und Koppeln ist in allen Ansichten erreichbar, ergänzt durch einen dezenten Hinweis nach der ersten Aufgabe.

### English
- Clearer navigation: full sidebar toggle button at top left, distinct checklist tab icon, sticky sidebar header and footer, and left-edge swipe to open.
- Cleaner undo toasts: status and undo messages replace the previous one without stacking, and unchecking a recurring task cleans up the newly spawned occurrence.
- Faster device pairing: Share and Pair Devices is now accessible from every view, with a subtle pairing prompt after your first created task.

## [0.1.61] - 2026-12-14

### Deutsch
- Zuverlässigerer Sync: Automatische Paketaufteilung für große Workspaces sowie klare Fehlermeldungen bei Netzwerk- oder Gerätelimits.
- Bessere Bedienung: Rückgängig-Funktion direkt nach dem Abhaken (inklusive Strg/Cmd+Z), verlustfreie Detail-Aktionen und klickbare Links im Detailfenster.
- Präziserer Import: Unterstützung weiterer Wiederholungsmuster, Standardlisten-Zuordnung und Bereinigung von HTML-Notizen sowie flüssigeres Laden großer Exportdateien.

### English
- More reliable sync: automatic batch chunking for large workspaces and clear error feedback on network issues or device limits.
- Improved usability: instant undo after completing tasks (including Ctrl/Cmd+Z), safe detail-modal toggles, and clickable links in task details.
- Smarter imports: support for additional recurrence patterns, default list mapping, HTML note cleanup, and smoother handling of large export files.

## [0.1.60] - 2026-12-11

### Deutsch
- Sichere Geräte-Kopplung mit Rollback bei fehlgeschlagenem Sync sowie saubere Workspace-Trennung beim Sync-Key-Wechsel.
- Verbesserte Bedienung: IME-Schutz, Touch-freundliche Quick-Add-Vorschläge, Roving-Tabindex und Back-Navigation.
- Server- & Importer-Härtung: strikte Sync- und Webhook-Prüfung, 14-Feld-Snapshot-Restore sowie UTC-Reminder-Import.

### English
- Safer device pairing with state rollback on failed sync and clean workspace isolation when switching Sync Keys.
- Improved input and accessibility: IME guards, touch-friendly quick-add chips, roving tabindex, and back navigation.
- Server and importer hardening: strict sync and webhook validation, 14-field snapshot restore, and UTC reminder import.

## [0.1.59] - 2026-12-10

### Deutsch
- Listen-Ordner in der Seitenleiste zeigen statt „Details“ wieder direkt den Ordnernamen und drehen den Ordner-Pfeil beim Auf- und Zuklappen korrekt.

### English
- Sidebar list folders now display the folder name directly instead of a fallback "Details" label and rotate the folder chevron properly when toggled.

## [0.1.58] - 2026-12-10

### Deutsch
- Microsoft-Store-Link für Windows (`9PMXSLWXSQ8J`) und zusammengefasster Apple-App-Store-Link (`iOS, iPadOS & macOS`) jetzt direkt in Einstellungen → Über, Hilfe & Schnellstart sowie Teilen & Geräte koppeln verlinkt.
- Direkt-Link zum Plinglist-Guide in Einstellungen → Über und Hilfe & Schnellstart ergänzt; Hilfetext zum Gerätekoppeln um alle unterstützten Plattformen erweitert.

### English
- Linked the Windows Microsoft Store release (`9PMXSLWXSQ8J`) and unified the Apple App Store link (`iOS, iPadOS & macOS`) across Settings → About, Help & Quickstart, and Share & Pair Devices.
- Added direct Guide links in Settings → About and Help & Quickstart, and updated the pairing help copy to list all supported platforms.

## [0.1.57] - 2026-12-09

### Deutsch
- Häufige Aufgaben und Einkäufe (z. B. Milch) erscheinen beim Tippen oder Antippen der Eingabezeile als 1-Klick-Vorschläge, reaktivieren bestehende Einträge ohne Duplikat-Chaos und warnen vor bereits offenen Punkten.
- Globale, umlauttolerante Multi-Wort-Suche über alle Listen, Notizen, Teilschritte und den Papierkorb.
- Ordner bleiben eingeklappt, lassen sich komplett umbenennen, geteilte Listen lokal einordnen, und Serienaufgaben übernehmen Teilschritte, Zuweisungen und Erinnerungen.

### English
- Frequent items and groceries (like milk) appear as 1-tap suggestions in quick-add, reopen existing items without duplicate clutter, and flag already open entries.
- Global accent-tolerant multi-word search across all lists, notes, subtasks, and trash.
- List folders stay collapsed, can be renamed in one step, shared lists can be organized into local folders, and recurring tasks preserve steps, assignees, and reminders.

## [0.1.56] - 2026-12-09

### Deutsch
- Microsoft-To-Do-JSON-Import übernimmt nun auch aktive Erinnerungen (`reminderDateTime`, sofern `isReminderOn` nicht deaktiviert ist).
- Importer-Hilfe um Hinweise zur lokalen Verarbeitung ohne Microsoft-Login sowie zu „Mein Tag“ und geteilten Listen ergänzt.

### English
- Microsoft To Do JSON import now also preserves active reminders (`reminderDateTime`, unless `isReminderOn` is false).
- Updated in-app importer help with notes on local processing without Microsoft sign-in, My Day, and re-sharing imported lists.

## [0.1.55] - 2026-12-08

### Deutsch
- Read-Only-Freigaben geteilter Listen bleiben erhalten, auch wenn ein eingeladener Bearbeiter die Liste umbenennt.
- Monatliche und jährliche Wiederholungen am Monatsende (z. B. am 31. oder 29. Februar) werden sauber auf das Monatsende angepasst, statt einen Monat zu überspringen.
- Ungültig kodierte Einladungs-URLs werden sauber mit HTTP `400` abgewiesen.

### English
- Read-only share links on shared lists now remain intact when an invited editor renames the list.
- Monthly and yearly recurring tasks scheduled at month-end (such as the 31st or Feb 29) now clamp to the last day of the target month instead of skipping a month.
- Malformed percent-encoded invite URLs are now cleanly rejected with HTTP `400`.

## [0.1.54] - 2026-12-07

### Deutsch
- Kopfzeile bleibt auf schmalen Displays auch bei aktivem Bereichsfilter einzeilig und das Aktionssymbol gut lesbar.
- Schnellstart-Hilfe um das `/Listenname`-Kürzel für die Schnelleingabe ergänzt.
- Einheitliche, cookie-freie App-Diagnosedaten und aktualisierte Datenschutzhinweise.

### English
- Kept the compact header on narrow screens single-row with clear icon contrast when a folder filter is active.
- Added the `/list` quick-add shortcut tip to the built-in help across all languages.
- Unified cookie-free app diagnostics and updated the in-app privacy notice.

## [0.1.53] - 2026-12-07

### Deutsch
- Schlankere Ansicht auf kleinen Displays: Die Eingabeleiste für neue Aufgaben startet einzeilig und klappt erst bei Fokus oder Eingabe auf, und sekundäre Kopfzeilen-Aktionen (Sortierung, Bereichsfilter, Kopieren, Mehrfachauswahl) sind im `⋯`-Menü gebündelt.
- Benachrichtigungen zeigen im System-Tray nun das Plinglist-Häkchen statt des Standard-Info-Symbols.

### English
- Cleaner compact layout: quick-add stays single-line until focused or typed into, and secondary header actions (sort, folder focus, copy checklist, batch select) are grouped behind a `⋯` menu.
- Reminder notifications now display the Plinglist checkmark icon in the system tray instead of the generic info icon.

## [0.1.52] - 2026-12-07

### Deutsch
- Datums- und Erinnerungsfelder in den Aufgabendetails bleiben jetzt sauber innerhalb ihrer Spalten und überlappen weder benachbarte Felder noch den Dialogrand.

### English
- Date and reminder fields in task details now stay cleanly within their columns without overlapping adjacent inputs or overflowing the dialog edge.

## [0.1.51] - 2026-12-06

### Deutsch
- Listen-Auswahl und Aktionsleiste beim schnellen Hinzufügen auf schmalen Displays (Android, iOS, Web & kompakte Desktop-Fenster) brechen jetzt sauber um, ohne dass der „Hinzufügen“-Button über den Rand ragt oder die Listen-Auswahl zusammengestaucht wird.
- Windows-App-Icons und Microsoft-Store-Kacheln (`MSIX`) durch die regulären Plinglist-Icons inklusive aller erforderlichen Kachelgrößen ersetzt.

### English
- Fixed quick-add controls and list picker layout on narrow viewports (Android, iOS, web, and compact desktop windows) so the Add button no longer overflows and the list selector stays readable.
- Replaced placeholder Windows app icons and generated full Microsoft Store MSIX tile assets from the official Plinglist icon.

## [0.1.50] - 2026-12-04

### Deutsch
- Mehrfachauswahl für Aufgaben: mehrere Einträge gleichzeitig erledigen, zu „Mein Tag“ hinzufügen, in eine andere Liste verschieben oder löschen.
- Direkte Listenzuordnung schon beim Erstellen einer Aufgabe per `/Listenname` oder Listen-Auswahl in der Eingabeleiste, plus Unterstützung für das Teilen-Menü.
- Direkter „Rückgängig“-Hinweis nach dem Löschen von Aufgaben, verbesserte Zurück-Navigation und Escape-Kürzel zum Beenden der Mehrfachauswahl.

### English
- Batch task selection: complete, add to My Day, move to another list, or delete multiple tasks at once.
- Direct list targeting while adding tasks via `/listname` or the quick-add list picker, plus share-menu support to capture links and text directly.
- Instant Undo toast after deleting tasks, refined back navigation, and Escape shortcut to exit batch selection cleanly.

## [0.1.49] - 2026-12-03

### Deutsch
- Schnelleingabe erkennt Fälligkeitsdaten am Ende der Eingabe automatisch (z. B. heute, morgen, übermorgen, nächste Woche oder JJJJ-MM-TT).
- Erweiterte Deep-Links füllen Titel, Fälligkeit und Wichtig-Status beim schnellen Hinzufügen automatisch vor.
- Sauberes Layout im Aufgabendetails-Fenster ohne Überlappungen oder abgeschnittene Datumsfelder auf schmalen Bildschirmen.

### English
- Quick-add now automatically detects trailing due dates (today, tomorrow, overmorrow, next week, or YYYY-MM-DD).
- Extended deep links prefill task title, due date, and starred status when opening quick-add.
- Fixed task details modal layout so date and reminder fields never overlap or clip on narrow screens.

## [0.1.48] - 2026-12-02

### Deutsch
- Ansicht „Alle“ gruppiert Aufgaben übersichtlich nach Listen, und jede Liste lässt sich per Klick als Text-Checkliste kopieren.
- Listenauswahl in den Aufgabendetails nach Ordnern gruppiert, noch zuverlässigere Synchronisation bei parallelen Änderungen sowie Snooze-Schnellwahl (+1 Std., Morgen 09:00) bei Erinnerungen.
- Schnellaktionen für „Neue Aufgabe“ und „Suche“ über das App-Symbol sowie Stabilitätsverbesserungen beim Wechsel zwischen Papierkorb und Listenansichten.

### English
- All view groups tasks clearly by list, and any list can be copied as a plain-text checklist in one click.
- Folder-grouped list picker in task details, even more reliable sync during simultaneous edits, and quick reminder snooze (+1h, Tomorrow 09:00).
- Home-screen quick actions for New task and Search, plus stability improvements when switching between Trash and task views.

## [0.1.46] - 2026-12-02

### Deutsch
- Überarbeitete Aufgabendetails mit klarer Kopfzeile, eindeutigem Wichtig-Button und kompakten #Tag-Pills in der Aufgabenliste.
- Flüssigere Zurück-Navigation über Suche und Unteransichten sowie direkte Optionen zum Empfehlen, Bewerten und Feedback-Senden unter „Über“.
- Gruppierte Zeitabschnitte in „Geplant“, mehrzeiliges Einfügen und 1-Klick-Export als JSON- oder CSV-Backup.

### English
- Refined task details with a clear header, unambiguous Starred toggle, and compact inline #tag pills in task lists.
- Smoother Back navigation across search and sub-views, plus quick Share, Rate, and Feedback actions in About.
- Grouped time sections in Planned, multi-line checklist paste, and 1-click local JSON & CSV backup export.

## [0.1.45] - 2026-12-01

### Deutsch
- „Geplant“ zeigt Aufgabenanzahlen je Zeitraum in der Filterleiste und gruppiert alle geplanten Aufgaben nach Überfällig, Heute, Morgen, Diese Woche und Später.
- Teilaufgaben direkt umbenennen, mehrzeilige Checklisten per Einfügen als Einzelaufgaben anlegen, @Name direkt in der Schnelleingabe zuweisen und Tastenkürzel (n, 1–5, ?) nutzen.
- 1-Klick-Export als lokales JSON- oder CSV-Backup in den Einstellungen.

### English
- Planned view shows task counts on each filter chip and groups tasks under Overdue, Today, Tomorrow, This week, and Later.
- Rename steps inline, paste multi-line checklists into quick-add as individual tasks, assign @name inline, and use keyboard shortcuts (n, 1–5, ?).
- 1-click local JSON & CSV backup export in Settings.

## [0.1.44] - 2026-12-01

### Deutsch
- Die Filterleiste unter „Geplant“ zeigt jetzt direkt die Aufgabenanzahl je Zeitraum (Überfällig, Heute, Morgen, Diese Woche, Später), damit volle Tage sofort erkennbar sind.
- Symmetrischer quadratischer „+“-Button in „Vorschläge für heute“ für eine saubere Ausrichtung mit der Aufgabenliste.

### English
- Filter chips in the Planned view now show task counts per time window (Overdue, Today, Tomorrow, This week, Later) so busy days stand out at a glance.
- Symmetrical square "+" button in "Suggestions for today" aligned cleanly with the main task list.

## [0.1.43] - 2026-12-01

### Deutsch
- Plinglist spricht jetzt 22 Sprachen – darunter Spanisch, Portugiesisch, Französisch, Italienisch, Niederländisch, Polnisch, Schwedisch, Japanisch, Koreanisch und mehr, passend zur Gerätesprache oder frei wählbar in den Einstellungen.
- Unangetastete Standardlisten und Beispielaufgaben wechseln bei einer Sprachumstellung automatisch mit; Importe erkennen anderssprachige CSV-Spalten und nicht-lateinische Listennamen.

### English
- Plinglist now supports 22 languages including Spanish, Portuguese, French, Italian, Dutch, Polish, Swedish, Japanese, Korean, and more — matching your device automatically or selectable in Settings.
- Untouched default lists and starter tasks translate automatically when switching languages, and imports recognize localized CSV headers and non-Latin list names.

## [0.1.42] - 2026-12-01

### Deutsch
- Echtzeit-Synchronisation für geteilte Listen und gekoppelte Geräte: Neue, geänderte oder abgehakte Aufgaben erscheinen jetzt direkt innerhalb weniger Augenblicke auf allen aktiven Geräten.
- Sparsamer Hintergrundbetrieb mit automatischer Wiederverbindung nach Funklöchern oder Gerätewechsel.

### English
- Real-time synchronization for shared lists and paired devices: new, edited, or checked-off tasks now appear within moments across all active devices.
- Battery-friendly background pause with automatic catch-up sync after offline periods or switching apps.

## [0.1.41] - 2026-11-30

### Deutsch
- Beim allerersten Start ohne bestehende Aufgaben erscheinen zwei Starter-Aufgaben zum Ausprobieren des Pling-Sounds und mit Link zur Projektseite.
- Web-Links in Aufgabentiteln oder Notizen sind jetzt direkt in der Listenansicht anklickbar.
- Überarbeiteter „Über“-Text passend zur Produktbeschreibung sowie direkte Links zur Website in „Über“ und „Hilfe“.

### English
- Opening the app for the very first time now includes two starter tasks to try the Pling sound and visit the website.
- Web links inside task titles or notes are now directly clickable from the list view.
- Refined "About" description and direct website links added to both the About tab and Help dialog.

## [0.1.40] - 2026-11-30

### Deutsch
- Abgehakte Aufgaben in eigenen Listen bleiben 1,5 Sekunden an Ort und Stelle sichtbar, bevor sie in „Erledigt“ verschoben werden.
- Aufgeräumter „Über“-Reiter in den Einstellungen mit kurzer App-Vorstellung sowie direktem Link zu Goork, Impressum und Datenschutz.

### English
- Checked-off tasks in personal lists stay in place for 1.5 seconds before moving to Completed, making accidental taps easy to undo.
- Refined "About" tab in Settings with a concise app overview and direct links to Goork, Imprint, and Privacy.

## [0.1.39] - 2026-11-30

### Deutsch
- Eigener „Über“-Reiter in den Einstellungen für Versionshinweise, Hilfe, Impressum, Datenschutz und GitHub-Link.
- Klareres „×“-Symbol oben rechts statt „Schließen“ und stets sichtbarer „Speichern“-Button am unteren Rand der Einstellungen.

### English
- Dedicated "About" tab in Settings for version info, Help, Imprint, Privacy, and GitHub link.
- Clearer "×" close icon at the top right and a sticky "Save" footer bar so saving is always visible without scrolling.

## [0.1.38] - 2026-11-30

### Deutsch
- Einstellbares Design (System, Hell, Dunkel und reines OLED-Schwarz) inklusive automatischer Anpassung der Statusleisten-Farbe.
- Aufgeräumte Einstellungen mit stabiler Höhe beim Tab-Wechsel, zweispaltigem Sprach-/Design-Kopf sowie klaren Symbolen in der Seitenleiste.
- Präzisere Bezeichnungen („Liste & Ordner bearbeiten“) und Hilfe-Hinweise für Ordner-Fokus und Listen-Ordner.

### English
- Configurable theme selector in Settings (System, Light, Dark, and pure OLED Black) with automatic `theme-color` updates.
- Cleaner Settings dialog with stable height across tabs, a two-column Language & Theme header, a unified footer bar, and clear icons for Settings and Help in the sidebar footer.
- Clearer labels ("Edit list & folder") and sharper Quickstart instructions for the header folder-focus dropdown and assigning existing lists to folders.

## [0.1.37] - 2026-11-29

### Deutsch
- Geräte-lokaler Ordner-Fokus in „Mein Tag“ und anderen Übersichten: Sobald Listen in Ordner gruppiert sind, lässt sich z. B. im Büro nur ein Ordner („Nur: Arbeit“) anzeigen oder ein Bereich („Ohne: Privat“) ausblenden.
- Frisch abgehakte Einträge in geteilten Listen bleiben 15 Minuten sichtbar durchgestrichen, bevor sie in „Erledigt“ wandern; erledigte Aufgaben stehen nun chronologisch neueste zuerst mit kompakter Zeitangabe.

### English
- Per-device folder focus in My Day and smart views: once lists are grouped in folders, show only one folder ("Only: Work") or hide another ("Hide: Personal") during work hours.
- Freshly checked-off items in shared lists stay visible and crossed out for 15 minutes before moving into Completed; completed tasks now sort newest-first with a concise relative time label.

## [0.1.36] - 2026-11-28

### Deutsch
- Direkter Hinweis unter der Diagnose-Option in den Einstellungen ergänzt: Erklärt auf einen Blick, dass ausschließlich anonyme App-Starts und Funktionsaufrufe gezählt werden und niemals Aufgabentitel, Listen, Notizen oder Sync-Keys übertragen werden.
- Verbesserte Darstellung und zuverlässige Einpassung der Oberfläche über verschiedene Fenstergrößen und Geräte hinweg.

### English
- Added a clear one-line note right below the diagnostics toggle in Settings explaining that only anonymous app starts and feature actions are counted — never task titles, lists, notes, or Sync Keys.
- Improved layout scaling and reliable fit across different window sizes and devices.

## [0.1.35] - 2026-11-27

### Deutsch
- Fehler behoben, durch den neu angelegte Aufgaben in „Mein Tag“ und anderen Ansichten zwar im Zähler der Seitenleiste gezählt, aber in der Hauptansicht nicht sofort eingeblendet wurden.
- Direkt im Import-Dialog und in der Schnellstart-Hilfe ergänzt, wie Aufgaben aus Microsoft To Do als CSV- oder JSON-Datei exportiert werden.

### English
- Fixed an issue where newly added tasks incremented the sidebar counters in "My Day" and other views without immediately appearing in the main task list.
- Added a concise step-by-step hint inside the Import dialog and Quickstart guide on how to export tasks from Microsoft To Do as a CSV or JSON file.

## [0.1.34] - 2026-11-27

### Deutsch
- Direkter 6-Punkte-Griff (`⋮⋮`) an offenen Aufgaben und eigenen Listen zum einfachen Verschieben der Reihenfolge und Zuordnen in Ordner.
- Optimierte Darstellung der Kopfleiste auf schmalen Bildschirmen: Alle Aktions-Symbole und Schaltflächen bleiben bei kurzen wie langen Listennamen stets vollständig im sichtbaren Bereich.

### English
- Dedicated 6-dot drag handle (`⋮⋮`) on open tasks and custom lists for effortless reordering and folder grouping.
- Improved header layout on narrow screens so all action icons and controls stay completely visible with both short and long list names.

## [0.1.33] - 2026-11-27

### Deutsch
- Eigene Listen direkt beim Anlegen einem Ordner zuweisen (über das Ordner-Symbol neben dem Eingabefeld), ohne dass Listennamen mit Schrägstrich ungewollt geteilt werden.
- Eigene Listen frei per Ziehen oder Pfeil-Schaltflächen sortieren und in Ordner verschieben, schreibgeschützte Einladungslinks direkt im Teilen-Dialog aktivieren sowie größere, noch besser lesbare Schrift in allen Ansichten.

### English
- Assign custom lists to a folder right when creating them (via the folder button next to the input) while keeping slashes inside list names intact.
- Reorder custom lists and move them between folders via drag and drop or arrow buttons, enable read-only invite links directly in the Share dialog, and enjoy slightly larger, clearer typography across all views.

## [0.1.32] - 2026-11-27

### Deutsch
- Klarere Trennung von Suche und neuer Aufgabe: Die Suchleiste öffnet sich gezielt über das Lupen-Symbol oben rechts (oder Kurzbefehl), das Eingabefeld zeigt ein klares Plus-Symbol, und bei 0 Suchtreffern lässt sich der Suchtext mit einem Klick als neue Aufgabe übernehmen.

### English
- Clearer separation between search and adding tasks: Search now expands cleanly via the magnifying glass button at the top right (or shortcut), the task input shows a clear plus icon, and zero-result searches offer a 1-click option to add the text as a new task.

## [0.1.31] - 2026-11-27

### Deutsch
- Zuverlässigeres Koppeln mehrerer Geräte: Beim erneuten Koppeln oder Neustart auf einem weiteren Gerät wird automatisch der älteste Geräteplatz freigegeben, damit alle Listen und Aufgaben sofort wieder synchronisieren.

### English
- More reliable multi-device pairing: Pairing another device or restarting an already paired app automatically rotates the oldest device slot so all lists and tasks sync right away.

## [0.1.30] - 2026-11-26

### Deutsch
- Aktualisierte Hilfe & Schnellstart: Kompakte Übersicht zu #Tags, @Zuweisungen in geteilten Listen, Listen-Ordnern, Sortierung und dem 7-Tage-Papierkorb.
- Verbesserte Darstellung und Lesbarkeit aller Auswahlmenüs im hellen und dunklen Design.

### English
- Updated Help & Quickstart guide: Concise overview of #tags, @assignments in shared lists, list folders, sorting, and the 7-day trash.
- Improved appearance and readability of all selection menus in light and dark themes.

## [0.1.29] - 2026-11-26

### Deutsch
- Klarere Auswahlmenüs: Die Sortierung und alle Auswahllisten sind im hellen und dunklen Design optimal lesbar und zeigen einen sauberen, ruhigen Rahmen.
- Aktualisierte Datenschutz- und Rechtshinweise direkt in der App.

### English
- Clearer selection menus: Sorting and all dropdown menus stay crisp and easy to read in both light and dark themes with a clean, distraction-free border.
- Updated in-app privacy and legal disclosures.

## [0.1.28] - 2026-11-26

### Deutsch
- Zuverlässigere Erinnerungen: Erinnerungen melden sich pünktlich und jeweils nur einmal statt bei jedem erneuten Öffnen.
- Einfacheres Koppeln & klares Design: Eingefügte Koppel- und Einladungslinks werden direkt gekürzt, helle und dunkle Designs behalten optimalen Kontrast, und erledigte Momente zeigen einheitlich „Pling. Done.“.

### English
- More reliable reminders: Scheduled reminders notify on time and fire only once instead of repeating on reopen.
- Smoother pairing and clearer contrast: Pasted pairing and invite links extract the short key directly, light and dark themes keep crisp system-bar contrast, and "Pling. Done." now unifies confirmations and empty states.

## [0.1.27] - 2026-11-26

### Deutsch
- Bessere Übersicht bei Terminen: Filter für Überfällig, Heute, Morgen, Diese Woche und Später, rote Markierung überfälliger Aufgaben sowie Schnellauswahl für Datum und Erinnerung.
- Listen-Ordner, Listenduplikate, frei wählbare Sortierung (Fälligkeit, Wichtigkeit, A–Z oder manuell per Ziehen), klickbare #Tags, @Zuweisungen in geteilten Listen und 7-Tage-Papierkorb.

### English
- Clearer scheduling: Filters for Overdue, Today, Tomorrow, This week, and Later, red overdue dates, and quick date and reminder presets.
- List folders, list duplication, flexible sorting (due date, importance, A–Z, or drag reordering), clickable #tags, @assignments in shared lists, and a 7-day trash for accidental deletions.

## [0.1.26] - 2026-11-25

### Deutsch
- Überarbeitete Oberfläche: Klarere Suchleiste, kompaktes Fälligkeitsdatum-Feld, aufgeräumter Bereich für erledigte Aufgaben, einheitliche Stern-Symbole und mobilfreundliche Dialog-Ansichten.
- Direkteres Öffnen von Einladungs- und Kopplungslinks ohne störenden Zwischenhinweis.

### English
- Refined interface: Cleaner search bar, compact due-date chip, streamlined completed-tasks section, unified star icons, and mobile-friendly bottom-sheet dialogs.
- Cleaner opening of invite and pairing links without intrusive handoff banners.

## [0.1.25] - 2026-11-25

### Deutsch
- Anonyme Diagnosedaten und Datenschutzerklärungen vereinheitlicht (jederzeit in den Einstellungen deaktivierbar).
- Zuverlässigere Übermittlung anonymer Nutzungszähler bei Verbindung mit der offiziellen Cloud.

### English
- Unified anonymous diagnostics and updated privacy disclosures (always opt-out capable in Settings).
- More reliable delivery of anonymous usage counters when connected to the official cloud.

## [0.1.24] - 2026-11-25

### Deutsch
- Verbesserte Gesten-Steuerung: Geöffnete Ansichten und das Listenmenü lassen sich jetzt per Zurück-Wischgeste oder Wischen nach links schließen; auf der Hauptansicht beendet Zurück-Wischen die App sauber.
- Noch zuverlässigere Öffnung von Kopplungs- und Einladungslinks direkt in der App.

### English
- Improved gesture navigation: Open dialogs and the lists menu can now be dismissed with the back gesture or a left swipe, and the back gesture cleanly exits from the main view.
- Even more reliable handoff when opening pairing and invite links directly in the app.

## [0.1.23] - 2026-11-25

### Deutsch
- Sofortige Aktualisierung abgehakter Aufgaben auf allen gekoppelten Geräten ohne Neuladen.
- Zuverlässigere Übernahme beim Antippen von Kopplungslinks direkt in die App.
- Einheitlicher App-Seitentitel auch beim Öffnen von Kopplungs- und Einladungslinks.

### English
- Instant updates for completed tasks across all paired devices without needing to reload.
- More reliable handoff when tapping pairing links directly into the app.
- Consistent app page title when opening pairing and invite links.

## [0.1.22] - 2026-11-25

### Deutsch
- Zuverlässigere Synchronisation nach dem Koppeln: Neue Aufgaben von einem gekoppelten Gerät erscheinen jetzt auch beim Neuladen sofort auf allen verbundenen Geräten.
- Automatische Aktualisierung der App-Oberfläche beim Bereitstellen neuer Versionen, damit keine veralteten Zwischenspeicherstände aktiv bleiben.

### English
- More reliable sync after pairing: New tasks added on a paired device now appear reliably across all connected devices, including after a reload.
- Automatic refresh of cached app assets when new updates are released so older versions do not stay active.

## [0.1.21] - 2026-11-25

### Deutsch
- Zuverlässigere Geräte-Kopplung: Beim Verbinden über einen Sync-Link oder Sync-Key werden alle Listen und Aufgaben sofort vollständig geladen und direkt angezeigt.
- Verbesserte Link-Vorschau beim Teilen von Listen und Kopplungslinks.
- Schneller Wechsel aus geöffneten Web-Links direkt in die installierte App.

### English
- More reliable device pairing: Connecting via a sync link or Sync Key now immediately loads and displays all your lists and tasks.
- Improved link previews when sharing lists and pairing links.
- Quick handoff from shared web links directly into the installed app.

## [0.1.20] - 2026-11-25

### Added
- **Android Google Play Release & Store Automation (`capacitor.config.json`, `.github/workflows/build-android.yml`):** Added Capacitor 7 Android configuration (`allowMixedContent: false`), adaptive/legacy launcher icons, `minSdkVersion 26` / `targetSdkVersion 36`, automatic Google Play `versionCode` resolution, and automated AAB + listing + 18 graphics sync.
- **Universal Links (iOS/macOS), Android App Links & Dynamic Open Graph Previews (`server/src/index.ts`, `server/src/config.ts`, `app/index.html`, `app/src/web-app.ts`):** Added `/.well-known/apple-app-site-association`, `/.well-known/assetlinks.json` (with Play App Signing + upload SHA-256 fingerprints), `@capacitor/app@7` `getLaunchUrl()` cold-start handling, `#nativeAppHandoffBanner` (*Open in App*), `og-image.png` (`1200×630`), and dynamic Open Graph previews (`noindex, nofollow`) for `?join=` and `?pair=` URLs.
- **Automated `v*` Tag Store Builds:** Enabled `on: push: tags: ['v[0-9]*']` in both `build-ios-macos.yml` (`macos-15-intel`, auto build number) and `build-android.yml` (`auto` versionCode).

### Fixed
- **Clean Device Pairing Session Replacement (`app/src/store.ts`, `app/src/web-app.ts`):** Switching `syncKey` via `?pair=` now discards throwaway local session data cleanly, aborts stale in-flight sync responses from the previous `syncKey`, accepts `?pair=` URLs in `#joinSharedListForm`, and fixes the missing `isNativeShellOrigin` import in `web-app.ts`.

## [0.1.19] - 2026-11-25

### Added
- **iOS, macOS & Android App Support (`capacitor.config.json`, `.github/workflows/build-ios-macos.yml`, `.github/workflows/build-android.yml`, `app/src/config.ts`, `app/src/store.ts`, `app/src/web-app.ts`, `app/index.html`, `app/styles.css`):**
  - Added Capacitor 7 configuration (`de.goork.plinglist`, `webDir: app/dist`, iOS custom scheme `Plinglist`, Android `allowMixedContent: false`) and manual `workflow_dispatch` CI workflows for archiving/signing/uploading iOS, Mac Catalyst (`.pkg`), and Android (`.apk` & `.aab`) builds to App Store Connect / TestFlight and Google Play.
  - Added `isNativeShellOrigin()`, `getShareBaseOrigin()`, `extractSyncKeyFromInput()`, and `extractInviteTokenFromInput()` so native iOS, macOS, and Android (`https://localhost`) WebViews sync against the configured backend, emit clean `https://plinglist.app/?join=` / `?pair=` share links, accept pasted `?pair=` / `?join=` URLs directly in-app, and handle incoming `plinglist://` deep links.
  - Added `#joinSharedListForm` in `#shareDialog`, `apple-mobile-web-app-*` PWA meta tags in `app/index.html`, and `env(safe-area-inset-top)` padding on `.sidebar` / `.main-view`.

### Changed
- **Crisp Pure-Sine "Pling" Audio (`app/src/audio.ts`, `app/src/web-app.ts`, `app/sw.js`):** Aligned the app completion chime (`880 Hz -> 1318.51 Hz` pure sine without triangle harmonics) and `pling.wav` overlay with the landing-page sound signature, and bumped Service Worker cache to `plinglist-app-v16`.

## [0.1.18] - 2026-11-24

### Security
- **Cross-Workspace Task Ownership & Isolated Imports (`server/src/sqlite-repo.ts`, `server/src/sync-engine.ts`, `app/src/store.ts`):** Blocked cross-workspace `tasks.id` hijacking/moves unless the caller is authorized for both source and target list, and namespaced deterministic Wunderlist/MS To Do importer IDs per workspace suffix while staying idempotent within the same workspace.
- **High-Entropy Capability Tokens (`app/src/store.ts`):** Upgraded `generateSyncKey()` (`pling-xxxxxx-xxxxxx-xxxxxx-xxxxxx`) and `createInviteToken()` (`inv-<24-hex>`) to 96-bit cryptographic entropy.
- **Fail-Closed Webhooks, Payload Validation, Rate Limiting & Security Headers (`server/src/index.ts`, `server/.env.example`):** Required non-empty `CLOUD_WEBHOOK_SECRET` with `crypto.timingSafeEqual`, validated `POST/DELETE /api/v1/sync` runtime payload schemas/bounds, added per-IP rate limiting for `/api/v1/sync` and `/api/v1/invites/*`, and enforced `Referrer-Policy: no-referrer`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, and `Content-Security-Policy` headers.
- **`localStorage` Quota Resilience (`app/src/store.ts`):** Wrapped `localStorage.setItem` in `persist()` with error capture (`lastStorageError`) so `QuotaExceededError` or private browsing blocks do not crash in-memory updates.

## [0.1.17] - 2026-11-24

### Changed
- **Single-Line Sidebar Footer (`app/index.html`, `app/styles.css`, `app/sw.js`):** Removed the redundant GitHub icon from `.sidebar-legal-row` (GitHub remains linked in *Settings* and *Imprint*) and set `flex-wrap: nowrap` / `white-space: nowrap` so `© 2026 Goork · Impressum · Datenschutz` stays cleanly on one line. Bumped Service Worker cache to `plinglist-app-v15`.

## [0.1.16] - 2026-11-24

### Added
- **Complete Anonymous Diagnostic Funnel (`app/src/web-app.ts`, `app/sw.js`):** Added anonymous `trackDiagnostic()` counters (`task_created`, `list_created`, `list_shared` on native Share API, `list_joined`, and `device_paired` on manual Sync-Key change) strictly on `plinglist.app` when telemetry opt-out is not active. Bumped Service Worker cache to `plinglist-app-v14`.

## [0.1.15] - 2026-11-24

### Changed
- **Sidebar Footer & Inline Link Refinement (`app/index.html`, `app/styles.css`, `app/sw.js`):** Removed permanent underlines from `.sidebar-legal-row` (`.sidebar-legal-link`), linked `Goork` to `https://goork.de`, added a compact GitHub SVG icon link (`.sidebar-legal-icon`), and kept `.link-inline` strictly inline so imprint contact lines preserve natural line spacing. Bumped Service Worker cache to `plinglist-app-v13`.

## [0.1.14] - 2026-11-24

### Added
- **Live Search, URL State & List Selector (`packages/core/src/views.ts`, `app/index.html`, `app/src/web-app.ts`):** Added `filterTasksByQuery()` with a debounced search bar (`#taskSearchInput`, `?q=`), URL state persistence (`?view=`, `?list=`, `?legal=imprint|privacy`) with `popstate` support, and a list selector (`#detailListSelect`) inside `#taskDetailDialog`, plus list names, localized recurrences, and reminder indicators in `.task-meta`.
- **GDPR Cloud-Sync Toggle, Tombstone Scrubbing & Workspace Erasure (`app/src/store.ts`, `server/src/sync-engine.ts`, `server/src/sqlite-repo.ts`, `server/src/index.ts`):** Added `preferences.syncEnabled` (local-only mode), immediate personal content clearing on `deleteTask()` / `deleteList()`, `DELETE /api/v1/sync` (`deleteWorkspace` / `deleteCloudAndResetLocal()`), and expanded privacy disclosures (server logs, retention, Umami opt-out details, Art. 21 & supervisory authority rights).

### Changed
- **UI/UX, Accessibility & Performance Hardening (`app/styles.css`, `app/index.html`, `app/src/web-app.ts`, `app/sw.js`, `server/src/index.ts`):**
  - Switched light canvas to cool neutral `#f2f5f4` (synced with `manifest.webmanifest`), raised input border contrast (`--border-input`) and `--star-light` (`#b45309`) to WCAG AA, enforced 44px touch targets, added `data-loading` button spinners, and removed redundant `box-shadow` declarations on task rows/panels.
  - Added WAI-ARIA `role="tabpanel"` + arrow-key tablist navigation, `inert` + focus restoration for the mobile drawer, `aria-label`/`aria-pressed` on subtask controls, IME-safe `Enter` step creation (`!event.isComposing && event.keyCode !== 229`), and auto-save on `#taskDetailDialog` close.
  - Added delta-push tracking (`lastPushedHlc`), visibility-aware 15s background polling, locale-cached `applyTranslations()`, `<link rel="modulepreload">` tags, Service Worker `v12` (`ignoreSearch: true`), `Cache-Control` headers, true HTTP `404` responses, and toast feedback for clipboard fallbacks and invalid `?join=`/`?pair=` links.

## [0.1.13] - 2026-11-24

### Changed
- **Sidebar Footer & 2-Tab Legal Modal (`app/index.html`, `app/styles.css`, `app/src/i18n.ts`, `app/src/web-app.ts`, `app/sw.js`):** Refined the sidebar footer layout (`Einstellungen` / `Hilfe & Tour` + inline `Impressum` / `Datenschutz` links) and structured `#legalDialog` into two dedicated tabs.

## [0.1.12] - 2026-11-24

### Added
- **Help Modal, Imprint/Privacy Dialog & Opt-Out Diagnostics (`app/index.html`, `app/src/config.ts`, `app/src/store.ts`, `app/src/web-app.ts`, `app/src/i18n.ts`):** Added `#helpDialog`, `#legalDialog` (§ 5 DDG / § 18 Abs. 2 MStV & GDPR), and self-hosted Umami diagnostics strictly restricted to `plinglist.app` with an opt-out toggle in Settings (`isOfficialCloudOrigin`, permanently disabled when self-hosted).

## [0.1.11] - 2026-11-24

### Added
- **Readonly Sync Key Unlock & Guest Revocation Cleanup (`app/index.html`, `app/src/web-app.ts`, `app/src/store.ts`, `server/src/sync-engine.ts`, `server/src/sqlite-repo.ts`):** Protected `#settingsSyncKeyInput` as `readonly` with an explicit `#editSettingsSyncKeyBtn` unlock flow, and returned `revokedListIds` from sync so guests automatically remove unshared lists and their tasks.

## [0.1.10] - 2026-11-24

### Changed
- **Compact Tabbed Settings Modal (`app/index.html`, `app/styles.css`, `app/src/web-app.ts`):** Reorganized `#settingsDialog` into 3 compact no-scroll tabs (*General / Allgemein*, *Lists / Listen*, *Sync & Import*) with tighter checkbox spacing and smart error tab switching. Service Worker bumped to `plinglist-app-v8`.
- **50% Chime Volume (`app/src/audio.ts`, `app/src/web-app.ts`, `cloud/assets/audio/pling.wav`):** Lowered completion chime volume (`CHIME_MASTER_GAIN = 0.5`, halved `CC0_CHIME_NOTES` gains, and regenerated `pling.wav` at 50% amplitude) for a gentler feedback tone.

### Fixed
- **Legacy `api.plinglist.app` Server URL Migration (`app/src/store.ts`):** Automatically upgrades stored `https://api.plinglist.app` URLs to same-origin (`window.location.origin`) when running in a web browser context.

## [0.1.9] - 2026-11-24

### Added
- **Microsoft To Do Settings Parity & Preferences (`app/src/store.ts`, `app/index.html`, `app/src/web-app.ts`):** Added persistent `PlinglistPreferences` (`addNewTasksOnTop`, `moveStarredToTop`, `confirmBeforeDelete`, `autoAddDueTodayToMyDay`, `autoHideEmptySmartLists`, `showAllSmartList`), native `#confirmDeleteDialog` before deleting tasks or lists, optional `∞ All / Alle` smart view, manual **Sync now / Jetzt synchronisieren** button with status in Settings, and a version/privacy footer.
- **Core Selectors & Sorting (`packages/core/src/views.ts`):** Added `getAllOpenTasks()`, `sortTasksForView()` (starred-to-top), and `includeDueToday` support in `getMyDayTasks()` / `getMyDaySuggestions()`.
- **Official Brand Audio (`cloud/assets/audio/pling.wav`):** Generated 16-bit 44.1 kHz harmonic two-note bell chime for the private brand overlay and added an overtone harmonic to the public CC0 Web Audio fallback.

### Changed
- **Clean Sidebar & System Inbox Placement (`app/index.html`, `app/src/web-app.ts`, `app/sw.js`):** Moved the system *Aufgaben / Tasks* inbox (`⌂`) above the sidebar divider alongside *My Day*, *Starred*, *Planned*, and *All*, leaving only custom user lists below the divider. Hid the redundant `"Synchronisiert"` text below the Plinglist brand header while online (displayed only when offline, and inside Settings). Service Worker bumped to `plinglist-app-v7`.

## [0.1.8] - 2026-11-24

### Fixed
- **Multi-Device Pairing & Duplicate Default Lists (`app/src/store.ts`, `app/src/web-app.ts`):** Added `consolidateWorkspaceLists()` on load, `setSyncKey()`, and `applyServerSync()` to merge legacy `list-tasks` / `list-groceries` and any duplicate workspace default lists into a single canonical pair (`list-tasks-<suffix>` / `list-groceries-<suffix>`) while remapping tasks cleanly. Also read `?pair=` before initializing `PlinglistStore` so fresh/incognito browsers never seed throwaway workspace IDs first. Service Worker bumped to `plinglist-app-v6`.
- **Legacy Ownership Upgrade & Monotonic Server Watermark HLC (`server/src/sqlite-repo.ts`, `server/src/sync-engine.ts`):** Upgraded `owner_sync_key` from legacy `userId` (`usr-*`) to `syncKey` (`pling-*`) on sync and advanced the stored sync watermark HLC via a server `HlcClock` whenever newly inserted or modified records arrive with an older client/offline timestamp, preventing paired devices from missing older tasks.

## [0.1.7] - 2026-11-24

### Fixed
- **CSS `[hidden]` Specificity (`app/styles.css`):** Added `[hidden] { display: none !important; }` so `.btn-icon { display: inline-grid; }` no longer reveals hidden list action icons inside *My Day*, *Starred*, *Planned*, or *Tasks*.
- **MS To Do Parity & Shared List Delete Guard (`app/src/store.ts`, `app/src/web-app.ts`):** Smart views (*My Day*, *Starred*, *Planned*) and the default *Tasks / Aufgaben* inbox (`list-tasks` / `list-tasks-*`) can no longer be renamed, deleted, or shared (and any legacy shared flag on the default tasks list is sanitized on load/sync). Actively shared custom lists cannot be deleted until sharing is stopped via *Stop sharing / Freigabe beenden*.

### Added
- **Device Pairing Link in Settings (`app/index.html`, `app/src/web-app.ts`):** Added `#copySettingsPairUrlBtn` next to the Sync Key inside Settings so device pairing (`?pair=`) remains accessible even when viewing *My Day* or *Tasks*. Service Worker bumped to `plinglist-app-v5`.

## [0.1.6] - 2026-11-24

### Added
- **Unshare Lists & Read-Only Share Modal Preview (`app/src/store.ts`, `app/src/web-app.ts`):** Added `unshareList()` (clears `shared` & `inviteToken` via HLC and invalidates the server invite token on sync) and `getInviteUrl()`. Opening `#shareDialog` or switching lists in `#shareListSelect` no longer marks lists as shared until the user explicitly clicks *Copy link* or *Share…*, and shared lists show a *Stop sharing / Freigabe beenden* button.

### Changed
- **Decluttered Header (`app/index.html`, `app/styles.css`, `app/sw.js`):** Replaced the prominent *Rename* and *Delete list* text buttons with subtle SVG icon buttons (`.btn-icon`), removed the redundant `DE / EN` header button (language remains in *Settings*), and bumped Service Worker cache to `plinglist-app-v4`.

## [0.1.5] - 2026-11-24

### Added
- **SVG Favicon & PWA Icon (`app/favicon.svg`, `app/manifest.webmanifest`):** Added crisp green checkmark SVG favicon (`#0d6b58`), copied into `app/dist/favicon.svg` via `scripts/build-app.mjs`, and precached in `app/sw.js` (`plinglist-app-v3`).

### Changed
- **Protected Default Tasks List (`app/src/store.ts`, `app/src/web-app.ts`):** Added `isSystemTasksList()` so the initial *Aufgaben / Tasks* inbox list (fallback target for Quick-Add from *My Day* / *Starred* / *Planned*) cannot be renamed or deleted, while custom lists and the seeded *Einkauf / Groceries* list remain editable/deletable.
- **Settings-Integrated Migration (`app/index.html`, `app/styles.css`, `app/src/web-app.ts`):** Moved the one-time Wunderlist / MS To Do import trigger from the sidebar footer into the `#settingsDialog` modal for a cleaner daily UI.

## [0.1.4] - 2026-11-24

### Added
- **Custom List Rename & Soft-Delete (`app/src/store.ts`, `app/src/web-app.ts`):** Added `renameList` (`#renameListDialog`) and `deleteList` (HLC soft-delete propagating to list tasks while guarding the last remaining list) with bilingual EN/DE strings.
- **Local Reminder Notifications (`packages/core/src/views.ts`, `app/src/web-app.ts`):** Added `getDueReminderTasks` and browser toast + chime + Web `Notification` dispatch for due `reminderAt` timestamps.
- **Cloud Entitlement Persistence & Billing Webhooks (`server/src/sqlite-repo.ts`, `server/src/index.ts`):** Added SQLite `entitlements` table, `POST /api/v1/cloud/webhooks/stripe` & `/api/v1/cloud/webhooks/revenuecat` handlers with optional `CLOUD_WEBHOOK_SECRET` bearer verification, and `CLOUD_ENFORCE_ENTITLEMENTS` guard wiring.
- **Brand Audio Overlay Runtime Support (`scripts/build-app.mjs`, `app/src/web-app.ts`):** `build-app.mjs` now copies `app/public/` into `app/dist/` and `playPlingChime()` loads `./audio/pling.wav` into an `AudioBuffer` when present, falling back to the CC0 synth.

### Fixed
- **Same-Origin Default Server URL (`app/src/config.ts`, `app/src/store.ts`):** Added `getDefaultServerUrl()` so web/PWA deployments default to `window.location.origin` (same-origin sync out of the box) and fall back to `https://api.plinglist.app` for non-web/Capacitor origins.
- **Offline-Complete Service Worker (`app/sw.js`):** Expanded `ASSETS` precache (`plinglist-app-v2`) to include all compiled ES modules under `app/src/` and `packages/core/src/`, added old-cache cleanup on `activate`, and bypassed cache interception for `/api/` and `/join/`.
- **Self-Contained Docker Compose (`docker-compose.yml`):** Replaced the unbuilt 2-container setup with a single self-contained `plinglist-app` service (`build: .`).

## [0.1.3] - 2026-11-24

### Added
- **1-Click Share & Device Pairing Modal (`#shareDialog`, `?join=`, `?pair=`):** Added unified share dialog in `app/index.html` and `app/src/web-app.ts` to invite collaborators to any list via `https://plinglist.app/?join=<token>` and pair your own phone & computer via `https://plinglist.app/?pair=<syncKey>` (including native OS `navigator.share` + clipboard copy + automatic `?pair=` handling on startup).
- **Mobile-First Navigation & Tactile UI Overhaul (`app/styles.css`):** Added off-canvas slide-over drawer (`#appSidebar` + backdrop) on `< 768px`, fixed bottom mobile tab bar (`My Day`, `Starred`, `Planned`, `Lists`), subtle layered shadows (`--shadow-xs`, `--shadow-sm`, `--shadow-dialog`), circular Wunderlist-style checkboxes, amber stars, and shortened button labels (`white-space: nowrap`).

## [0.1.2] - 2026-11-23

### Added
- **Zero-Auth Capability Sync (`syncKey` + `inviteTokens`):** Replaced static default list IDs with workspace-scoped IDs (`deriveWorkspaceSuffix`), added random `pling-xxxx-xxxx-xxxx` Sync-Keys for account-free multi-device pairing (`setSyncKey` + Settings UI), and enforced capability checks in `InMemorySyncRepository` and `SqliteSyncRepository` (`owner_sync_key` column + shared list `invite_token` validation).
- **Microsoft To Do / Outlook CSV Importer (`importMicrosoftToDoCsv`):** Added RFC 4180 CSV parser supporting both English comma-delimited and German semicolon-delimited (`DD.MM.YYYY`) exports with BOM stripping, quoted multi-line notes, starred importance, and due dates; auto-detected in `PlinglistStore.importJson()` and `#importFileInput` (`.json,.csv`).

## [0.1.1] - 2026-11-23

### Added
- **SQLite WAL Persistence (`server/src/sqlite-repo.ts`):** Replaced in-memory-only runtime storage with `SqliteSyncRepository` (`node:sqlite` in `WAL` mode, `BEGIN IMMEDIATE` transactions, `lists` & `tasks` tables).
- **List Sync & Shared List Invites:** Added `mergeListLww` in `@plinglist/core`, list delta synchronization in `POST /api/v1/sync`, `POST /api/v1/invites/:token/join`, and `GET /join/:token` browser redirect.
- **Client Background Sync (`app/src/store.ts`, `app/src/web-app.ts`):** Added `userId`, `cursorHlc`, `applyServerSync`, `syncWithServer`, `joinSharedListByToken`, debounced background sync on local mutations/reconnect/focus, and automatic `?join=<token>` handling on startup.
- **CORS Support:** Added `OPTIONS /api/*` preflight and `Access-Control-Allow-Origin: *` headers for cross-origin self-hosted and cloud API usage.

### Fixed
- **Strict CSP Compliance:** Replaced the remaining inline `textDecoration` style assignment on task steps in `app/src/web-app.ts` with CSS class `.step-title.is-completed` in `app/styles.css`.

## [0.1.0] - 2026-11-23

### Added
- **Repository & Licensing:** Initialized public AGPLv3 repository with Section 7 digital distribution permissions, Section 7(e) brand/audio exclusions, and `TRADEMARK.md`.
- **Core Engine (`packages/core/`):** Implemented `HlcClock`, field-level `mergeTaskLww`, 4 classic view selectors (*My Day* midnight reset + smart suggestions, *Starred*, *Planned*, *Lists*), `computeNextDueDate`, and 1-click Wunderlist & Microsoft To Do JSON importers.
- **Local-First Web App & PWA (`app/`):** Built responsive Anti-Slop UI with light/dark `color-scheme`, native `<dialog closedby="any">` modals, bilingual DE/EN dictionary with 100% key parity, CC0 Web Audio chime, `manifest.webmanifest`, and offline `sw.js`.
- **Build & Containerization:** Added `scripts/build-app.mjs` (Node 22 `stripTypeScriptTypes`), `Dockerfile`, `docker-compose.yml`, and HTTP health/sync server (`server/src/index.ts`).
