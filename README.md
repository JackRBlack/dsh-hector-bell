# dsh-hector-bell (叮叮叔模拟器)

Rings the Hector bell from *Breaking Bad* / *Better Call Saul* on the moments you choose in
the DeepSeek Harness Web GUI.

## Install

```sh
dsh plugin add github:JackRBlack/dsh-hector-bell
```

Or use **Plugins → Add plugin** and pick the repository, or a Release tarball from
[Releases](https://github.com/JackRBlack/dsh-hector-bell/releases).

## When it rings

The settings page's **When to ring** section has one switch per moment. The defaults are:

| Moment | Default | Rings when |
| --- | --- | --- |
| I send a message | on | Enter in the composer, or the Send button |
| I confirm or submit | on | Enter or a click on Allow / Submit / Confirm in a permission approval, a question, or a plan review |
| I need to make a choice | on | an approval request, a question, or a plan review starts waiting for you |
| A reply finishes | on | a run ends and the assistant stops, waiting for you (tool steps in between do not ring) |
| A reply fails or is stopped | off | the run ends with an error or because you stopped it |

**Enable the bell** is the master switch. Subagent runs never ring.

Empty composers, ordinary text fields (rename, search, …), Shift+Enter newlines, and IME
composition stay silent; clicking Reject / Cancel / Stop / Skip is never treated as a
confirmation. A shared `*_primary` button style also counts, so a confirm control whose label
this plugin does not recognize still rings. Enter on a focused button and the click it emits
are treated as one gesture, and several moments within 300 ms produce a single ring.

## Settings page

Open **Plugins** in the sidebar and open **Hector bell** under **Installed plugins**. The
settings show on that page, below the description and above the component list:

- **Enable the bell** — off keeps the plugin installed but silent.
- **When to ring** — one checkbox for each moment above.
- **Volume** — 0–100%, applied immediately.
- **Sound** — pick any audio file in `sounds/`.
- **Preview** — play it once at the current volume.
- **Upload audio** — wav / mp3 / ogg / m4a, up to 5 MB; the upload joins the list and is used
  right away.

> DSH 0.3 moved plugin configuration from the tabs under Settings → Plugins to the plugin's
> own page. Since version 0.4.0 this plugin offers the per-moment switches on
> **Plugins → Installed plugins → Hector bell**.

Choices are stored in `%DSH_HOME%\hector-bell\config.json` (default `~/.dsh`), so reinstalling
or upgrading the plugin keeps them. The `config` values in `cordis.patch.yml` remain the
initial defaults for a profile that has never saved settings.

## Configuration (cordis.patch.yml)

```yaml
config:
  enabled: true      # initial on/off
  volume: 0.85       # initial volume 0..1
  sound: hector-bell.wav
  triggers:
    send: true           # I send a message
    confirm: true        # I confirm or submit
    needsChoice: true    # I need to make a choice
    replyDone: true      # A reply finishes
    abnormalEnd: false   # A reply fails or is stopped
```

`sound` names a file in this package's `sounds/` directory. Supported extensions are
`.wav`, `.mp3`, `.ogg` and `.m4a`. A missing or malformed `triggers` entry falls back to the
default shown above. A choice made in the settings page wins over these initial values.

## How it works

* `client.js` recognizes send and confirm gestures with capture-phase `keydown` / `click`
  listeners. **I need to make a choice** and **A reply finishes** come from DSH's Session
  status table (`uiSession.sessionStatus`: `pendingInteraction` and `running`), not from page
  text. Errors come from the `api-session/error` event; a stop comes from the Stop button or
  DSH's double-Escape stop shortcut. The listeners never call `preventDefault`.
* `index.js` registers one `/hector-bell` prefix route on the Web server. DSH 0.3 admits
  the route itself (default `required` policy) and passes the Peer to the handler, so the
  plugin never calls `connection.admit()` and has no public endpoint. There is no
  model-facing tool and no network access. The settings page applies a change immediately;
  a saved choice wins over the patch defaults.

## Limits

* Works in the DSH desktop app and in a browser on the same host; another machine's speakers
  are not involved, because the sound plays in the GUI process.
* Only main Sessions count; subagent runs never ring.
* **A reply finishes** means the whole run has ended: it stays silent while tools are still
  running and rings when the assistant really stops.
* The bell is part of the page. A window that never loaded the plugin stays silent until it
  reloads.
* Browsers can refuse audio that has no user gesture behind it. Send and confirm happen right
  after you operated the page, so they normally work; automatic moments such as **A reply
  finishes** and **I need to make a choice** depend on the browser's autoplay permission for
  this page (normally one interaction with the page is enough).
* One bell per page. Several open pages ring independently.

## Uninstall

Disable or remove the plugin on the **Plugins** page; the listeners and routes are removed
with it.
