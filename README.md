# dsh-hector-bell (叮叮叔模拟器)

Rings the Hector bell from *Breaking Bad* / *Better Call Saul* when you press **Enter** to
confirm something in the DeepSeek Harness Web GUI.

## Install

```sh
dsh plugin add github:JackRBlack/dsh-hector-bell
```

Or use **Plugins → Add plugin** and pick the repository, or a Release tarball from
[Releases](https://github.com/JackRBlack/dsh-hector-bell/releases).

## When it rings

| Gesture | Ring |
| --- | --- |
| Enter in the composer with text (send the message) | yes |
| Enter in an approval panel (confirm / allow) | yes |
| Click the composer's send button | yes |
| Click an approval's allow button (including "Allow once" / "Always allow") | yes |
| Click an answer panel's submit / next button | yes |
| Composer that is empty | no |
| Ordinary text field (rename, search, …) | no |
| Shift+Enter (newline) or an IME composition | no |
| Click reject / cancel / stop / skip | no |

A shared `*_primary` button style also counts, so a confirm control whose label this
plugin does not recognize still rings. Enter on a focused button and the click it emits
are treated as one gesture.

## Settings page

Open **Plugins** in the sidebar and open **Hector bell** under **Installed plugins**. The
settings show on that page, below the description and above the component list:

- **Enable the bell** — off keeps the plugin installed but silent.
- **Volume** — 0–100%, applied immediately.
- **Sound** — pick any audio file in `sounds/`.
- **Preview** — play it once at the current volume.
- **Upload audio** — wav / mp3 / ogg / m4a, up to 5 MB; the upload joins the list and is used
  right away.

> DSH 0.3 moved plugin configuration from the tabs under Settings → Plugins to the plugin's
> own page. Version 0.3.0 of this plugin registers through `plugins.bundle.config`, so the
> form lives on **Plugins → Installed plugins → Hector bell**.

Choices are stored in `%DSH_HOME%\hector-bell\config.json` (default `~/.dsh`), so reinstalling
or upgrading the plugin keeps them. The `config` values in `cordis.patch.yml` remain the
initial defaults for a profile that has never saved settings.

## Configuration (cordis.patch.yml)

```yaml
config:
  enabled: true      # initial on/off
  volume: 0.85       # initial volume 0..1
  sound: hector-bell.wav
```

`sound` names a file in this package's `sounds/` directory. Supported extensions are
`.wav`, `.mp3`, `.ogg` and `.m4a`. A choice made in the settings page wins over these
initial values.

## How it works

* `client.js` registers one capture-phase `keydown` listener and plays an `Audio` element.
  It never calls `preventDefault`, so the page keeps its own Enter behavior.
* `index.js` registers one `/hector-bell` prefix route on the Web server. DSH 0.3 admits
  the route itself (default `required` policy) and passes the Peer to the handler, so the
  plugin never calls `connection.admit()` and has no public endpoint. There is no
  model-facing tool and no network access. The settings page applies a change immediately;
  a saved choice wins over the patch defaults.

## Limits

* Works in the DSH desktop app and in a browser on the same host; another machine's speakers
  are not involved, because the sound plays in the GUI process.
* The bell is part of the page. A window that never loaded the plugin stays silent until it
  reloads.
* Browsers can refuse audio before the page sees any user gesture; the first Enter itself
  is that gesture, so a refusal only affects non-Enter playback, which this plugin does
  not have.
* One bell per page. Several open pages ring independently.

## Uninstall

Disable or remove the plugin on the **Plugins** page; the key listener and the routes
are removed with it.
