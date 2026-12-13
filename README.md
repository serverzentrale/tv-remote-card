# TV Remote Card

Eine Fernbedienung für Home Assistant, gemacht fürs Handy: Steuerkreuz oder Touchpad, Tastatur, App-Schnellstart und „Jetzt läuft“ mit Springen, ±10 Sekunden und 2× Tempo per Halten – so wie in der YouTube-App.

| Steuerkreuz | Touchpad | Jetzt läuft |
| :---: | :---: | :---: |
| <img src="images/remote-dpad.webp" width="260" alt="Steuerkreuz"> | <img src="images/remote-touchpad.webp" width="260" alt="Touchpad"> | <img src="images/player.webp" width="260" alt="Jetzt läuft"> |

## Funktionen

- **Lautstärke** in Einzelschritten; beim Halten wird es immer schneller (von 2 bis 8 Schritten pro Sekunde)
- **Steuerkreuz** mit Dauerfeuer beim Halten, oder **Touchpad**: wischen = Pfeile, tippen = OK, halten = langes OK
- **Tastatur**: Text vom Handy direkt in Eingabefelder am Fernseher schicken
- **App-Schnellstart** – ist der Fernseher aus, wird er eingeschaltet und die App danach gestartet
- **Jetzt läuft** aus beliebig vielen Wiedergabediensten (z. B. YouTube, Jellyfin, Spotify): Cover, Titel, Fortschritt, Springen per Schieberegler, ±10 s, Play/Pause
- **2× Tempo**, solange du das Bild, die ⏩-Taste oder das Touchpad gedrückt hältst, dazu ein Tempo-Knopf zum Durchschalten (1× → 1,25× → 1,5× → 2×)
- **Soundbar ohne Fernseher**: Ist der Fernseher aus, steuern Lautstärke, Stumm, Play/Pause und Spulen ein Audiogerät, z. B. die Soundbar oder Spotify auf der Soundbar
- **Ein/Aus**, auf Wunsch per Wake-on-LAN. Nach dem Einschalten ist die Karte sofort bedienbar, Tasten gehen auch dann raus, wenn Home Assistant den Fernseher noch als aus führt
- **Fühlt sich an wie eine echte Fernbedienung**: Tasten lösen beim Loslassen aus, auf dem iPhone erscheint beim Halten keine Text-Lupe
- **Tastenbelegungen** für Samsung, Android TV/Google TV, Apple TV und Roku
- **Visueller Editor**: Entitäten, Apps und Wiedergabedienste per Klick einrichten

## Installation

### Über den Marketplace bzw. HACS (empfohlen)

1. In Home Assistant den Marketplace (früher HACS) öffnen und dieses Repository als **benutzerdefiniertes Repository** hinzufügen:
   `https://github.com/serverzentrale/tv-remote-card`, Kategorie **Dashboard**.
2. „TV Remote Card“ öffnen und **herunterladen**. Die Ressource wird dabei automatisch eingetragen.
3. Browser bzw. App neu laden.

Updates erscheinen danach automatisch im Marketplace.

### Manuell

`tv-remote-card.js` nach `/config/www/` kopieren und unter *Einstellungen → Dashboards → Ressourcen* als `/local/tv-remote-card.js` (JavaScript-Modul) hinzufügen.

## Einrichten

Dashboard bearbeiten → **Karte hinzufügen** → **TV Remote Card**. Im Editor wählst du:

| Bereich | Was |
| --- | --- |
| **Fernseher** | Mediaplayer des Fernsehers, optional die Fernbedienungs-Entität (`remote.*`), Tastenbelegung, MAC-Adresse für Wake-on-LAN |
| **Apps** | Kacheln für den Schnellstart: Name, App-ID, Symbol, Farbe |
| **Wiedergabedienste** | Woher „Jetzt läuft“ kommt – pro Dienst ein fester Player oder eine Integration, optional mit Tempo-Entität |
| **Soundbar / Audio** | Gerät, das Lautstärke und Wiedergabe übernimmt, solange der Fernseher aus ist |
| **Feinheiten** | Spulschritt, Dauer des langen OK, Wischweg, Tempo-Entität für alle Dienste |

Die Karte passt am besten in eine Abschnittsansicht mit voller Breite.

### Wiedergabedienste

Jeder Dienst liefert Titel, Bild und Position für „Jetzt läuft“. Die Reihenfolge ist die Priorität; läuft bei mehreren etwas, gewinnt der Dienst, dessen App gerade im Vordergrund ist.

| Option | Bedeutung |
| --- | --- |
| `name` | Anzeigename |
| `entity` | ein fester `media_player` … |
| `integration` | … oder alle `media_player` einer Integration, z. B. `youtube_on_tv`, `jellyfin`, `plex` |
| `match_name` | nur Player mit genau diesem Namen (z. B. die Jellyfin-Sitzung des Fernsehers) |
| `match_source` | nur wenn das Attribut `source` so heißt (z. B. das Spotify-Connect-Gerät) |
| `app` | zugehörige App aus der App-Liste – pausierte Wiedergabe wird ausgeblendet, sobald eine andere App läuft |
| `speed_entity` | `select`, `input_select`, `number` oder `input_number` fürs Tempo. Leer = automatisch eine Tempo-Auswahl am selben Gerät |
| `when_off` | auch anzeigen, wenn der Fernseher aus ist (z. B. Musik über die Soundbar) |

**2× per Halten** funktioniert, sobald ein Dienst eine Tempo-Entität hat. Die Integration [YouTube on TV](https://github.com/jorgediez/ha-youtube-on-tv) bringt eine mit und wird automatisch erkannt – das klappt auch mit TizenTube.

### Soundbar / Audio ohne Fernseher

Läuft der Fernseher, geht alles an ihn – die Soundbar hört dann ohnehin über HDMI mit. Ist er aus und das Audiogerät aktiv, übernimmt es die untere Tastenreihe: Lautstärke, Stumm, Play/Pause und Spulen. „Jetzt läuft“ zeigt dann, was darauf spielt.

| Option | Bedeutung |
| --- | --- |
| `entity` | `media_player` des Audiogeräts, z. B. die Soundbar oder Spotify |
| `name` | Anzeigename (Standard: Audio) |
| `match_source` | nur aktiv, wenn das Attribut `source` so heißt – praktisch für Spotify, das nur zählen soll, wenn es auf der Soundbar läuft |
| `volume_step` | Lautstärke-Schritt in Prozent (Standard: 1) |

Kann das Gerät nicht stumm schalten (wie Spotify), setzt die Karte die Lautstärke auf 0 und danach wieder auf den vorherigen Wert.

```yaml
audio:
  entity: media_player.spotify
  name: Soundbar
  match_source: "[AV] Samsung Soundbar Q800T"
```

### Beispiel (YAML)

```yaml
type: custom:tv-remote-card
entity: media_player.wohnzimmer_tv
preset: samsung
smart_entity: media_player.wohnzimmer_tv_smart   # optional: SamsungTV Smart
mac: "aa:bb:cc:dd:ee:ff"                          # optional: Wake-on-LAN
apps:
  - name: YouTube
    app_id: "111299001912"
    icon: mdi:youtube
    color: "#ff0033"
  - name: Netflix
    app_id: "3201907018807"
    icon: mdi:netflix
    color: "#e50914"
sources:
  - name: YouTube
    integration: youtube_on_tv
    app: YouTube
  - name: Jellyfin
    integration: jellyfin
    match_name: Samsung Smart TV
  - name: Spotify
    entity: media_player.spotify
    match_source: Wohnzimmer-TV
grid_options:
  columns: full
```

### Alle Optionen

| Option | Standard | Bedeutung |
| --- | --- | --- |
| `entity` | – | **Pflicht.** Mediaplayer des Fernsehers (Ein/Aus, Lautstärke, Apps starten) |
| `remote` | `remote.<gleicher Name>` | Entität für die Tasten |
| `preset` | `samsung` | Tastenbelegung: `samsung`, `androidtv`, `appletv`, `roku` |
| `keys` | – | Einzelne Tasten überschreiben, z. B. `{ menu: KEY_TOOLS }`. `""` blendet eine Taste aus |
| `smart_entity` | – | Mediaplayer von [SamsungTV Smart](https://github.com/ollo69/ha-samsungtv-smart): Tastatur, echtes langes Drücken, laufende App |
| `name`, `subtitle` | aus dem Gerät | Überschrift und Untertitel |
| `mac`, `broadcast_address` | – | Wake-on-LAN, falls sich der Fernseher nicht anders einschalten lässt |
| `default_mode` | `dpad` | Start-Ansicht: `dpad` oder `touchpad` (danach merkt sich jedes Gerät die Wahl) |
| `show_channel` | `false` | Kanal-Tasten zeigen |
| `seek_step` | `10` | Sekunden pro Spul-Tipp |
| `hold_ms`, `hold_key` | `1000`, OK | Dauer und Taste für langes Drücken |
| `swipe_step` | `34` | Pixel Wischweg pro Pfeil auf dem Touchpad |
| `speed_entity` | – | Tempo-Entität für alle Dienste ohne eigene |
| `apps` | – | Liste mit `name`, `app_id`, `icon`, `color`; optional `type` (Standard `app`) oder `source` (startet per Quellenwahl) |
| `sources` | – | Wiedergabedienste, siehe oben |
| `audio` | – | Audiogerät für die Zeit, in der der Fernseher aus ist, siehe oben |

### Tastenbelegungen

| Taste | `samsung` | `androidtv` | `appletv` | `roku` |
| --- | --- | --- | --- | --- |
| Pfeile / OK | `KEY_UP` … `KEY_ENTER` | `DPAD_UP` … `DPAD_CENTER` | `up` … `select` | `up` … `select` |
| Zurück / Home | `KEY_RETURN` / `KEY_HOME` | `BACK` / `HOME` | `menu` / `home` | `back` / `home` |
| Einstellungen / Quelle | `KEY_MENU` / `KEY_SOURCE` | `SETTINGS` / `TV_INPUT` | – | `info` / – |
| Lautstärke | `KEY_VOLUP` / `KEY_VOLDOWN` | `VOLUME_UP` / `VOLUME_DOWN` | `volume_up` / `volume_down` | `volume_up` / `volume_down` |
| Spulen | `KEY_REWIND` / `KEY_FF` | `MEDIA_REWIND` / `MEDIA_FAST_FORWARD` | `skip_backward` / `skip_forward` | `reverse` / `forward` |

Die Kurzschreibweisen stehen für `up`, `down`, `left`, `right`, `ok`, `back`, `home`, `menu`, `source`, `vol_up`, `vol_down`, `ch_up`, `ch_down`, `rewind` und `forward` – genau diese Namen nutzt du auch unter `keys`.

### App-IDs

Samsung (Tizen): z. B. YouTube `111299001912`, Netflix `3201907018807`, Disney+ `3201901017640`, Prime Video `3201910019365`, Spotify `3201606009684`. Je nach Region und Baujahr können die IDs abweichen. Bei Android TV ist die App-ID der Paketname, z. B. `com.netflix.ninja`.

## Was du brauchst

| Funktion | Voraussetzung |
| --- | --- |
| Tasten, Lautstärke, Apps | Integration deines Fernsehers mit `media_player` und `remote`, z. B. die eingebaute *Samsung Smart TV*-Integration |
| Tastatur, echtes langes Drücken, laufende App | bei Samsung zusätzlich [SamsungTV Smart](https://github.com/ollo69/ha-samsungtv-smart) (läuft ohne SmartThings lokal) |
| Jetzt läuft | eine Integration, die Titel und Position liefert, z. B. YouTube on TV, Jellyfin, Plex oder Spotify |
| 2× Tempo | eine Tempo-Entität, z. B. von YouTube on TV |

### Samsung fragt bei jedem Einschalten nach der Erlaubnis?

Wenn am Fernseher immer wieder „Für die Verbindung Ihres Geräts mit TV ist Ihre Genehmigung erforderlich“ für *HomeAssistant* oder *[Home Assistant] …* erscheint, steht die Zugriffsbenachrichtigung auf „Immer“. Stell sie um:

**Einstellungen → Alle Einstellungen → Verbindung → Externe Geräteverwaltung → Geräteverbindungs-Manager → Zugriffsbenachrichtigung → Nur beim ersten Mal** (bei älteren Modellen unter *Allgemein* statt *Verbindung*).

In der **Geräteliste** im selben Menü sollten die Home-Assistant-Einträge auf *Zulassen* stehen. Nicht auf *Verbieten* tippen – dann sperrt der Fernseher Home Assistant aus, bis der Eintrag gelöscht wird.

## Lizenz

[MIT](LICENSE)
