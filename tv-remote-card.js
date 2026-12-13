/*
 * TV Remote Card  ·  type: custom:tv-remote-card
 *
 * Fernbedienung für Fernseher in Home Assistant: Steuerkreuz, Touchpad, Tastatur,
 * App-Schnellstart und „Jetzt läuft“ mit Springen, ±10 s und 2× Tempo per Halten.
 * Am einfachsten über den visuellen Editor der Karte einrichten.
 *
 * Optionen (alle außer entity sind optional):
 *   entity:        media_player des Fernsehers (Ein/Aus, Lautstärke, Apps starten)
 *   remote:        remote-Entität für die Tasten (Standard: remote.<gleiche ID>)
 *   preset:        Tastenbelegung: samsung | androidtv | appletv | roku (Standard: samsung)
 *   keys:          einzelne Tasten überschreiben, z. B. { menu: KEY_TOOLS }; "" blendet eine Taste aus
 *   smart_entity:  media_player von „SamsungTV Smart“: Tastatur, echtes langes Drücken, laufende App
 *   name / subtitle, mac / broadcast_address (Wake-on-LAN), default_mode: dpad | touchpad,
 *   show_channel, hold_key, hold_ms, swipe_step, seek_step, speed_entity (für alle Dienste)
 *   apps:          - name, app_id, icon, color (optional: type, source)
 *   sources:       Wiedergabedienste für „Jetzt läuft“, in Reihenfolge der Priorität
 *                  - name:         Anzeigename
 *                    entity:       fester media_player            ┐ eins von beiden
 *                    integration:  alle media_player dieser Integration ┘
 *                    match_name:   nur Player mit diesem Namen
 *                    match_source: nur wenn das Attribut source so heißt (z. B. Spotify-Connect-Gerät)
 *                    app:          zugehörige App (Name aus apps oder App-ID)
 *                    speed_entity: select/number fürs Tempo (sonst automatisch vom selben Gerät)
 *                    when_off:     auch anzeigen, wenn der Fernseher aus ist (z. B. Musik über die Soundbar)
 *   audio:         Audiogerät für die Zeit, in der der Fernseher aus ist (z. B. Soundbar)
 *                  - entity:       media_player für Lautstärke, Stumm, Play/Pause
 *                    name:         Anzeigename (Standard: Audio)
 *                    match_source: nur aktiv, wenn das Attribut source so heißt (z. B. Spotify auf der Soundbar)
 *                    volume_step:  Lautstärke-Schritt in Prozent (Standard: 1)
 */
const TRC_VERSION = "2.1.2";

const TRC_PRESETS = {
  samsung: {
    up: "KEY_UP", down: "KEY_DOWN", left: "KEY_LEFT", right: "KEY_RIGHT", ok: "KEY_ENTER",
    back: "KEY_RETURN", home: "KEY_HOME", menu: "KEY_MENU", source: "KEY_SOURCE",
    vol_up: "KEY_VOLUP", vol_down: "KEY_VOLDOWN", ch_up: "KEY_CHUP", ch_down: "KEY_CHDOWN",
    rewind: "KEY_REWIND", forward: "KEY_FF",
  },
  androidtv: {
    up: "DPAD_UP", down: "DPAD_DOWN", left: "DPAD_LEFT", right: "DPAD_RIGHT", ok: "DPAD_CENTER",
    back: "BACK", home: "HOME", menu: "SETTINGS", source: "TV_INPUT",
    vol_up: "VOLUME_UP", vol_down: "VOLUME_DOWN", ch_up: "CHANNEL_UP", ch_down: "CHANNEL_DOWN",
    rewind: "MEDIA_REWIND", forward: "MEDIA_FAST_FORWARD",
  },
  appletv: {
    up: "up", down: "down", left: "left", right: "right", ok: "select",
    back: "menu", home: "home", menu: "", source: "",
    vol_up: "volume_up", vol_down: "volume_down", ch_up: "", ch_down: "",
    rewind: "skip_backward", forward: "skip_forward",
  },
  roku: {
    up: "up", down: "down", left: "left", right: "right", ok: "select",
    back: "back", home: "home", menu: "info", source: "",
    vol_up: "volume_up", vol_down: "volume_down", ch_up: "channel_up", ch_down: "channel_down",
    rewind: "reverse", forward: "forward",
  },
};
const TRC_PRESET_OPTIONS = [
  { value: "samsung", label: "Samsung (Tizen)" },
  { value: "androidtv", label: "Android TV / Google TV" },
  { value: "appletv", label: "Apple TV" },
  { value: "roku", label: "Roku" },
];
const TRC_DEFAULTS = { preset: "samsung", default_mode: "dpad", hold_ms: 1000, seek_step: 10, swipe_step: 34, show_channel: false };
const TRC_ON = ["on", "playing", "paused", "idle", "buffering"];
const TRC_NBSP = String.fromCharCode(160);
const TRC_SPEED_DOMAINS = ["select", "input_select", "number", "input_number"];

const trcEsc = (s) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

const trcTime = (sec) => {
  const s = Math.max(0, Math.floor(sec || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = String(s % 60).padStart(2, "0");
  return h ? `${h}:${String(m).padStart(2, "0")}:${r}` : `${m}:${r}`;
};

// "1_25", "1.25", "1,25", "2x" → Zahl; alles andere zählt als normales Tempo
const trcSpeedVal = (o) => {
  const v = parseFloat(String(o).replace("_", ".").replace(",", "."));
  return isFinite(v) && v > 0 ? v : 1;
};
const trcRate = (v) => `${String(Math.round(v * 100) / 100).replace(".", ",")}×`;
const trcNorm = (s) => String(s ?? "").trim().toLowerCase();
const trcActive = (st) => !!st && (st.state === "playing" || st.state === "paused" || st.state === "buffering");
const trcRank = (st) => (st.state === "paused" ? 0 : 1);
const TRC_NESTED_DEFAULTS = { "audio.volume_step": 1 };

// Einzel-Optionen aus Version 1.x in Wiedergabedienste umwandeln
const trcLegacySources = (c) => {
  const keys = ["jellyfin_name", "jellyfin_label", "spotify_entity", "youtube_label", "youtube_entity"];
  if (!keys.some((k) => c[k] !== undefined)) return [];
  const out = [];
  const jfLabel = c.jellyfin_label || "Moonfin";
  out.push({ name: jfLabel, integration: "jellyfin", match_name: c.jellyfin_name || "Samsung Smart TV", app: jfLabel });
  const yt = { name: c.youtube_label || "YouTube", app: c.youtube_label || "YouTube" };
  if (c.youtube_entity) yt.entity = c.youtube_entity;
  else yt.integration = "youtube_on_tv";
  if (c.youtube_speed_entity) yt.speed_entity = c.youtube_speed_entity;
  out.push(yt);
  if (c.spotify_entity) out.push({ name: "Spotify", entity: c.spotify_entity, match_source: c.spotify_source, app: "Spotify" });
  return out;
};

const TRC_STYLE = `
:host{display:block;--a1:#7c5cff;--a2:#22d3ee;--red:#ff4d5e;--grn:#2ee59d;--amb:#ffb020;--txt:#eef0f7;--mut:#8b91a6;
  --btn:linear-gradient(160deg,#2b2f3a 0%,#1b1e26 100%);
  --sh:0 8px 18px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,255,255,.08),inset 0 -2px 0 rgba(0,0,0,.25)}
*{box-sizing:border-box}
ha-card{display:block;position:relative;overflow:hidden;max-width:440px;margin:0 auto;padding:18px 18px 20px;border-radius:30px;
  container-type:inline-size;--s:56px;
  background:radial-gradient(130% 55% at 50% -8%,rgba(124,92,255,.30),transparent 62%),
    radial-gradient(90% 45% at 110% 105%,rgba(34,211,238,.16),transparent 70%),
    linear-gradient(180deg,#191c24 0%,#0d0f14 100%);
  border:1px solid rgba(255,255,255,.07);box-shadow:0 24px 60px rgba(0,0,0,.42),inset 0 1px 0 rgba(255,255,255,.06);
  color:var(--txt);font-family:inherit;-webkit-tap-highlight-color:transparent;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
@supports (width:1cqw){ha-card{--s:clamp(46px,16.2cqw,56px)}}
button{font:inherit;color:inherit;border:0;padding:0;margin:0;background:none;cursor:pointer;outline:none;-webkit-tap-highlight-color:transparent}
button:focus-visible{box-shadow:0 0 0 2px var(--a2)!important}
ha-icon{display:flex;pointer-events:none}

.head{position:relative;z-index:7;display:flex;align-items:center;gap:14px;margin:0 2px 14px}
.title{flex:1;min-width:0}
.name{font-size:20px;font-weight:650;letter-spacing:.2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.sub{display:flex;align-items:center;gap:9px;margin-top:6px;font-size:12.5px;color:var(--mut);white-space:nowrap;overflow:hidden}
.pill{display:inline-flex;align-items:center;gap:6px;padding:3px 10px 3px 8px;border-radius:99px;background:rgba(255,255,255,.07);color:#d5d9e6;font-weight:600;font-size:11.5px;letter-spacing:.3px}
.dot{width:7px;height:7px;border-radius:50%;background:#6b7080;transition:background .3s,box-shadow .3s}
.is-on .dot{background:var(--grn);box-shadow:0 0 0 3px rgba(46,229,157,.18),0 0 10px var(--grn)}
.is-unavail .dot{background:var(--amb)}
.apill{display:none;color:#c9f6ff;--mdc-icon-size:14px;background:rgba(34,211,238,.14)}
.audio-on .apill{display:inline-flex}
.audio-on .area{display:none}

.np{display:none;flex:1;min-width:0;align-items:center;gap:12px;text-align:left;touch-action:manipulation}
.has-np .title{display:none}
.has-np .np{display:flex}
.np-art{flex:none;width:52px;height:52px;border-radius:14px;background:#262a34 center/cover no-repeat;display:flex;align-items:center;justify-content:center;
  color:var(--mut);--mdc-icon-size:24px;box-shadow:0 6px 16px rgba(0,0,0,.45),inset 0 0 0 1px rgba(255,255,255,.08);transition:transform .12s}
.np.pressed .np-art{transform:scale(.94)}
.np-art.img ha-icon{display:none}
.np-art.appic{color:#fff;--mdc-icon-size:26px;background:var(--c);
  background:linear-gradient(145deg,color-mix(in srgb,var(--c) 72%,#fff) 0%,var(--c) 48%,color-mix(in srgb,var(--c) 58%,#000) 100%)}
.np.static{pointer-events:none}
.np-txt{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px}
.np-t{font-size:16px;font-weight:650;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.np-s{font-size:12px;color:var(--mut);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-variant-numeric:tabular-nums}
.np-s b{color:var(--a2);font-weight:600}
.np-open{flex:none;display:flex;width:32px;height:32px;border-radius:50%;align-items:center;justify-content:center;color:#dfe3ee;--mdc-icon-size:22px;
  background:rgba(255,255,255,.08);transition:transform .3s,background .2s}
.pl-open .np-open{transform:rotate(180deg);background:rgba(124,92,255,.35)}
.np.static .np-open{display:none}
.np-bar{height:3px;margin:-9px 2px 6px;border-radius:2px;background:rgba(255,255,255,.08);overflow:hidden;visibility:hidden}
.has-prog .np-bar{visibility:visible}
.np-bar i{display:block;height:100%;width:var(--p,0%);border-radius:2px;background:linear-gradient(90deg,var(--a1),var(--a2));transition:width 1s linear}

.btn{display:flex;align-items:center;justify-content:center;flex:none;width:var(--s);height:var(--s);border-radius:50%;
  background:var(--btn);box-shadow:var(--sh);color:#e9ecf5;--mdc-icon-size:24px;touch-action:manipulation;
  transition:transform .12s ease,box-shadow .2s ease,background .25s,color .25s}
.btn.pressed{transform:scale(.92);box-shadow:0 2px 6px rgba(0,0,0,.5),0 0 0 2px rgba(124,92,255,.55),0 0 22px rgba(124,92,255,.45)}

.power{color:var(--red);--mdc-icon-size:26px}
.is-on .power{color:#fff;background:radial-gradient(circle at 32% 26%,#ff8a95 0%,#ff3c50 45%,#c81e33 100%);
  box-shadow:0 0 0 5px rgba(255,77,94,.14),0 10px 26px rgba(255,50,70,.45),inset 0 1px 0 rgba(255,255,255,.35)}

.apps{display:grid;grid-template-columns:repeat(4,1fr);gap:8px;margin-bottom:14px}
.app{display:flex;flex-direction:column;align-items:center;gap:8px;min-width:0;touch-action:manipulation}
.app-ic{width:calc(var(--s) + 2px);height:calc(var(--s) + 2px);border-radius:19px;display:flex;align-items:center;justify-content:center;color:#fff;--mdc-icon-size:28px;
  background:var(--c);
  background:linear-gradient(145deg,color-mix(in srgb,var(--c) 72%,#fff) 0%,var(--c) 48%,color-mix(in srgb,var(--c) 58%,#000) 100%);
  box-shadow:0 10px 22px color-mix(in srgb,var(--c) 36%,transparent),inset 0 1px 0 rgba(255,255,255,.35),inset 0 -3px 8px rgba(0,0,0,.18);
  outline:2px solid transparent;outline-offset:3px;transition:transform .15s ease,outline-color .3s}
.app-lbl{font-size:11.5px;line-height:14px;font-weight:500;color:#c9cede;max-width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.app.running .app-ic{outline-color:color-mix(in srgb,var(--c) 70%,#fff)}
.app.running .app-lbl{color:#fff;font-weight:650}
.pl-open .app.running .app-ic{outline-color:transparent}
.app.pressed .app-ic{transform:scale(.9)}
.app.launch .app-ic{animation:trc-pop .7s ease-out}
@keyframes trc-pop{0%{box-shadow:0 0 0 0 color-mix(in srgb,var(--c) 75%,transparent)}100%{box-shadow:0 0 0 20px transparent}}

.seg{position:relative;display:grid;grid-template-columns:repeat(var(--n,2),1fr);height:34px;padding:3px;margin:0 0 6px;border-radius:13px;
  background:rgba(255,255,255,.05);box-shadow:inset 0 1px 3px rgba(0,0,0,.4),inset 0 -1px 0 rgba(255,255,255,.04)}
.seg-ind{position:absolute;top:3px;bottom:3px;left:3px;width:calc((100% - 6px) / var(--n,2));border-radius:10px;
  background:linear-gradient(160deg,#363b4c,#242833);box-shadow:0 3px 10px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.09);
  transition:transform .3s cubic-bezier(.3,.7,.2,1)}
.mode-touch .seg-ind{transform:translateX(100%)}
.mode-keys .seg-ind{transform:translateX(200%)}
.seg-b{position:relative;z-index:1;display:flex;align-items:center;justify-content:center;gap:6px;font-size:12.5px;font-weight:600;
  color:var(--mut);--mdc-icon-size:17px;touch-action:manipulation;transition:color .2s;white-space:nowrap;min-width:0}
.seg-b.sel{color:#fff}
.seg-b.sel ha-icon{color:var(--a2)}

.pad,.mid,.chrow{transition:opacity .35s,filter .35s}
.is-off .pad,.is-off .chrow,.is-off:not(.audio-on) .mid{opacity:.42;filter:saturate(.35)}

.pad{position:relative;padding:46px 0;margin-bottom:12px}
.ring{position:relative;width:min(300px,calc(100% - 76px));aspect-ratio:1/1;margin:0 auto;border-radius:50%;padding:2px;
  background:conic-gradient(from 210deg,rgba(124,92,255,.9),rgba(34,211,238,.9),rgba(124,92,255,.12),rgba(124,92,255,.9));
  box-shadow:0 22px 44px rgba(0,0,0,.55);transition:box-shadow .4s,opacity .25s,transform .25s}
.is-on .ring{box-shadow:0 22px 44px rgba(0,0,0,.55),0 0 36px rgba(124,92,255,.30)}
.mode-touch .ring,.mode-keys .ring{opacity:0;transform:scale(.94);pointer-events:none}
.dpad{position:relative;width:100%;height:100%;border-radius:50%;overflow:hidden;
  background:radial-gradient(circle at 50% 30%,#2d313d 0%,#1a1d25 62%,#14161c 100%);
  box-shadow:inset 0 2px 0 rgba(255,255,255,.07),inset 0 -10px 24px rgba(0,0,0,.5)}
.dpad::before{content:"";position:absolute;inset:0;pointer-events:none;
  background:linear-gradient(45deg,transparent calc(50% - .5px),rgba(255,255,255,.08) 50%,transparent calc(50% + .5px)),
    linear-gradient(-45deg,transparent calc(50% - .5px),rgba(255,255,255,.08) 50%,transparent calc(50% + .5px))}
.q{position:absolute;inset:0;color:#dfe3ee;--mdc-icon-size:36px;touch-action:none;transition:background .15s,color .15s}
.q ha-icon{position:absolute}
.q.up{clip-path:polygon(50% 50%,0 0,100% 0);--x:50%;--y:8%}
.q.right{clip-path:polygon(50% 50%,100% 0,100% 100%);--x:92%;--y:50%}
.q.down{clip-path:polygon(50% 50%,100% 100%,0 100%);--x:50%;--y:92%}
.q.left{clip-path:polygon(50% 50%,0 100%,0 0);--x:8%;--y:50%}
.q.up ha-icon{top:7%;left:50%;transform:translateX(-50%)}
.q.right ha-icon{right:7%;top:50%;transform:translateY(-50%)}
.q.down ha-icon{bottom:7%;left:50%;transform:translateX(-50%)}
.q.left ha-icon{left:7%;top:50%;transform:translateY(-50%)}
.q.pressed{color:#fff;background:radial-gradient(circle at var(--x) var(--y),rgba(124,92,255,.6),transparent 60%)}
.ok{position:absolute;left:31%;top:31%;width:38%;height:38%;border-radius:50%;z-index:2;
  font-size:17px;font-weight:700;letter-spacing:1.5px;color:#fff;touch-action:manipulation;
  background:radial-gradient(circle at 34% 28%,#3b4052 0%,#20232d 70%);
  box-shadow:0 0 0 7px rgba(0,0,0,.22),0 12px 26px rgba(0,0,0,.6),inset 0 1px 0 rgba(255,255,255,.12);transition:transform .12s,box-shadow .2s}
.ok::before{content:"";position:absolute;inset:0;border-radius:50%;padding:2.5px;
  background:conic-gradient(from 0deg,var(--a1),var(--a2),var(--a1));
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
.is-on .ok::before{animation:trc-spin 6s linear infinite}
.ok.pressed{transform:scale(.93);box-shadow:0 0 0 7px rgba(0,0,0,.22),0 0 30px rgba(124,92,255,.65)}
.ok.held{box-shadow:0 0 0 7px rgba(0,0,0,.22),0 0 0 10px rgba(34,211,238,.35),0 0 34px rgba(34,211,238,.6)}
@keyframes trc-spin{to{transform:rotate(360deg)}}

.panel{position:absolute;left:0;right:0;top:18px;bottom:18px;z-index:1;border-radius:30px;overflow:hidden;
  opacity:0;pointer-events:none;transform:scale(.97);transition:opacity .25s,transform .25s;
  background:radial-gradient(120% 80% at 50% 0%,rgba(124,92,255,.16),transparent 60%),
    radial-gradient(rgba(255,255,255,.075) 1px,transparent 1.6px) 0 0/16px 16px,
    linear-gradient(180deg,#1c1f28 0%,#13151b 100%);
  box-shadow:0 18px 40px rgba(0,0,0,.5),inset 0 1px 0 rgba(255,255,255,.07),inset 0 -12px 30px rgba(0,0,0,.45)}
.panel::before{content:"";position:absolute;inset:0;border-radius:inherit;padding:1.5px;pointer-events:none;
  background:conic-gradient(from 210deg,rgba(124,92,255,.85),rgba(34,211,238,.85),rgba(124,92,255,.12),rgba(124,92,255,.85));
  -webkit-mask:linear-gradient(#000 0 0) content-box,linear-gradient(#000 0 0);-webkit-mask-composite:xor;mask-composite:exclude}
.mode-touch .tp,.mode-keys .kb{opacity:1;pointer-events:auto;transform:none}
.tp{touch-action:none}
.tp-arr{position:absolute;color:rgba(220,225,240,.22);--mdc-icon-size:28px;transition:color .18s,filter .18s}
.tp-arr.up{top:8px;left:50%;margin-left:-14px}
.tp-arr.down{bottom:8px;left:50%;margin-left:-14px}
.tp-arr.left{left:8px;top:50%;margin-top:-14px}
.tp-arr.right{right:8px;top:50%;margin-top:-14px}
.tp-arr.flash{color:var(--a2);filter:drop-shadow(0 0 8px rgba(34,211,238,.9))}
.tp-hint{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);display:flex;flex-direction:column;align-items:center;gap:5px;
  color:rgba(200,205,222,.5);font-size:11.5px;line-height:1.35;text-align:center;white-space:nowrap;pointer-events:none;
  --mdc-icon-size:34px;transition:opacity .3s}
.tp-hint ha-icon{color:rgba(200,205,222,.35);margin-bottom:2px}
.tp.touching .tp-hint{opacity:.12}
.tp-dot{position:absolute;left:0;top:0;width:76px;height:76px;margin:-38px 0 0 -38px;border-radius:50%;pointer-events:none;opacity:0;
  background:radial-gradient(circle,rgba(124,92,255,.6) 0%,rgba(124,92,255,.2) 42%,transparent 70%);transition:opacity .18s}
.tp.touching .tp-dot{opacity:1}
.tp-dot::after{content:"";position:absolute;inset:6px;border-radius:50%;border:2px solid var(--a2);opacity:0;transform:scale(.4)}
.tp.pressing .tp-dot::after{animation:trc-hold .55s linear forwards}
@keyframes trc-hold{from{opacity:.15;transform:scale(.4)}to{opacity:.95;transform:scale(1)}}
.tp-rip{position:absolute;width:90px;height:90px;margin:-45px 0 0 -45px;border-radius:50%;border:2px solid rgba(34,211,238,.9);
  pointer-events:none;animation:trc-rip .45s ease-out forwards}
@keyframes trc-rip{from{opacity:.9;transform:scale(.25)}to{opacity:0;transform:scale(1.25)}}

.kb-in{position:absolute;left:14px;right:14px;top:50%;transform:translateY(-50%);display:flex;flex-direction:column;gap:9px}
.kb-hint{display:flex;align-items:center;justify-content:center;gap:6px;font-size:11.5px;color:rgba(200,205,222,.55);--mdc-icon-size:15px;text-align:center}
.kb-row{display:flex;gap:10px;align-items:center}
.kb-in input{flex:1;min-width:0;height:var(--s);padding:0 16px;border-radius:18px;border:1px solid rgba(255,255,255,.12);
  background:rgba(8,9,13,.55);color:#fff;font:inherit;font-size:16px;outline:none;-webkit-user-select:text;user-select:text;
  box-shadow:inset 0 2px 6px rgba(0,0,0,.45);transition:border-color .2s,box-shadow .2s}
.kb-in input::placeholder{color:rgba(200,205,222,.38)}
.kb-in input:focus{border-color:rgba(34,211,238,.7);box-shadow:inset 0 2px 6px rgba(0,0,0,.45),0 0 0 3px rgba(34,211,238,.15)}
.accent{color:#fff;background:linear-gradient(145deg,#8f72ff 0%,#5b4bff 50%,#25b5e3 100%);
  box-shadow:0 10px 24px rgba(108,92,255,.45),inset 0 1px 0 rgba(255,255,255,.35),inset 0 -3px 8px rgba(0,0,0,.2)}
.send{--mdc-icon-size:24px}
.send:active{transform:scale(.92)}
.kb-keys{display:flex;justify-content:center;gap:8px}
.chip{display:flex;align-items:center;gap:6px;height:32px;padding:0 13px;border-radius:99px;font-size:12px;font-weight:600;color:#d5d9e6;
  background:rgba(255,255,255,.07);box-shadow:inset 0 1px 0 rgba(255,255,255,.06);--mdc-icon-size:16px;touch-action:manipulation;transition:background .15s,transform .12s}
.chip.pressed{background:rgba(124,92,255,.38);transform:scale(.95)}

.corner{position:absolute;z-index:3;display:flex;flex-direction:column;align-items:center;gap:5px;width:calc(var(--s) + 12px);pointer-events:none;transition:translate .25s}
.corner .btn{pointer-events:auto;transition:transform .12s ease,box-shadow .2s ease,background .25s,color .25s,translate .25s}
.mode-touch .corner.left,.mode-keys .corner.left{translate:7px 0}
.mode-touch .corner.right,.mode-keys .corner.right{translate:-7px 0}
.mode-touch .corner.top .btn,.mode-keys .corner.top .btn{translate:0 7px}
.mode-touch .corner.bottom .btn,.mode-keys .corner.bottom .btn{translate:0 -7px}
.corner.top{top:0}.corner.bottom{bottom:0}.corner.left{left:0}.corner.right{right:0}
.corner span{font-size:10.5px;line-height:13px;color:var(--mut);letter-spacing:.2px;white-space:nowrap}

.mid{display:flex;align-items:center;justify-content:space-between;gap:10px}
.vol{display:flex;align-items:stretch;flex:none;height:var(--s);border-radius:calc(var(--s) / 2);background:var(--btn);box-shadow:var(--sh);overflow:hidden}
.vb{width:calc(var(--s) - 8px);display:flex;align-items:center;justify-content:center;color:#e9ecf5;--mdc-icon-size:24px;touch-action:none;transition:background .15s}
.vm{min-width:calc(var(--s) - 6px);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;line-height:1.1;touch-action:manipulation;
  border-left:1px solid rgba(255,255,255,.06);border-right:1px solid rgba(0,0,0,.28);transition:background .15s}
.vm b{font-size:16px;font-weight:700;color:#fff;font-variant-numeric:tabular-nums}
.vm ha-icon{--mdc-icon-size:14px;color:var(--mut)}
.vb.pressed,.vm.pressed{background:rgba(124,92,255,.38);color:#fff}
.mute.active{background:rgba(255,77,94,.18)}
.mute.active b,.mute.active ha-icon{color:var(--red)}
.media{display:flex;justify-content:flex-end;gap:10px}
@supports (width:1cqw){.media{gap:clamp(6px,2.6cqw,12px)}}
.play{--mdc-icon-size:26px}
.chrow{display:flex;justify-content:center;gap:10px;margin-top:14px}
.chrow .chip{height:36px;padding:0 16px;font-size:12.5px;touch-action:none}

.pl{position:absolute;left:0;right:0;bottom:0;top:90px;z-index:6;display:flex;flex-direction:column;align-items:center;padding:14px 22px 24px;
  border-radius:26px 26px 30px 30px;overflow:hidden;opacity:0;pointer-events:none;transform:translateY(-14px);
  transition:opacity .28s,transform .34s cubic-bezier(.2,.8,.2,1);
  background:linear-gradient(180deg,#1a1d26 0%,#0e1015 100%);box-shadow:0 -12px 30px rgba(0,0,0,.45),inset 0 1px 0 rgba(255,255,255,.07)}
.pl-open .pl{opacity:1;pointer-events:auto;transform:none}
.pl-bg{position:absolute;inset:-40px;background:center/cover no-repeat;filter:blur(38px) saturate(1.5);opacity:.42;pointer-events:none}
.pl::after{content:"";position:absolute;inset:0;pointer-events:none;background:linear-gradient(180deg,rgba(14,16,21,.15) 0%,rgba(14,16,21,.55) 55%,rgba(14,16,21,.92) 100%)}
.pl>*:not(.pl-bg){position:relative;z-index:1}
.pl-top{align-self:stretch;display:flex;align-items:center;justify-content:space-between;min-height:36px}
.pl-k{font-size:11px;font-weight:700;letter-spacing:1.3px;text-transform:uppercase;color:rgba(220,225,240,.7)}
.pl-speed{display:none;align-items:center;gap:6px;height:32px;padding:0 13px 0 10px;border-radius:99px;font-size:13px;font-weight:700;color:#fff;
  background:rgba(255,255,255,.1);box-shadow:inset 0 1px 0 rgba(255,255,255,.08);--mdc-icon-size:17px;touch-action:manipulation;transition:transform .12s,background .2s}
.has-speed .pl-speed{display:flex}
.pl-speed.pressed{transform:scale(.94);background:rgba(124,92,255,.4)}
.pl-art{flex:1;min-height:0;width:100%;display:flex;align-items:center;justify-content:center;margin:10px 0 16px;touch-action:none}
.pl-art img{display:block;max-width:76%;max-height:min(250px,100%);border-radius:16px;object-fit:contain;box-shadow:0 18px 44px rgba(0,0,0,.65);
  pointer-events:none;transition:transform .25s}
.pl-art img.wide{max-width:100%;border-radius:14px}
.boost .pl-art img{transform:scale(1.03)}
.pl-ph{width:150px;height:150px;border-radius:24px;display:flex;align-items:center;justify-content:center;color:var(--mut);--mdc-icon-size:64px;background:rgba(255,255,255,.06)}
.pl-hint{display:none;align-items:center;gap:6px;margin:-8px 0 10px;font-size:11.5px;color:rgba(220,225,240,.55);--mdc-icon-size:15px}
.can-boost .pl-hint{display:flex}
.pl-t{max-width:100%;font-size:19px;font-weight:700;line-height:1.25;text-align:center;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.pl-s{margin-top:4px;font-size:13px;color:rgba(220,225,240,.65);text-align:center;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.pl-seek{align-self:stretch;margin:16px 0 6px}
.pl-range{-webkit-appearance:none;appearance:none;display:block;width:100%;height:30px;margin:0;background:transparent;cursor:pointer;touch-action:none}
.pl-range::-webkit-slider-runnable-track{height:6px;border-radius:3px;
  background:linear-gradient(90deg,var(--a1),var(--a2)) 0 0/var(--p,0%) 100% no-repeat,rgba(255,255,255,.14)}
.pl-range::-webkit-slider-thumb{-webkit-appearance:none;width:20px;height:20px;margin-top:-7px;border-radius:50%;background:#fff;
  box-shadow:0 0 0 5px rgba(124,92,255,.35),0 2px 8px rgba(0,0,0,.5)}
.pl-range::-moz-range-track{height:6px;border-radius:3px;background:rgba(255,255,255,.14)}
.pl-range::-moz-range-progress{height:6px;border-radius:3px;background:linear-gradient(90deg,var(--a1),var(--a2))}
.pl-range::-moz-range-thumb{width:20px;height:20px;border:0;border-radius:50%;background:#fff;box-shadow:0 0 0 5px rgba(124,92,255,.35)}
.pl-times{display:flex;justify-content:space-between;margin-top:2px;font-size:11.5px;color:rgba(220,225,240,.65);font-variant-numeric:tabular-nums}
.pl-ctl{display:flex;align-items:center;justify-content:center;gap:24px;margin-top:8px}

.boost-pill{position:absolute;left:50%;top:84px;z-index:9;display:flex;align-items:center;gap:6px;padding:7px 15px 7px 11px;border-radius:99px;
  transform:translate(-50%,-8px) scale(.92);opacity:0;pointer-events:none;font-size:15px;font-weight:700;letter-spacing:.3px;color:#fff;
  background:rgba(10,11,16,.84);border:1px solid rgba(255,255,255,.14);box-shadow:0 8px 24px rgba(0,0,0,.5);
  -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);--mdc-icon-size:19px;transition:opacity .18s,transform .18s}
.boost .boost-pill{opacity:1;transform:translate(-50%,0) scale(1)}
.boost-pill ha-icon{color:var(--a2);animation:trc-ff .9s ease-in-out infinite}
@keyframes trc-ff{0%,100%{opacity:.55;transform:translateX(-2px)}50%{opacity:1;transform:translateX(2px)}}

.toast{position:absolute;left:50%;bottom:16px;z-index:8;max-width:88%;padding:9px 16px;border-radius:16px;text-align:center;
  transform:translate(-50%,16px);opacity:0;pointer-events:none;
  background:rgba(18,20,27,.94);border:1px solid rgba(255,255,255,.1);box-shadow:0 10px 30px rgba(0,0,0,.5);
  -webkit-backdrop-filter:blur(8px);backdrop-filter:blur(8px);font-size:12.5px;font-weight:500;color:var(--txt);
  transition:opacity .25s,transform .25s}
.toast.show{opacity:1;transform:translate(-50%,0)}
.pl-open .toast{bottom:auto;top:46%}
.toast.err{border-color:rgba(255,77,94,.55)}
.toast.warn{border-color:rgba(255,176,32,.55)}

@media (prefers-reduced-motion:reduce){*{transition:none!important;animation:none!important}}
`;

class TvRemoteCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
  }

  static getConfigElement() {
    return document.createElement("tv-remote-card-editor");
  }

  static getStubConfig(hass) {
    const ids = hass ? Object.keys(hass.states) : [];
    const mps = ids.filter((e) => e.startsWith("media_player."));
    const entity = mps.find((e) => ids.includes(e.replace("media_player.", "remote."))) || mps[0] || "media_player.tv";
    const ents = hass && hass.entities ? Object.values(hass.entities) : [];
    const has = (pl) => ents.some((e) => e && e.platform === pl && String(e.entity_id).startsWith("media_player."));
    const sources = [];
    if (has("youtube_on_tv")) sources.push({ name: "YouTube", integration: "youtube_on_tv" });
    if (has("jellyfin")) sources.push({ name: "Jellyfin", integration: "jellyfin" });
    return { entity, apps: [], sources };
  }

  setConfig(config) {
    if (!config || !config.entity) throw new Error("tv-remote-card: 'entity' (media_player des Fernsehers) fehlt");
    const c = { ...TRC_DEFAULTS, ...config };
    c.remote = c.remote || String(c.entity).replace(/^media_player\./, "remote.");
    c.apps = Array.isArray(config.apps) ? config.apps.filter(Boolean) : [];
    c.sources = Array.isArray(config.sources) ? config.sources.filter(Boolean) : trcLegacySources(config);
    this._config = c;
    this._keys = { ...(TRC_PRESETS[c.preset] || TRC_PRESETS.samsung), ...(c.keys || {}) };
    this._reg = null;
    this._built = false;
    if (this._hass) {
      this._build();
      this._update();
    }
  }

  set hass(hass) {
    this._hass = hass;
    if (!this._config) return;
    if (!this._built) this._build();
    this._update();
  }

  getCardSize() {
    return 12;
  }

  getGridOptions() {
    return { columns: "full", min_columns: 6 };
  }

  connectedCallback() {
    if (this._np && this._np.duration && this._np.playing) this._ticker(true);
  }

  disconnectedCallback() {
    this._boost(false);
    this._stopRepeat();
    this._ticker(false);
    clearTimeout(this._tt);
    clearTimeout(this._wt);
    clearTimeout(this._qt);
    this._qt = null;
    this._q = [];
    this._tpEnd(null, true);
  }

  get _st() {
    return this._hass && this._hass.states[this._config.entity];
  }

  get _on() {
    const s = this._st;
    return !!s && TRC_ON.includes(s.state);
  }

  // An – oder gerade über die Karte eingeschaltet (Home Assistant meldet das erst ein paar Sekunden später)
  get _live() {
    return this._on || Date.now() < (this._wakeUntil || 0);
  }

  // SamsungTV Smart vorhanden → echtes Halten + Texteingabe + App-Erkennung
  get _smart() {
    return this._config.smart_entity || null;
  }

  _key(name) {
    return (this._keys && this._keys[name]) || "";
  }

  _$(sel) {
    return this.shadowRoot.querySelector(sel);
  }

  _build() {
    const c = this._config;
    const smart = !!this._smart;
    const samsung = (c.preset || "samsung") === "samsung";
    const okHold = smart || !samsung;
    this._holdHint = okHold ? "Halten = langes OK" : "Halten = Optionen";
    const btn = (cls, attrs, icon) => `<button class="${cls}" ${attrs}><ha-icon icon="${icon}"></ha-icon></button>`;
    const corner = (pos, key, icon, label) => {
      if (!this._key(key)) return "";
      const b = btn("btn", `data-k="${key}" aria-label="${label}"`, icon);
      const l = `<span>${label}</span>`;
      return `<div class="corner ${pos}">${pos.startsWith("top") ? l + b : b + l}</div>`;
    };
    const apps = c.apps
      .map(
        (a, i) =>
          `<button class="app" data-act="app" data-i="${i}" aria-label="${trcEsc(a.name)} starten" style="--c:${trcEsc(a.color || "#6c5cff")}">` +
          `<span class="app-ic"><ha-icon icon="${trcEsc(a.icon || "mdi:application")}"></ha-icon></span>` +
          `<span class="app-lbl">${trcEsc(a.name)}</span></button>`
      )
      .join("");
    const channels =
      c.show_channel && (this._key("ch_up") || this._key("ch_down"))
        ? `<div class="chrow">
        <button class="chip" data-k="ch_down" data-repeat aria-label="Kanal runter"><ha-icon icon="mdi:chevron-down"></ha-icon>Kanal</button>
        <button class="chip" data-k="ch_up" data-repeat aria-label="Kanal hoch"><ha-icon icon="mdi:chevron-up"></ha-icon>Kanal</button>
      </div>`
        : "";

    this.shadowRoot.innerHTML = `<style>${TRC_STYLE}</style>
<ha-card>
  <header class="head">
    <div class="title">
      <div class="name"></div>
      <div class="sub"><span class="pill"><i class="dot"></i><span class="st">…</span></span><span class="pill apill"><ha-icon icon="mdi:speaker"></ha-icon><span class="an"></span></span><span class="area"></span></div>
    </div>
    <button class="np" data-act="np" aria-label="Jetzt läuft auf- oder zuklappen">
      <span class="np-art"><ha-icon icon="mdi:play-circle-outline"></ha-icon></span>
      <span class="np-txt"><span class="np-t"></span><span class="np-s"></span></span>
      <span class="np-open"><ha-icon icon="mdi:chevron-down"></ha-icon></span>
    </button>
    ${btn("btn power", 'data-act="power" aria-label="Ein/Aus"', "mdi:power")}
  </header>
  <div class="np-bar"><i></i></div>
  ${apps ? `<div class="apps">${apps}</div>` : ""}
  <div class="seg" role="group" aria-label="Steuerung" style="--n:${smart ? 3 : 2}">
    <i class="seg-ind"></i>
    <button class="seg-b" data-mode="dpad"><ha-icon icon="mdi:gamepad-circle-outline"></ha-icon>Steuerkreuz</button>
    <button class="seg-b" data-mode="touch"><ha-icon icon="mdi:gesture-swipe"></ha-icon>Touchpad</button>
    ${smart ? '<button class="seg-b" data-mode="keys"><ha-icon icon="mdi:keyboard-outline"></ha-icon>Tastatur</button>' : ""}
  </div>
  <div class="ctrl">
    <div class="pad">
      ${corner("top left", "source", "mdi:import", "Quelle")}
      ${corner("top right", "menu", "mdi:cog-outline", "Einstellungen")}
      ${corner("bottom left", "back", "mdi:arrow-u-left-top", "Zurück")}
      ${corner("bottom right", "home", "mdi:home-outline", "Home")}
      <div class="ring"><div class="dpad">
        ${btn("q up", 'data-k="up" data-repeat aria-label="Hoch"', "mdi:chevron-up")}
        ${btn("q right", 'data-k="right" data-repeat aria-label="Rechts"', "mdi:chevron-right")}
        ${btn("q down", 'data-k="down" data-repeat aria-label="Runter"', "mdi:chevron-down")}
        ${btn("q left", 'data-k="left" data-repeat aria-label="Links"', "mdi:chevron-left")}
        <button class="ok" data-k="ok" ${okHold ? "data-hold" : ""} aria-label="OK">OK</button>
      </div></div>
      <div class="panel tp" aria-label="Touchpad">
        <ha-icon class="tp-arr up" icon="mdi:chevron-up"></ha-icon>
        <ha-icon class="tp-arr down" icon="mdi:chevron-down"></ha-icon>
        <ha-icon class="tp-arr left" icon="mdi:chevron-left"></ha-icon>
        <ha-icon class="tp-arr right" icon="mdi:chevron-right"></ha-icon>
        <div class="tp-hint"><ha-icon icon="mdi:gesture-swipe"></ha-icon><span>Wischen = Pfeile · Tippen = OK</span><span class="tp-hold">${this._holdHint}</span></div>
        <div class="tp-dot"></div>
      </div>
      ${
        smart
          ? `<div class="panel kb" aria-label="Tastatur">
        <div class="kb-in">
          <div class="kb-hint"><ha-icon icon="mdi:information-outline"></ha-icon><span>Erst am TV ein Eingabefeld öffnen</span></div>
          <form class="kb-row" autocomplete="off">
            <input type="text" enterkeyhint="send" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Text für den Fernseher …" aria-label="Text">
            ${btn("btn send accent", 'type="submit" aria-label="Text senden"', "mdi:send")}
          </form>
          <div class="kb-keys">
            <button class="chip" data-k="ok"><ha-icon icon="mdi:keyboard-return"></ha-icon>OK</button>
            <button class="chip" data-k="back"><ha-icon icon="mdi:keyboard-close-outline"></ha-icon>Schließen</button>
          </div>
        </div>
      </div>`
          : ""
      }
    </div>
    <div class="mid">
      <div class="vol">
        ${btn("vb", 'data-k="vol_down" data-repeat="accel" aria-label="Leiser"', "mdi:minus")}
        <button class="vm mute" data-act="mute" aria-label="Stumm schalten"><b class="vol-n">${TRC_NBSP}</b><ha-icon icon="mdi:volume-off"></ha-icon></button>
        ${btn("vb", 'data-k="vol_up" data-repeat="accel" aria-label="Lauter"', "mdi:plus")}
      </div>
      <div class="media">
        ${btn("btn rw", 'data-act="rw" aria-label="Zurückspulen"', "mdi:rewind")}
        ${btn("btn play accent", 'data-act="playpause" aria-label="Play/Pause"', "mdi:play-pause")}
        ${btn("btn ff", 'data-act="ff" data-hold="boost" aria-label="Vorspulen"', "mdi:fast-forward")}
      </div>
    </div>
    ${channels}
  </div>
  <div class="pl" aria-label="Jetzt läuft">
    <div class="pl-bg"></div>
    <div class="pl-top"><span class="pl-k">Jetzt läuft</span><button class="pl-speed" data-act="speed" aria-label="Wiedergabetempo ändern"><ha-icon icon="mdi:speedometer"></ha-icon><span class="pl-sp">1×</span></button></div>
    <div class="pl-art"></div>
    <div class="pl-hint"><ha-icon icon="mdi:gesture-tap-hold"></ha-icon>Bild gedrückt halten = 2× Tempo</div>
    <div class="pl-t"></div>
    <div class="pl-s"></div>
    <div class="pl-seek">
      <input class="pl-range" type="range" min="0" max="100" step="1" value="0" aria-label="Position">
      <div class="pl-times"><span class="pl-cur">0:00</span><span class="pl-rem">0:00</span></div>
    </div>
    <div class="pl-ctl">
      ${btn("btn pl-rw", 'data-act="rw" aria-label="Zurückspulen"', "mdi:rewind-10")}
      ${btn("btn play pl-pp accent", 'data-act="playpause" aria-label="Play/Pause"', "mdi:play-pause")}
      ${btn("btn pl-ff", 'data-act="ff" data-hold="boost" aria-label="Vorspulen"', "mdi:fast-forward-10")}
    </div>
  </div>
  <div class="boost-pill" aria-hidden="true"><ha-icon icon="mdi:fast-forward"></ha-icon>2×</div>
  <div class="toast" role="status" aria-live="polite"></div>
</ha-card>`;
    this._bind();
    this._bindTouch();
    this._bindModes();
    this._bindTouchpad();
    this._bindKeyboard();
    this._bindPlayer();
    this._built = true;
  }

  _update() {
    const card = this._$("ha-card");
    if (!card) return;
    const s = this._st;
    const a = (s && s.attributes) || {};
    const on = this._on;
    const live = this._live;
    const unavail = !s || s.state === "unavailable" || s.state === "unknown";
    card.classList.toggle("is-on", live);
    card.classList.toggle("is-off", !live);
    card.classList.toggle("is-unavail", unavail && !live);

    this._text(".name", this._config.name || a.friendly_name || this._config.entity);
    this._text(".st", on ? "An" : live ? "Startet …" : unavail ? "Offline" : "Aus");
    this._text(".area", this._config.subtitle !== undefined ? String(this._config.subtitle) : this._area());

    // Fernseher aus, Audiogerät aktiv: Lautstärke und Wiedergabe laufen über das Audiogerät
    const audio = live ? null : this._audioSt();
    card.classList.toggle("audio-on", !!audio);
    this._text(".an", (this._config.audio && this._config.audio.name) || "Audio");
    let muted = false;
    let vol = null;
    if (on) {
      muted = !!a.is_volume_muted;
      if (typeof a.volume_level === "number") vol = Math.round(a.volume_level * 100);
    } else if (audio) {
      const lv = this._audioLevel(audio);
      if (lv !== null) vol = Math.round(lv * 100);
      muted = audio.attributes.is_volume_muted === true || lv === 0;
    }
    this._text(".vol-n", vol !== null ? String(vol) : TRC_NBSP);
    const m = this._$(".mute");
    if (m) m.classList.toggle("active", muted);

    this._updateNp();

    const p = this._pending;
    if (p && on && !p.timer) {
      if (Date.now() - p.t < 45000) {
        p.timer = setTimeout(() => {
          this._pending = null;
          this._launchNow(p.app);
        }, 3500);
      } else this._pending = null;
    }
  }

  _text(sel, v) {
    const el = this._$(sel);
    if (el && el.textContent !== v) el.textContent = v;
  }

  _icon(sel, icon) {
    const el = this._$(sel);
    if (el && el.getAttribute("icon") !== icon) el.setAttribute("icon", icon);
  }

  _area() {
    const h = this._hass;
    const ent = h.entities && h.entities[this._config.entity];
    let id = ent && ent.area_id;
    if (!id && ent && ent.device_id && h.devices && h.devices[ent.device_id]) id = h.devices[ent.device_id].area_id;
    return (id && h.areas && h.areas[id] && h.areas[id].name) || "";
  }

  // ---------- Jetzt läuft
  // Player je Wiedergabedienst und deren Tempo-Entitäten (neu nur, wenn sich hass.entities ändert)
  _scan() {
    const h = this._hass;
    const c = this._config;
    if (this._reg && this._reg.ref === h.entities) return this._reg;
    const ents = h.entities ? Object.values(h.entities).filter(Boolean) : null;
    const isMp = (id) => String(id).startsWith("media_player.");
    const speedDom = new RegExp(`^(${TRC_SPEED_DOMAINS.join("|")})\\.`);
    const autoSpeed = (id) => {
      const dev = ents && h.entities[id] && h.entities[id].device_id;
      if (!dev) return null;
      const e = ents.find(
        (x) =>
          x.device_id === dev &&
          speedDom.test(x.entity_id) &&
          (x.translation_key === "playback_speed" || /_playback_(speed|rate)(_\d+)?$/.test(x.entity_id))
      );
      return e ? e.entity_id : null;
    };
    const reg = { ref: h.entities, src: [] };
    for (const s of c.sources) {
      let ids = [];
      if (s.entity) ids = [s.entity];
      else if (s.integration && ents) ids = ents.filter((e) => e.platform === s.integration && isMp(e.entity_id)).map((e) => e.entity_id);
      else if (s.integration) ids = Object.keys(h.states).filter(isMp);
      const speed = {};
      if (s.speed_entity !== "none") {
        for (const id of ids) {
          const sp = (s.speed_entity && s.speed_entity !== "auto" ? s.speed_entity : autoSpeed(id)) || c.speed_entity || null;
          if (sp) speed[id] = sp;
        }
      }
      reg.src.push({ ids, speed });
    }
    this._reg = reg;
    return reg;
  }

  // Laufende App: null = unbekannt, id "" = TV/HDMI bzw. keine bekannte App
  _runningApp() {
    const h = this._hass;
    const sm = this._smart && h.states[this._smart];
    const st = sm || h.states[this._config.entity];
    if (!st || !TRC_ON.includes(st.state)) return null;
    const id = st.attributes.app_id;
    const name = st.attributes.app_name || st.attributes.source || "";
    if (!id) return sm ? { id: "", name: "" } : null;
    if (id === "TV/HDMI" || /^(TV|HDMI)/.test(name)) return { id: "", name: "" };
    const app = this._config.apps.find((a) => a.app_id === id);
    return { id, name: (app && app.name) || name || id };
  }

  _appIdFor(ref) {
    if (!ref) return null;
    const a = this._config.apps.find((x) => x.name === ref || x.app_id === ref);
    return a ? a.app_id : ref;
  }

  // Aktivster Player eines Wiedergabedienstes (laufend vor pausiert, dann der zuletzt geänderte)
  _pick(s, r) {
    const h = this._hass;
    let best = null;
    for (const id of r.ids) {
      const st = h.states[id];
      if (!trcActive(st)) continue;
      if (s.match_name && trcNorm(st.attributes.friendly_name) !== trcNorm(s.match_name)) continue;
      if (s.match_source && trcNorm(st.attributes.source) !== trcNorm(s.match_source)) continue;
      if (!best || trcRank(st) > trcRank(best) || (trcRank(st) === trcRank(best) && st.last_updated > best.last_updated)) best = st;
    }
    return best;
  }

  // Fernseher aus: Dienste mit when_off, sonst das Audiogerät selbst
  _audioNp() {
    const audio = this._audioSt();
    if (!audio) return null;
    const c = this._config;
    const reg = this._scan();
    for (let i = 0; i < c.sources.length; i++) {
      const s = c.sources[i];
      if (!s.when_off) continue;
      const best = this._pick(s, reg.src[i]);
      if (best) return this._mkNp(best, s, null, reg.src[i].speed[best.entity_id] || null);
    }
    if (trcActive(audio) && audio.attributes.media_title) return this._mkNp(audio, { name: c.audio.name || "Audio" }, null, null);
    return null;
  }

  _findNp() {
    if (!this._live) return this._audioNp();
    const c = this._config;
    const reg = this._scan();
    const run = this._runningApp();
    // Pausiertes ignorieren, wenn am TV inzwischen eine andere App (oder TV/HDMI) im Vordergrund ist
    const front = (st, appId) => st.state !== "paused" || !run || !appId || run.id === appId;
    const cands = [];
    c.sources.forEach((s, i) => {
      const r = reg.src[i];
      const best = this._pick(s, r);
      if (!best) return;
      const appId = this._appIdFor(s.app);
      if (front(best, appId)) cands.push(this._mkNp(best, s, appId, r.speed[best.entity_id] || null));
    });
    // Was in der App im Vordergrund läuft, gewinnt; sonst das, was nicht pausiert ist
    const fg = (n) => !!(run && run.id && n.appId === run.id);
    const best = cands.find((n) => n.playing && fg(n)) || cands.find((n) => n.playing) || cands.find(fg) || cands[0];
    if (best) return best;
    // Sonst nur der Name der laufenden App
    if (run && run.id) return { kind: "app", label: run.name, title: run.name || "App", appId: run.id, duration: 0, seekable: false };
    return null;
  }

  _mkNp(st, s, appId, speedEntity) {
    const a = st.attributes;
    const h = this._hass;
    const plat = (h.entities && h.entities[st.entity_id] && h.entities[st.entity_id].platform) || "";
    let sub = "";
    if (a.media_series_title) {
      const se = a.media_season ? `S${a.media_season}` : "";
      const ep = a.media_episode ? `E${a.media_episode}` : "";
      sub = [a.media_series_title, se + ep].filter(Boolean).join(" · ");
    } else if (a.media_content_type === "movie") sub = "Film";
    else sub = a.media_artist || a.media_album_artist || a.media_channel || a.media_album_name || "";
    const duration = Number(a.media_duration) || 0;
    let art = a.entity_picture || a.entity_picture_local || null;
    let artBig = null;
    // YouTube: 16:9-Vorschaubilder statt des 4:3-Bilds mit schwarzen Balken
    const m = /(?:ytimg\.com|img\.youtube\.com)\/vi\/([\w-]{11})\//.exec(art || "");
    const vid = m ? m[1] : plat === "youtube_on_tv" && /^[\w-]{11}$/.test(a.media_content_id || "") ? a.media_content_id : null;
    if (vid) {
      art = `https://i.ytimg.com/vi/${vid}/mqdefault.jpg`;
      artBig = `https://i.ytimg.com/vi/${vid}/hq720.jpg`;
    }
    const sp = speedEntity && h.states[speedEntity];
    return {
      kind: a.media_content_type === "music" || plat === "spotify" ? "music" : "video",
      label: s.name || a.friendly_name || "",
      appId: appId || null,
      entity: st.entity_id,
      st,
      playing: st.state !== "paused",
      moving: st.state === "playing",
      title: a.media_title || s.name || a.friendly_name || "",
      sub,
      art,
      artBig,
      duration,
      seekable: duration > 0 && ((a.supported_features || 0) & 2) === 2,
      speedEntity: speedEntity || null,
      rate: sp ? trcSpeedVal(sp.state) : 1,
    };
  }

  // Aktuelle Position, hochgerechnet seit dem letzten Update (mit Wiedergabetempo)
  _npPos(np) {
    if (!np || !np.st) return 0;
    const a = np.st.attributes;
    const rate = this._boosting && this._boosting.ent === np.speedEntity ? 2 : np.rate || 1;
    const sk = this._seek;
    if (sk && sk.entity === np.entity) {
      const upd = Date.parse(a.media_position_updated_at || 0);
      if (upd > sk.t + 1000 || Date.now() - sk.t > 12000) this._seek = null;
      else return Math.min(np.duration, sk.pos + (np.moving ? ((Date.now() - sk.t) / 1000) * rate : 0));
    }
    let pos = Number(a.media_position) || 0;
    if (np.moving && a.media_position_updated_at) pos += ((Date.now() - Date.parse(a.media_position_updated_at)) / 1000) * rate;
    return Math.max(0, Math.min(np.duration || pos, pos));
  }

  _updateNp() {
    const card = this._$("ha-card");
    const np = this._findNp();
    this._np = np;
    const has = !!np;
    const prog = has && np.duration > 0;
    card.classList.toggle("has-np", has);
    card.classList.toggle("has-prog", prog);
    if (!prog && card.classList.contains("pl-open")) card.classList.remove("pl-open");

    if (has) {
      const npBtn = this._$(".np");
      npBtn.classList.toggle("static", !prog);
      this._text(".np-t", np.title);
      if (!prog) {
        const s = this._$(".np-s");
        const html = np.kind === "app" ? "läuft gerade" : `<b>${trcEsc(np.label)}</b>${np.sub ? ` · ${trcEsc(np.sub)}` : ""}`;
        if (s._html !== html) s.innerHTML = s._html = html;
      } else this._$(".np-s")._html = null;
      const art = this._$(".np-art");
      const url = np.art ? `url("${String(np.art).replace(/"/g, "%22")}")` : "";
      if (art.style.backgroundImage !== url) art.style.backgroundImage = url;
      art.classList.toggle("img", !!np.art);
      const app = np.kind === "app" ? this._config.apps.find((x) => x.app_id === np.appId) : null;
      art.classList.toggle("appic", !!app);
      if (app) art.style.setProperty("--c", app.color || "#6c5cff");
      const kindIcon = { music: "mdi:music", video: "mdi:play-box-outline" }[np.kind];
      this._icon(".np-art ha-icon", app ? app.icon || "mdi:application" : kindIcon || "mdi:play-circle-outline");
      this._text(".pl-t", np.title);
      this._text(".pl-s", [np.label, np.sub].filter(Boolean).join(" · "));
      this._text(".pl-k", np.st && np.st.state === "buffering" ? "Lädt …" : np.playing ? "Jetzt läuft" : "Pausiert");
      const plArt = this._$(".pl-art");
      const big = np.artBig || np.art;
      if (plArt._src !== big) {
        plArt._src = big;
        plArt.textContent = "";
        if (big) {
          const img = document.createElement("img");
          img.alt = "";
          img.draggable = false;
          const small = np.art;
          let fell = false;
          const fallback = () => {
            if (fell || !small || small === big) return;
            fell = true;
            img.src = small;
          };
          img.addEventListener("error", fallback);
          img.addEventListener("load", () => {
            // YouTube liefert für fehlende Größen ein 120×90-Ersatzbild statt eines Fehlers
            if (img.naturalWidth <= 120) return fallback();
            img.classList.toggle("wide", img.naturalWidth / Math.max(1, img.naturalHeight) > 1.3);
          });
          img.src = big;
          plArt.appendChild(img);
        } else {
          plArt.innerHTML = `<div class="pl-ph"><ha-icon icon="${kindIcon || "mdi:movie-open-outline"}"></ha-icon></div>`;
        }
        this._$(".pl-bg").style.backgroundImage = url;
      }
    }

    // Spul- und Play-Tasten passen sich an die Wiedergabe an
    const seekable = has && np.seekable;
    const step = Number(this._config.seek_step) || 10;
    const stepIcon = [5, 10, 15, 30].includes(step) ? String(step) : "10";
    this._icon(".rw ha-icon", seekable ? `mdi:rewind-${stepIcon}` : "mdi:rewind");
    this._icon(".ff ha-icon", seekable ? `mdi:fast-forward-${stepIcon}` : "mdi:fast-forward");
    this._icon(".pl-rw ha-icon", `mdi:rewind-${stepIcon}`);
    this._icon(".pl-ff ha-icon", `mdi:fast-forward-${stepIcon}`);
    const ppIcon = has && np.entity ? (np.playing ? "mdi:pause" : "mdi:play") : "mdi:play-pause";
    this._icon(".media .play ha-icon", ppIcon);
    this._icon(".pl-pp ha-icon", np && np.playing ? "mdi:pause" : "mdi:play");

    // Tempo: Anzeige im Player und 2× per Halten
    const spSt = has && np.speedEntity && this._hass.states[np.speedEntity];
    card.classList.toggle("has-speed", !!(spSt && spSt.state !== "unavailable"));
    this._text(".pl-sp", trcRate(this._boosting ? 2 : (np && np.rate) || 1));
    const canBoost = this._speedOk();
    card.classList.toggle("can-boost", canBoost);
    this._text(".tp-hold", canBoost ? "Halten = 2× Tempo" : this._holdHint);

    // laufende App in den Kacheln markieren
    const run = this._runningApp();
    const runId = (run && run.id) || null;
    this.shadowRoot.querySelectorAll(".app").forEach((el) => {
      const app = this._config.apps[Number(el.dataset.i)];
      el.classList.toggle("running", !!(runId && app && app.app_id === runId));
    });

    this._tick();
    this._ticker(prog && np.playing);
  }

  _ticker(on) {
    if (on && !this._tk) this._tk = setInterval(() => this._tick(), 1000);
    if (!on && this._tk) {
      clearInterval(this._tk);
      this._tk = null;
    }
  }

  _tick() {
    const np = this._np;
    if (!np || !np.duration) return;
    const pos = this._npPos(np);
    const pct = `${Math.min(100, (pos / np.duration) * 100).toFixed(2)}%`;
    const bar = this._$(".np-bar i");
    if (bar) bar.style.setProperty("--p", pct);
    const rate = this._boosting ? 2 : np.rate || 1;
    const state = (np.playing ? "" : " · pausiert") + (rate !== 1 ? ` · <b>${trcRate(rate)}</b>` : "");
    const sub = this._$(".np-s");
    if (sub) sub.innerHTML = `<b>${trcEsc(np.label)}</b> · ${trcTime(pos)} / ${trcTime(np.duration)}${state}`;
    const r = this._$(".pl-range");
    if (r && !r._drag) {
      if (r.max !== String(Math.round(np.duration))) r.max = String(Math.round(np.duration));
      r.value = String(Math.round(pos));
      r.style.setProperty("--p", pct);
      this._text(".pl-cur", trcTime(pos));
      this._text(".pl-rem", `-${trcTime(np.duration - pos)}`);
    }
  }

  _bindPlayer() {
    const r = this._$(".pl-range");
    const show = () => {
      const np = this._np;
      const max = Number(r.max) || 1;
      const v = Number(r.value);
      r.style.setProperty("--p", `${(v / max) * 100}%`);
      this._text(".pl-cur", trcTime(v));
      if (np) this._text(".pl-rem", `-${trcTime(np.duration - v)}`);
    };
    r.addEventListener("pointerdown", () => (r._drag = true));
    r.addEventListener("input", () => {
      r._drag = true;
      show();
    });
    r.addEventListener("change", () => {
      r._drag = false;
      const np = this._np;
      if (np && np.seekable) this._seekTo(np, Number(r.value));
    });
    ["pointerup", "pointercancel"].forEach((t) => r.addEventListener(t, () => setTimeout(() => (r._drag = false), 300)));

    // Bild gedrückt halten = 2× Tempo (wie das Video in der YouTube-App)
    const art = this._$(".pl-art");
    art.addEventListener("contextmenu", (e) => e.preventDefault());
    art.addEventListener("pointerdown", (e) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      clearTimeout(art._ht);
      art._ht = setTimeout(() => {
        if (this._boost(true)) art._held = true;
      }, 350);
    });
    const end = () => {
      clearTimeout(art._ht);
      if (!art._held) return;
      art._held = false;
      this._boost(false);
    };
    ["pointerup", "pointercancel", "pointerleave"].forEach((t) => art.addEventListener(t, end));
  }

  _togglePlayer(open) {
    const card = this._$("ha-card");
    const np = this._np;
    const want = open === undefined ? !card.classList.contains("pl-open") : open;
    if (want && !(np && np.duration)) return;
    if (want) {
      const head = this._$(".head");
      this._$(".pl").style.top = `${head.offsetTop + head.offsetHeight + 12}px`;
      const inp = this._$(".kb input");
      if (inp) inp.blur();
    }
    card.classList.toggle("pl-open", want);
    this._haptic("selection");
    this._tick();
  }

  _seekTo(np, target) {
    const pos = Math.max(0, Math.min(np.duration - 1, target));
    this._seek = { entity: np.entity, pos, t: Date.now() };
    this._call("media_player", "media_seek", { entity_id: np.entity, seek_position: Math.round(pos) });
    this._tick();
  }

  _seekBy(delta) {
    const np = this._np;
    if (!np || !np.seekable) return;
    this._seekTo(np, this._npPos(np) + delta);
    this._toast(`${delta > 0 ? "+" : "−"}${Math.abs(delta)} s`);
  }

  // ---------- Wiedergabetempo (select, input_select, number, input_number)
  _speedOpt(ent, val) {
    const st = this._hass.states[ent];
    if (!st) return null;
    const dom = ent.split(".")[0];
    if (dom === "number" || dom === "input_number") {
      const min = Number(st.attributes.min ?? 0);
      const max = Number(st.attributes.max ?? 100);
      return val >= min - 1e-9 && val <= max + 1e-9 ? val : null;
    }
    const opts = st.attributes.options || [];
    const o = opts.find((x) => Math.abs(trcSpeedVal(x) - val) < 0.01);
    return o === undefined ? null : o;
  }

  _setSpeed(ent, opt) {
    const dom = ent.split(".")[0];
    if (dom === "number" || dom === "input_number") return this._call(dom, "set_value", { entity_id: ent, value: opt });
    return this._call(dom, "select_option", { entity_id: ent, option: opt });
  }

  _speedOk() {
    const np = this._np;
    const st = np && np.speedEntity && this._hass.states[np.speedEntity];
    return !!(st && np.playing && st.state !== "unavailable" && this._speedOpt(np.speedEntity, 2) !== null);
  }

  // Tippen auf die Tempo-Anzeige: 1× → 1,25× → 1,5× → 2× → 1×
  _cycleSpeed() {
    const np = this._np;
    if (!np || !np.speedEntity || this._boosting) return;
    const ent = np.speedEntity;
    const steps = [1, 1.25, 1.5, 2].map((v) => ({ v, o: this._speedOpt(ent, v) })).filter((x) => x.o !== null);
    if (!steps.length) return;
    const cur = np.rate || 1;
    const next = steps.find((x) => x.v > cur + 0.01) || steps[0];
    this._setSpeed(ent, next.o);
    np.rate = next.v;
    this._text(".pl-sp", trcRate(next.v));
    this._toast(`Tempo ${trcRate(next.v)}`);
    this._tick();
  }

  // 2× Tempo, solange gehalten wird; danach zurück aufs vorherige Tempo
  _boost(on) {
    const card = this._$("ha-card");
    if (on) {
      if (this._boosting || !this._speedOk()) return false;
      const ent = this._np.speedEntity;
      const two = this._speedOpt(ent, 2);
      const prev = this._speedOpt(ent, trcSpeedVal(this._hass.states[ent].state)) ?? this._speedOpt(ent, 1);
      this._boosting = { ent, prev, two };
      const pill = this._$(".boost-pill");
      if (pill && card) {
        const head = this._$(".head");
        const top = card.classList.contains("pl-open")
          ? this._$(".pl").offsetTop + this._$(".pl-art").offsetTop + 10
          : head.offsetTop + head.offsetHeight + 4;
        pill.style.top = `${top}px`;
      }
      if (card) card.classList.add("boost");
      this._haptic("medium");
      if (prev !== two) this._setSpeed(ent, two);
      clearTimeout(this._bt);
      this._bt = setTimeout(() => this._boost(false), 180000);
      this._text(".pl-sp", trcRate(2));
      this._tick();
      return true;
    }
    const b = this._boosting;
    if (!b) return false;
    this._boosting = null;
    clearTimeout(this._bt);
    if (card) card.classList.remove("boost");
    if (b.prev !== null && b.prev !== b.two) {
      this._haptic("light");
      this._setSpeed(b.ent, b.prev);
    }
    this._text(".pl-sp", trcRate((this._np && this._np.rate) || 1));
    this._tick();
    return true;
  }

  // ---------- Modus (Steuerkreuz / Touchpad / Tastatur)
  _modeKey() {
    return `tv-remote-card:mode:${this._config.entity}`;
  }

  _bindModes() {
    let m = this._config.default_mode === "touchpad" ? "touch" : "dpad";
    try {
      const saved = window.localStorage.getItem(this._modeKey());
      if (saved === "touch" || saved === "dpad") m = saved;
    } catch (e) {
      /* kein Speicher verfügbar */
    }
    this._setMode(m, false);
    this.shadowRoot.querySelectorAll(".seg-b").forEach((b) =>
      b.addEventListener("click", () => {
        if (b.dataset.mode === this._mode) return;
        this._haptic("selection");
        this._setMode(b.dataset.mode, true);
        // Tastatur direkt öffnen (muss im selben Tipp passieren, sonst blockt iOS)
        if (b.dataset.mode === "keys") {
          const inp = this._$(".kb input");
          if (inp) inp.focus();
        }
      })
    );
  }

  _setMode(m, save) {
    this._mode = m;
    const card = this._$("ha-card");
    if (card) {
      card.classList.toggle("mode-touch", m === "touch");
      card.classList.toggle("mode-keys", m === "keys");
    }
    this.shadowRoot.querySelectorAll(".seg-b").forEach((b) => {
      const sel = b.dataset.mode === m;
      b.classList.toggle("sel", sel);
      b.setAttribute("aria-pressed", String(sel));
    });
    if (m !== "keys") {
      const inp = this._$(".kb input");
      if (inp && this.shadowRoot.activeElement === inp) inp.blur();
    }
    // Tastatur ist nur für den Moment, gespeichert werden nur Steuerkreuz/Touchpad
    if (save && m !== "keys") {
      try {
        window.localStorage.setItem(this._modeKey(), m);
      } catch (e) {
        /* kein Speicher verfügbar */
      }
    }
  }

  // ---------- Tastatur (SamsungTV Smart)
  _bindKeyboard() {
    const form = this._$(".kb form");
    if (!form) return;
    const inp = form.querySelector("input");
    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const text = inp.value;
      if (!text.trim()) {
        this._toast("Erst Text eingeben", "warn");
        return;
      }
      this._haptic("light");
      this._call("media_player", "play_media", {
        entity_id: this._smart,
        media_content_type: "send_text",
        media_content_id: text,
      }).then((ok) => {
        if (ok === false) return;
        inp.value = "";
        this._toast("Text gesendet");
      });
    });
  }

  // ---------- Langes Drücken
  _hold() {
    this._haptic("medium");
    const c = this._config;
    const ms = Math.max(300, Math.min(5000, Number(c.hold_ms) || 1000));
    if (this._smart) {
      const key = c.hold_key || this._key("ok") || "KEY_ENTER";
      this._call("media_player", "play_media", {
        entity_id: this._smart,
        media_content_type: "send_key",
        media_content_id: `${key},${ms}`,
      });
      this._toast("Langes OK");
    } else if ((c.preset || "samsung") === "samsung") {
      // Ohne SamsungTV Smart: Pfeil runter öffnet bei Samsung das Optionsmenü
      this._queue(c.hold_key || this._key("down"));
      this._toast("Optionen");
    } else {
      const key = c.hold_key || this._key("ok");
      if (key) this._call("remote", "send_command", { entity_id: c.remote, command: key, hold_secs: ms / 1000 });
      this._toast("Langes OK");
    }
    return true;
  }

  // ---------- Touchpad
  _bindTouchpad() {
    const tp = this._$(".tp");
    tp.addEventListener("contextmenu", (e) => e.preventDefault());
    tp.addEventListener("pointerdown", (e) => this._tpDown(e));
    tp.addEventListener("pointermove", (e) => this._tpMove(e));
    ["pointerup", "pointercancel", "lostpointercapture"].forEach((t) => tp.addEventListener(t, (e) => this._tpEnd(e)));
  }

  _tpPos(e) {
    const r = this._$(".tp").getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  _tpDown(e) {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    if (this._tp) return;
    e.preventDefault();
    const tp = this._$(".tp");
    try {
      tp.setPointerCapture(e.pointerId);
    } catch (err) {
      /* ignorieren */
    }
    const p = this._tpPos(e);
    const now = Date.now();
    const st = { id: e.pointerId, x0: p.x, y0: p.y, x: p.x, y: p.y, ax: p.x, ay: p.y, mx: p.x, my: p.y,
      t0: now, lastMove: now, lastRep: 0, moved: false, long: false, steps: 0, dir: null, warned: false };
    this._tp = st;
    tp.classList.add("touching", "pressing");
    this._tpDot(p);
    st.lt = setTimeout(() => {
      if (this._tp === st && !st.moved) {
        st.long = true;
        tp.classList.remove("pressing");
        // Läuft ein Video mit Tempo-Entität: Halten = 2× Tempo, sonst langes OK
        if (this._speedOk()) st.boost = this._boost(true);
        else this._hold();
      }
    }, 550);
    st.rt = setInterval(() => this._tpAuto(st), 80);
  }

  _tpMove(e) {
    const st = this._tp;
    if (!st || e.pointerId !== st.id) return;
    const p = this._tpPos(e);
    st.x = p.x;
    st.y = p.y;
    this._tpDot(p);
    if (Math.hypot(p.x - st.mx, p.y - st.my) > 4) {
      st.mx = p.x;
      st.my = p.y;
      st.lastMove = Date.now();
    }
    if (!st.moved && Math.hypot(p.x - st.x0, p.y - st.y0) > 10) {
      st.moved = true;
      clearTimeout(st.lt);
      this._$(".tp").classList.remove("pressing");
    }
    if (st.long || !st.moved) return;
    const step = Number(this._config.swipe_step) || 34;
    let n = 0;
    let dx = p.x - st.ax;
    let dy = p.y - st.ay;
    while ((Math.abs(dx) >= step || Math.abs(dy) >= step) && n < 6) {
      if (Math.abs(dx) >= Math.abs(dy)) {
        const sgn = Math.sign(dx);
        this._tpStep(st, sgn > 0 ? "right" : "left");
        st.ax += sgn * step;
        st.ay = p.y;
      } else {
        const sgn = Math.sign(dy);
        this._tpStep(st, sgn > 0 ? "down" : "up");
        st.ay += sgn * step;
        st.ax = p.x;
      }
      dx = p.x - st.ax;
      dy = p.y - st.ay;
      n++;
    }
    if (n >= 6) {
      st.ax = p.x;
      st.ay = p.y;
    }
  }

  _tpEnd(e, force) {
    const st = this._tp;
    if (!st || (!force && e && e.pointerId !== st.id)) return;
    this._tp = null;
    clearTimeout(st.lt);
    clearInterval(st.rt);
    if (st.boost) this._boost(false);
    const tp = this._$(".tp");
    if (tp) tp.classList.remove("touching", "pressing");
    if (force || (e && e.type === "pointercancel")) return;
    if (st.long) return;
    const tx = st.x - st.x0;
    const ty = st.y - st.y0;
    if (!st.moved && Date.now() - st.t0 < 550) {
      this._haptic("light");
      this._tpRipple({ x: st.x, y: st.y });
      this._tpKey("ok");
    } else if (st.moved && st.steps === 0 && Math.hypot(tx, ty) >= 16) {
      this._tpStep(st, Math.abs(tx) > Math.abs(ty) ? (tx > 0 ? "right" : "left") : ty > 0 ? "down" : "up");
    }
  }

  // Finger nach dem Wischen am Rand halten = weiter scrollen
  _tpAuto(st) {
    if (this._tp !== st || !st.dir || st.long) return;
    const now = Date.now();
    if (now - st.lastMove < 380 || now - st.lastRep < 170) return;
    const step = Number(this._config.swipe_step) || 34;
    const dist = { up: st.y0 - st.y, down: st.y - st.y0, left: st.x0 - st.x, right: st.x - st.x0 }[st.dir];
    if (dist < step * 2) return;
    st.lastRep = now;
    this._tpStep(st, st.dir, true);
  }

  _tpStep(st, dir, auto) {
    st.steps++;
    st.dir = dir;
    this._tpKey(dir);
    if (!auto) this._haptic("selection");
    const a = this._$(`.tp-arr.${dir}`);
    if (a) {
      a.classList.add("flash");
      clearTimeout(a._ft);
      a._ft = setTimeout(() => a.classList.remove("flash"), 180);
    }
  }

  _tpKey(name) {
    this._queue(this._key(name));
  }

  _tpDot(p) {
    const d = this._$(".tp-dot");
    if (d) d.style.transform = `translate(${p.x}px,${p.y}px)`;
  }

  _tpRipple(p) {
    const tp = this._$(".tp");
    if (!tp) return;
    const r = document.createElement("span");
    r.className = "tp-rip";
    r.style.left = `${p.x}px`;
    r.style.top = `${p.y}px`;
    tp.appendChild(r);
    setTimeout(() => r.remove(), 500);
  }

  // Tasten nacheinander senden (Reihenfolge bleibt erhalten)
  _queue(cmd) {
    if (!cmd) return;
    if (!this._q) this._q = [];
    if (this._q.length >= 8) return;
    this._q.push(cmd);
    if (this._qt) return;
    const run = () => {
      const k = this._q.shift();
      if (!k) {
        this._qt = null;
        return;
      }
      this._call("remote", "send_command", { entity_id: this._config.remote, command: k });
      this._qt = setTimeout(run, 90);
    };
    run();
  }

  // ---------- Tasten
  // Tasten lösen über Pointer-Events aus: Wiederhol-Tasten beim Drücken, alle anderen beim Loslassen.
  // So funktioniert alles auch dann, wenn iOS wegen _bindTouch() keinen Klick mehr schickt.
  _bind() {
    this.shadowRoot.querySelectorAll("[data-k],[data-act]").forEach((el) => {
      const rep = el.hasAttribute("data-repeat");
      const hold = el.hasAttribute("data-hold");
      const boost = el.dataset.hold === "boost";
      el.addEventListener("contextmenu", (e) => e.preventDefault());
      el.addEventListener("pointerdown", (e) => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        clearTimeout(el._pt);
        el.classList.add("pressed");
        el._down = true;
        el._tap = !rep;
        if (hold) {
          el._held = false;
          clearTimeout(el._ht);
          el._ht = setTimeout(
            () => {
              // Ohne 2×-Möglichkeit bleibt Halten ein normaler Tipp
              if (boost && !this._boost(true)) return;
              el._held = true;
              el._tap = false;
              el.classList.add("held");
              if (!boost) this._hold();
            },
            boost ? 400 : 550
          );
        }
        if (!rep) return;
        this._stopRepeat();
        this._press(el, false);
        let n = 0;
        if (el.dataset.repeat === "accel") {
          // Lautstärke: erst ein Schritt pro halbe Sekunde, dann immer schneller bis einer pro Achtelsekunde
          let wait = 500;
          const tick = () => {
            if (++n > 100) return this._stopRepeat();
            this._press(el, true);
            wait = Math.max(125, wait * 0.8);
            this._rt = setTimeout(tick, wait);
          };
          this._rt = setTimeout(tick, wait);
          return;
        }
        this._rt = setTimeout(() => {
          this._ri = setInterval(() => (++n > 50 ? this._stopRepeat() : this._press(el, true)), 150);
        }, 420);
      });
      const end = (e) => {
        if (!el._down) return;
        el._down = false;
        el._last = performance.now();
        if (rep) this._stopRepeat();
        if (hold) clearTimeout(el._ht);
        if (boost && el._held) this._boost(false);
        el._pt = setTimeout(() => el.classList.remove("pressed", "held"), 110);
        // Tipp zählt nur, wenn der Finger auf der Taste losgelassen wird (wie bei einer echten Taste)
        const tap = el._tap && e.type === "pointerup" && this._inside(el, e);
        el._tap = false;
        if (tap) this._press(el, false);
      };
      ["pointerup", "pointerleave", "pointercancel"].forEach((t) => el.addEventListener(t, end));
      // Ein Klick ohne vorherige Zeiger-Geste kommt von der Tastatur oder einer Bedienungshilfe
      el.addEventListener("click", () => {
        if (performance.now() - (el._last || 0) < 800) return;
        this._press(el, false);
      });
    });
  }

  _inside(el, e) {
    const r = el.getBoundingClientRect();
    const pad = 16;
    return e.clientX >= r.left - pad && e.clientX <= r.right + pad && e.clientY >= r.top - pad && e.clientY <= r.bottom + pad;
  }

  // iOS zeigt bei „Tippen und dann halten“ oder Doppeltippen die Text-Lupe – auch über Flächen, die gar
  // nicht auswählbar sind. Auf Tasten, Touchpad und Cover wird die Touch-Geste deshalb abgefangen;
  // auf dem Rest der Karte nur bei einem zweiten schnellen Tipp, damit sich die Seite weiter scrollen lässt.
  // Tastatur-Feld, Senden-Knopf, Moduswahl und Schieberegler bleiben unverändert.
  _bindTouch() {
    const card = this._$("ha-card");
    this._tEnd = 0;
    card.addEventListener(
      "touchstart",
      (e) => {
        if (!e.cancelable) return;
        const t = e.target instanceof Element ? e.target : e.target && e.target.parentElement;
        if (!t || t.closest(".kb,input,form,.seg")) return;
        if (t.closest("[data-k],[data-act],.tp,.pl-art") || performance.now() - this._tEnd < 450) e.preventDefault();
      },
      { passive: false }
    );
    card.addEventListener("touchend", () => (this._tEnd = performance.now()), { passive: true });
  }

  _stopRepeat() {
    clearTimeout(this._rt);
    clearInterval(this._ri);
  }

  _press(el, isRepeat) {
    const act = el.dataset.act;
    const k = el.dataset.k;
    if (act === "power") return this._power();
    if (act === "app") return this._launch(this._config.apps[Number(el.dataset.i)], el);
    if (act === "np") return this._togglePlayer();
    if (!this._live) {
      // Fernseher aus: Lautstärke und Wiedergabe gehen ans Audiogerät, falls eines aktiv ist
      const audio = this._audioSt();
      const forAudio = k === "vol_up" || k === "vol_down" || ["mute", "playpause", "rw", "ff", "speed"].includes(act);
      if (audio && forAudio) {
        if (!isRepeat) this._haptic("light");
        if (k) return this._audioVolume(k === "vol_up" ? 1 : -1);
        return this._media(act);
      }
    }
    // Alles andere geht immer an den Fernseher – auch wenn Home Assistant ihn noch als aus führt.
    // Nach dem Einschalten hinkt der Status ein paar Sekunden hinterher; ist er wirklich aus, passiert einfach nichts.
    if (!isRepeat) this._haptic("light");
    if (k) return this._sendKey(k);
    return this._media(act);
  }

  // Spulen, Stumm, Play/Pause und Tempo – je nachdem für Fernseher oder Audiogerät
  _media(act) {
    const np = this._np;
    const audio = this._live ? null : this._audioSt();
    if (act === "rw" || act === "ff") {
      const step = Number(this._config.seek_step) || 10;
      if (np && np.seekable) return this._seekBy(act === "rw" ? -step : step);
      if (audio) {
        const feats = audio.attributes.supported_features || 0;
        const svc = act === "rw" ? "media_previous_track" : "media_next_track";
        if (feats & (act === "rw" ? 16 : 32)) return this._call("media_player", svc, { entity_id: audio.entity_id });
        return null;
      }
      return this._sendKey(act === "rw" ? "rewind" : "forward");
    }
    if (act === "mute") {
      if (audio) return this._audioMute(audio);
      return this._call("media_player", "volume_mute", {
        entity_id: this._config.entity,
        is_volume_muted: !this._st.attributes.is_volume_muted,
      });
    }
    if (act === "playpause") {
      const target = np && np.entity ? np.entity : audio ? audio.entity_id : this._config.entity;
      return this._call("media_player", "media_play_pause", { entity_id: target });
    }
    if (act === "speed") return this._cycleSpeed();
    return null;
  }

  // ---------- Audiogerät (z. B. Soundbar), solange der Fernseher aus ist
  _audioSt() {
    const a = this._config.audio;
    if (!a || !a.entity || !this._hass) return null;
    const st = this._hass.states[a.entity];
    if (!st || ["off", "unavailable", "unknown", "standby"].includes(st.state)) return null;
    if (a.match_source && trcNorm(st.attributes.source) !== trcNorm(a.match_source)) return null;
    return st;
  }

  // Lautstärke 0…1; kurz nach eigener Änderung gilt der gesendete Wert
  _audioLevel(st) {
    const av = this._av;
    if (av && av.ent === st.entity_id && Date.now() - av.t < 4000) return av.target;
    return typeof st.attributes.volume_level === "number" ? st.attributes.volume_level : null;
  }

  _audioVolume(dir) {
    const st = this._audioSt();
    if (!st) return null;
    const feats = st.attributes.supported_features || 0;
    if (!(feats & 4)) return this._call("media_player", dir > 0 ? "volume_up" : "volume_down", { entity_id: st.entity_id });
    const step = Math.max(1, Math.min(20, Number(this._config.audio.volume_step) || 1)) / 100;
    const cur = this._audioLevel(st) ?? 0;
    const target = Math.round(Math.max(0, Math.min(1, cur + dir * step)) * 100) / 100;
    this._av = { ent: st.entity_id, target, t: Date.now() };
    this._text(".vol-n", String(Math.round(target * 100)));
    this._audioSend(st.entity_id);
    return null;
  }

  // Höchstens alle 300 ms senden (beim Halten hört man es mitlaufen), der letzte Wert kommt immer an
  _audioSend(ent) {
    const send = () => {
      this._avt = null;
      this._avLast = Date.now();
      if (this._av) this._call("media_player", "volume_set", { entity_id: ent, volume_level: this._av.target });
    };
    if (this._avt) return;
    const wait = 300 - (Date.now() - (this._avLast || 0));
    if (wait <= 0) send();
    else this._avt = setTimeout(send, wait);
  }

  _audioMute(st) {
    const feats = st.attributes.supported_features || 0;
    if (feats & 8) return this._call("media_player", "volume_mute", { entity_id: st.entity_id, is_volume_muted: !st.attributes.is_volume_muted });
    if (!(feats & 4)) return null;
    // Ohne Stummschaltung: auf 0 und danach zurück auf den vorherigen Wert
    const cur = this._audioLevel(st) ?? 0;
    const target = cur > 0 ? 0 : this._unmuteTo || 0.2;
    if (cur > 0) this._unmuteTo = cur;
    this._av = { ent: st.entity_id, target, t: Date.now() };
    clearTimeout(this._avt);
    this._avt = null;
    this._avLast = Date.now();
    this._call("media_player", "volume_set", { entity_id: st.entity_id, volume_level: target });
    this._update();
    return null;
  }

  _sendKey(name) {
    const cmd = this._key(name);
    if (cmd) return this._call("remote", "send_command", { entity_id: this._config.remote, command: cmd });
    // Lautstärke ohne eigene Taste: über den Mediaplayer
    if (name === "vol_up" || name === "vol_down")
      return this._call("media_player", name === "vol_up" ? "volume_up" : "volume_down", { entity_id: this._config.entity });
    return null;
  }

  _power() {
    this._haptic("medium");
    if (this._live) {
      this._pending = null;
      this._wakeUntil = 0;
      this._call("media_player", "turn_off", { entity_id: this._config.entity });
      this._toast("Wird ausgeschaltet …");
    } else if (this._turnOn()) {
      this._toast("Wird eingeschaltet …");
    }
  }

  _turnOn() {
    const s = this._st;
    const feats = (s && s.attributes.supported_features) || 0;
    if (feats & 128) {
      this._call("media_player", "turn_on", { entity_id: this._config.entity });
    } else if (this._config.mac) {
      const data = { mac: this._config.mac };
      if (this._config.broadcast_address) data.broadcast_address = this._config.broadcast_address;
      this._call("wake_on_lan", "send_magic_packet", data);
    } else {
      this._haptic("failure");
      this._toast("Einschalten ist nicht eingerichtet", "err");
      return false;
    }
    // Ab jetzt gilt der Fernseher als „startet“: Tasten gehen sofort an ihn, statt aufs „An“ zu warten
    this._wakeUntil = Date.now() + 25000;
    clearTimeout(this._wkt);
    this._wkt = setTimeout(() => this._update(), 25100);
    this._update();
    clearTimeout(this._wt);
    this._wt = setTimeout(() => {
      if (!this._on) this._toast("Keine Reaktion – lässt sich der Fernseher übers Netzwerk einschalten?", "warn");
    }, 20000);
    return true;
  }

  _launch(app, el) {
    if (!app) return;
    this._haptic("light");
    if (el) {
      el.classList.remove("launch");
      void el.offsetWidth;
      el.classList.add("launch");
    }
    if (this._on) return this._launchNow(app);
    if (this._turnOn()) {
      this._pending = { app, t: Date.now() };
      this._toast(`Wird eingeschaltet … dann startet ${app.name}`);
    }
  }

  _launchNow(app) {
    if (app.source) {
      this._call("media_player", "select_source", { entity_id: this._config.entity, source: app.source });
    } else {
      this._call("media_player", "play_media", {
        entity_id: this._config.entity,
        media_content_type: app.type || "app",
        media_content_id: app.app_id,
      });
    }
    this._toast(`${app.name} wird gestartet`);
  }

  // Liefert true bei Erfolg, false bei Fehler (Fehler wird als Toast gezeigt)
  _call(domain, service, data) {
    return Promise.resolve(this._hass.callService(domain, service, data)).then(
      () => true,
      (e) => {
        this._haptic("failure");
        this._toast((e && e.message) || "Aktion fehlgeschlagen", "err");
        return false;
      }
    );
  }

  _toast(msg, kind = "") {
    const t = this._$(".toast");
    if (!t) return;
    t.textContent = msg;
    t.className = `toast show ${kind}`;
    clearTimeout(this._tt);
    this._tt = setTimeout(() => (t.className = "toast"), kind ? 3200 : 2200);
  }

  _haptic(type) {
    window.dispatchEvent(new CustomEvent("haptic", { detail: type }));
    const inApp = window.externalApp || (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.externalBus);
    if (!inApp && navigator.vibrate) {
      try {
        navigator.vibrate(type === "medium" ? 18 : 8);
      } catch (e) {
        /* ignorieren */
      }
    }
  }
}

/* ===================================================================================
 * Visueller Editor
 * =================================================================================== */
const TRC_SPEED_SELECTOR = { entity: { domain: TRC_SPEED_DOMAINS } };

const TRC_ED_STYLE = `
:host{display:block}
.ed{display:flex;flex-direction:column;gap:12px}
details.sec{border:1px solid var(--divider-color,rgba(127,127,127,.3));border-radius:12px;background:var(--card-background-color,transparent)}
details.sec>summary{list-style:none;cursor:pointer;display:flex;align-items:center;gap:10px;padding:13px 14px;font-weight:500;font-size:15px;
  color:var(--primary-text-color);user-select:none}
details.sec>summary::-webkit-details-marker{display:none}
details.sec>summary ha-icon{color:var(--secondary-text-color)}
details.sec>summary .cnt{margin-left:auto;font-size:12px;color:var(--secondary-text-color)}
details.sec>summary::after{content:"";width:7px;height:7px;margin:0 4px 0 10px;border-right:2px solid var(--secondary-text-color);
  border-bottom:2px solid var(--secondary-text-color);transform:rotate(45deg) translateY(-2px);transition:transform .2s}
details.sec>summary:not(:has(.cnt))::after{margin-left:auto}
details.sec[open]>summary::after{transform:rotate(-135deg) translateY(-2px)}
.body{display:flex;flex-direction:column;gap:14px;padding:2px 14px 16px}
.hint{font-size:12.5px;line-height:1.45;color:var(--secondary-text-color)}
ha-selector{display:block}
.row2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
.row2>*{min-width:0}
.item{border:1px solid var(--divider-color,rgba(127,127,127,.3));border-radius:10px;padding:8px 12px 14px;display:flex;flex-direction:column;gap:12px}
.item-h{display:flex;align-items:center;gap:4px;min-height:36px}
.item-h .t{flex:1;min-width:0;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--primary-text-color)}
.ib{width:34px;height:34px;border:0;border-radius:50%;background:none;color:var(--secondary-text-color);cursor:pointer;
  display:flex;align-items:center;justify-content:center;--mdc-icon-size:20px}
.ib:hover{background:rgba(127,127,127,.15)}
.ib[disabled]{opacity:.3;cursor:default;background:none}
.ib.del:hover{color:var(--error-color,#db4437)}
.add{align-self:flex-start;display:flex;align-items:center;gap:8px;height:36px;padding:0 16px 0 12px;border-radius:18px;border:0;cursor:pointer;
  background:rgba(var(--rgb-primary-color,3,169,244),.12);color:var(--primary-color);font:inherit;font-weight:500;font-size:14px;--mdc-icon-size:20px}
.add:hover{background:rgba(var(--rgb-primary-color,3,169,244),.2)}
.color{display:flex;align-items:center;gap:12px;color:var(--primary-text-color);font-size:14px;cursor:pointer}
.color input{width:46px;height:32px;padding:0;border:1px solid var(--divider-color,rgba(127,127,127,.3));border-radius:8px;background:none;cursor:pointer}
.fb{display:flex;flex-direction:column;gap:4px;font-size:12px;color:var(--secondary-text-color)}
.fb.chk{flex-direction:row;align-items:center;gap:8px;font-size:14px;color:var(--primary-text-color)}
.fb input,.fb select{font:inherit;font-size:14px;padding:9px 10px;border-radius:6px;border:1px solid var(--divider-color,rgba(127,127,127,.4));
  background:var(--card-background-color,#fff);color:var(--primary-text-color)}
`;

class TvRemoteCardEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this._config = {};
    this._fields = [];
    this._titles = [];
    this._open = new Set(["Fernseher"]);
  }

  setConfig(config) {
    this._config = JSON.parse(JSON.stringify(config || {}));
    if (!this._ready) return;
    if (this._sig() !== this._builtSig) this._render();
    else this._sync();
  }

  set hass(hass) {
    this._hass = hass;
    for (const f of this._fields) if (f.el.localName === "ha-selector") f.el.hass = hass;
  }

  connectedCallback() {
    if (this._loading) return;
    this._loading = true;
    this._loadComponents().then(() => {
      this._ready = true;
      this._render();
    });
  }

  // ha-selector stammt aus Home Assistant und wird bei Bedarf über einen eingebauten Karteneditor nachgeladen
  async _loadComponents() {
    if (customElements.get("ha-selector")) return;
    try {
      if (window.loadCardHelpers) {
        const helpers = await window.loadCardHelpers();
        const card = await helpers.createCardElement({ type: "tile", entity: "sun.sun" });
        if (card && card.constructor && card.constructor.getConfigElement) await card.constructor.getConfigElement();
      }
    } catch (e) {
      /* dann eben die einfachen Eingabefelder */
    }
    if (!customElements.get("ha-selector")) {
      await Promise.race([customElements.whenDefined("ha-selector"), new Promise((r) => setTimeout(r, 2500))]);
    }
  }

  _sig() {
    const c = this._config;
    return `${(c.apps || []).length}|${(c.sources || []).length}`;
  }

  _get(path) {
    let v = this._config;
    for (const p of path) {
      if (v === undefined || v === null) return undefined;
      v = v[p];
    }
    return v;
  }

  _default(path) {
    if (path.length === 1 && path[0] in TRC_DEFAULTS) return TRC_DEFAULTS[path[0]];
    return TRC_NESTED_DEFAULTS[path.join(".")];
  }

  _value(path) {
    const v = this._get(path);
    return v === undefined ? this._default(path) : v;
  }

  _set(path, value) {
    const cfg = JSON.parse(JSON.stringify(this._config));
    let obj = cfg;
    for (let i = 0; i < path.length - 1; i++) {
      if (obj[path[i]] === undefined || obj[path[i]] === null) obj[path[i]] = typeof path[i + 1] === "number" ? [] : {};
      obj = obj[path[i]];
    }
    const k = path[path.length - 1];
    const isDefault = this._default(path) !== undefined && value === this._default(path);
    if (value === undefined || value === null || value === "" || value === false || isDefault) delete obj[k];
    else obj[k] = value;
    // Leere Unterbereiche (z. B. audio: {}) ganz entfernen
    if (path.length === 2 && typeof path[1] !== "number" && obj && !Array.isArray(obj) && !Object.keys(obj).length) delete cfg[path[0]];
    this._config = cfg;
    this._syncTitles();
    this._fire();
  }

  _fire() {
    this.dispatchEvent(new CustomEvent("config-changed", { detail: { config: this._config }, bubbles: true, composed: true }));
  }

  _render() {
    const root = this.shadowRoot;
    root.innerHTML = `<style>${TRC_ED_STYLE}</style><div class="ed"></div>`;
    const ed = root.querySelector(".ed");
    this._fields = [];
    this._titles = [];
    const c = this._config;
    const apps = c.apps || [];
    const sources = c.sources || [];

    const tv = this._section(ed, "Fernseher", "mdi:television");
    this._field(tv, ["entity"], { entity: { domain: "media_player" } }, "Fernseher (Mediaplayer)");
    this._field(tv, ["remote"], { entity: { domain: "remote" } }, "Fernbedienung (remote) – leer = gleicher Name wie der Fernseher");
    this._field(tv, ["preset"], { select: { mode: "dropdown", options: TRC_PRESET_OPTIONS } }, "Tastenbelegung");
    this._field(tv, ["smart_entity"], { entity: { domain: "media_player" } }, "SamsungTV Smart (optional): Tastatur, langes Drücken, laufende App");
    this._field(tv, ["name"], { text: {} }, "Name (optional)");
    this._field(tv, ["mac"], { text: {} }, "MAC-Adresse für Wake-on-LAN (optional)");
    const r2 = document.createElement("div");
    r2.className = "row2";
    tv.appendChild(r2);
    this._field(
      r2,
      ["default_mode"],
      { select: { mode: "dropdown", options: [{ value: "dpad", label: "Steuerkreuz" }, { value: "touchpad", label: "Touchpad" }] } },
      "Start-Ansicht"
    );
    this._field(r2, ["show_channel"], { boolean: {} }, "Kanal-Tasten zeigen");

    const ap = this._section(ed, "Apps", "mdi:apps", apps.length, "Schnellstart-Kacheln. Die App-ID findest du in der Doku deiner TV-Integration.");
    apps.forEach((app, i) =>
      this._item(ap, "apps", i, (box) => {
        const g = document.createElement("div");
        g.className = "row2";
        box.appendChild(g);
        this._field(g, ["apps", i, "name"], { text: {} }, "Name");
        this._field(g, ["apps", i, "app_id"], { text: {} }, "App-ID");
        const g2 = document.createElement("div");
        g2.className = "row2";
        box.appendChild(g2);
        this._field(g2, ["apps", i, "icon"], { icon: {} }, "Symbol");
        this._color(g2, ["apps", i, "color"], "Farbe");
      })
    );
    this._addButton(ap, "App hinzufügen", () => this._add("apps", { name: "", app_id: "", icon: "mdi:application", color: "#6c5cff" }));

    const so = this._section(
      ed,
      "Wiedergabedienste",
      "mdi:play-circle-outline",
      sources.length,
      "Woher „Jetzt läuft“ kommt – zum Beispiel YouTube, Jellyfin oder Spotify. Wähle einen festen Player oder eine Integration: Dann nimmt die Karte deren gerade aktiven Player. Gibt es am selben Gerät eine Tempo-Auswahl, klappt 2× per Halten automatisch."
    );
    sources.forEach((src, i) =>
      this._item(so, "sources", i, (box) => {
        this._field(box, ["sources", i, "name"], { text: {} }, "Name");
        const g = document.createElement("div");
        g.className = "row2";
        box.appendChild(g);
        this._field(g, ["sources", i, "integration"], { integration: {} }, "Integration");
        this._field(g, ["sources", i, "entity"], { entity: { domain: "media_player" } }, "… oder fester Player");
        const g2 = document.createElement("div");
        g2.className = "row2";
        box.appendChild(g2);
        this._field(g2, ["sources", i, "match_name"], { text: {} }, "Nur Player mit Namen");
        this._field(g2, ["sources", i, "match_source"], { text: {} }, "Nur bei Quelle");
        this._field(box, ["sources", i, "app"], () => this._appSelector(), "Gehört zur App (optional)");
        this._field(box, ["sources", i, "speed_entity"], TRC_SPEED_SELECTOR, "Tempo-Entität (optional, sonst automatisch)");
        this._field(box, ["sources", i, "when_off"], { boolean: {} }, "Auch anzeigen, wenn der Fernseher aus ist");
      })
    );
    this._addButton(so, "Wiedergabedienst hinzufügen", () => this._add("sources", { name: "" }));

    const au = this._section(
      ed,
      "Soundbar / Audio",
      "mdi:speaker",
      undefined,
      "Ist der Fernseher aus, steuern Lautstärke, Stumm, Play/Pause und Spulen dieses Gerät – zum Beispiel die Soundbar oder Spotify auf der Soundbar. Läuft der Fernseher, geht alles wie gewohnt an ihn."
    );
    this._field(au, ["audio", "entity"], { entity: { domain: "media_player" } }, "Player");
    const r5 = document.createElement("div");
    r5.className = "row2";
    au.appendChild(r5);
    this._field(r5, ["audio", "name"], { text: {} }, "Name");
    this._field(r5, ["audio", "volume_step"], { number: { min: 1, max: 20, step: 1, mode: "box", unit_of_measurement: "%" } }, "Lautstärke-Schritt");
    this._field(au, ["audio", "match_source"], { text: {} }, "Nur aktiv bei Quelle (z. B. Spotify-Connect-Gerät)");

    const fx = this._section(ed, "Feinheiten", "mdi:tune-variant");
    this._field(fx, ["speed_entity"], TRC_SPEED_SELECTOR, "Tempo-Entität für alle Dienste (optional)");
    const r3 = document.createElement("div");
    r3.className = "row2";
    fx.appendChild(r3);
    this._field(r3, ["seek_step"], { number: { min: 5, max: 60, step: 5, mode: "box", unit_of_measurement: "s" } }, "Spulschritt");
    this._field(r3, ["hold_ms"], { number: { min: 300, max: 5000, step: 100, mode: "box", unit_of_measurement: "ms" } }, "Dauer langes OK");
    const r4 = document.createElement("div");
    r4.className = "row2";
    fx.appendChild(r4);
    this._field(r4, ["swipe_step"], { number: { min: 15, max: 80, step: 1, mode: "box", unit_of_measurement: "px" } }, "Wischweg pro Schritt");
    this._field(r4, ["broadcast_address"], { text: {} }, "Broadcast für Wake-on-LAN");

    this._builtSig = this._sig();
    this._syncTitles();
  }

  _appSelector() {
    const names = (this._config.apps || []).map((a) => a.name).filter(Boolean);
    return {
      select: {
        mode: "dropdown",
        custom_value: true,
        options: [{ value: "", label: "– keine –" }, ...names.map((n) => ({ value: n, label: n }))],
      },
    };
  }

  _section(parent, title, icon, count, hint) {
    const d = document.createElement("details");
    d.className = "sec";
    if (this._open.has(title)) d.open = true;
    d.addEventListener("toggle", () => (d.open ? this._open.add(title) : this._open.delete(title)));
    const cnt = count === undefined ? "" : `<span class="cnt">${count}</span>`;
    d.innerHTML = `<summary><ha-icon icon="${icon}"></ha-icon><span>${title}</span>${cnt}</summary><div class="body">${hint ? `<div class="hint">${trcEsc(hint)}</div>` : ""}</div>`;
    parent.appendChild(d);
    return d.querySelector(".body");
  }

  _item(parent, list, i, fill) {
    const n = (this._config[list] || []).length;
    const box = document.createElement("div");
    box.className = "item";
    box.innerHTML = `<div class="item-h"><span class="t"></span>
      <button class="ib" data-op="up" title="Nach oben" ${i === 0 ? "disabled" : ""}><ha-icon icon="mdi:arrow-up"></ha-icon></button>
      <button class="ib" data-op="down" title="Nach unten" ${i === n - 1 ? "disabled" : ""}><ha-icon icon="mdi:arrow-down"></ha-icon></button>
      <button class="ib del" data-op="del" title="Entfernen"><ha-icon icon="mdi:delete-outline"></ha-icon></button></div>`;
    box.querySelectorAll(".ib").forEach((b) => b.addEventListener("click", () => this._listOp(list, i, b.dataset.op)));
    this._titles.push({ el: box.querySelector(".t"), list, i });
    parent.appendChild(box);
    fill(box);
  }

  _syncTitles() {
    for (const t of this._titles) {
      const item = (this._config[t.list] || [])[t.i] || {};
      t.el.textContent = item.name || (t.list === "apps" ? "Neue App" : "Neuer Wiedergabedienst");
    }
  }

  _addButton(parent, label, fn) {
    const b = document.createElement("button");
    b.className = "add";
    b.innerHTML = `<ha-icon icon="mdi:plus"></ha-icon>${trcEsc(label)}`;
    b.addEventListener("click", fn);
    parent.appendChild(b);
  }

  _add(list, item) {
    const cfg = JSON.parse(JSON.stringify(this._config));
    cfg[list] = [...(cfg[list] || []), item];
    this._config = cfg;
    this._open.add(list === "apps" ? "Apps" : "Wiedergabedienste");
    this._render();
    this._fire();
  }

  _listOp(list, i, op) {
    const cfg = JSON.parse(JSON.stringify(this._config));
    const arr = cfg[list] || [];
    if (op === "del") arr.splice(i, 1);
    else if (op === "up" && i > 0) [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]];
    else if (op === "down" && i < arr.length - 1) [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]];
    else return;
    cfg[list] = arr;
    this._config = cfg;
    this._render();
    this._fire();
  }

  _field(parent, path, selector, label) {
    const sel = typeof selector === "function" ? selector() : selector;
    let el;
    if (customElements.get("ha-selector")) {
      el = document.createElement("ha-selector");
      el.hass = this._hass;
      el.selector = sel;
      el.label = label;
      el.required = false;
      el.addEventListener("value-changed", (ev) => {
        ev.stopPropagation();
        this._set(path, ev.detail.value);
      });
    } else {
      el = this._fallback(sel, label, (v) => this._set(path, v));
    }
    const f = { el, path, selector, sel: JSON.stringify(sel) };
    this._fields.push(f);
    this._apply(f);
    parent.appendChild(el);
    return el;
  }

  // Einfache Eingabefelder, falls ha-selector nicht verfügbar ist
  _fallback(sel, label, onChange) {
    const wrap = document.createElement("label");
    let input;
    if (sel.boolean) {
      wrap.className = "fb chk";
      input = document.createElement("input");
      input.type = "checkbox";
      input.addEventListener("change", () => onChange(input.checked));
      wrap.append(input, document.createTextNode(label));
    } else {
      wrap.className = "fb";
      wrap.append(document.createTextNode(label));
      if (sel.select) {
        input = document.createElement("select");
        for (const o of sel.select.options) {
          const opt = document.createElement("option");
          opt.value = typeof o === "string" ? o : o.value;
          opt.textContent = typeof o === "string" ? o : o.label;
          input.appendChild(opt);
        }
        input.addEventListener("change", () => onChange(input.value));
      } else {
        input = document.createElement("input");
        input.type = sel.number ? "number" : "text";
        if (sel.entity) input.placeholder = [].concat(sel.entity.domain || []).map((d) => `${d}.…`).join(" / ");
        input.addEventListener("change", () => onChange(sel.number ? (input.value === "" ? "" : Number(input.value)) : input.value.trim()));
      }
      wrap.appendChild(input);
    }
    wrap._input = input;
    return wrap;
  }

  _apply(f) {
    const v = this._value(f.path);
    if (f.color) {
      f.el.value = this._hex(v);
      return;
    }
    if (f.el.localName === "ha-selector") {
      if (f.el.value !== v) f.el.value = v;
      return;
    }
    const inp = f.el._input;
    if (!inp) return;
    if (inp.type === "checkbox") inp.checked = !!v;
    else if (document.activeElement !== inp && this.shadowRoot.activeElement !== inp) inp.value = v === undefined || v === null ? "" : v;
  }

  _sync() {
    for (const f of this._fields) {
      if (typeof f.selector === "function" && f.el.localName === "ha-selector") {
        const s = f.selector();
        const js = JSON.stringify(s);
        if (js !== f.sel) {
          f.sel = js;
          f.el.selector = s;
        }
      }
      const focused = f.el.matches && f.el.matches(":focus-within");
      if (!focused) this._apply(f);
    }
    this._syncTitles();
  }

  _hex(v) {
    const s = String(v || "").trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) return `#${s[1]}${s[1]}${s[2]}${s[2]}${s[3]}${s[3]}`.toLowerCase();
    return "#6c5cff";
  }

  _color(parent, path, label) {
    const row = document.createElement("label");
    row.className = "color";
    const inp = document.createElement("input");
    inp.type = "color";
    inp.addEventListener("input", () => this._set(path, inp.value));
    row.append(inp, document.createTextNode(label));
    const f = { el: inp, path, color: true };
    this._fields.push(f);
    this._apply(f);
    parent.appendChild(row);
  }
}

if (!customElements.get("tv-remote-card")) customElements.define("tv-remote-card", TvRemoteCard);
if (!customElements.get("tv-remote-card-editor")) customElements.define("tv-remote-card-editor", TvRemoteCardEditor);
window.customCards = window.customCards || [];
if (!window.customCards.some((c) => c.type === "tv-remote-card")) {
  window.customCards.push({
    type: "tv-remote-card",
    name: "TV Remote Card",
    description: "Fernbedienung mit Touchpad, Tastatur, App-Schnellstart und „Jetzt läuft“ samt 2× Tempo per Halten",
    preview: false,
    documentationURL: "https://github.com/serverzentrale/tv-remote-card",
  });
}
console.info(
  `%c TV-REMOTE-CARD %c v${TRC_VERSION} `,
  "color:#fff;background:#7c5cff;border-radius:4px 0 0 4px;padding:2px 6px",
  "color:#7c5cff;background:#1b1e26;border-radius:0 4px 4px 0;padding:2px 6px"
);
