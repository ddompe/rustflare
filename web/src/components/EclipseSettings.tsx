import { api, Status } from '../api'
import { ErrorLine, Segmented, Switch, useAction } from './ui'
import { EclipseChecklist } from './EclipseChecklist'
import { RehearsalPanel } from './RehearsalPanel'

type Mode = 'auto' | 'off' | 'force'

/**
 * Eclipse mode and the eclipse trace. In Auto the Moon is fitted whenever the Sun is in view and drawn once three fits agree; Off never fits it; Force
 * draws from the first fit and works with any profile but the planets (a filter, a partial Moon, a test). The trace is a session log with a picture
 * every 5 s and key frames kept at full resolution, started by itself when an eclipse is possible: an eclipse happens once, and a post-mortem needs the
 * numbers and the pictures of what the software saw and believed.
 */
export function EclipseSettings({ status }: { status: Status | null }) {
  const { err, run } = useAction()
  const e = status?.eclipse_settings
  const now = status?.eclipse
  const mode: Mode = (e?.mode as Mode) ?? 'auto'
  const set = (body: { mode?: Mode; trace?: boolean }) => run(() => api('PUT', '/eclipse', body))
  return (
    <div>
      <EclipseChecklist status={status} />
      <RehearsalPanel status={status} />
      <h3>Settings</h3>
      <p className="hint-text">
        {now ? `An eclipse is ${now.state === 'possible' ? 'possible now' : now.state === 'carried' ? 'on: the Moon is being carried on' : now.state === 'annular' ? 'on, annular: the Moon is inside the Sun, a ring is left' : 'on: the Moon is measured across the Sun'}.` : 'No eclipse is going on.'}{' '}
        The ephemeris needs the site (More, Site) and the clock to be right.
      </p>
      <Segmented<Mode> label="Eclipse mode" value={mode} onChange={(m) => set({ mode: m })} options={[
        { id: 'auto', label: 'Auto' },
        { id: 'off', label: 'Off' },
        { id: 'force', label: 'Force' },
      ]} />
      <p className="hint-text">
        {mode === 'auto' && 'Auto: the Moon is fitted across the Sun and drawn once three fits agree, so one bad frame (a cloud edge, a shadow) never starts an eclipse.'}
        {mode === 'off' && 'Off: the Moon is never fitted or drawn and no eclipse chip is shown. The safe choice on an ordinary day.'}
        {mode === 'force' && 'Force: the Moon is drawn from the first fit, with any profile but the planets. For a filter, a partial Moon or a test.'}
      </p>
      <Switch label="Collect a debug trace for the post-mortem (recommended)" checked={e?.trace ?? true} onChange={(on) => set({ trace: on })}
        hint={e?.trace_running
          ? `Collecting now: a session log with a picture every 5 s and ${e.keyframes} key frame${e.keyframes === 1 ? '' : 's'} kept at full resolution.`
          : 'On by default. When an eclipse becomes possible it starts a session log (what the tracker, the guider, the Moon model and the darkness rule saw and believed, once a second, with a small picture every 5 s) and keeps key frames at full resolution, each with a note, at first contact, when the Moon is carried on, when it is measured again and every 90 s. It stops by itself 5 minutes after the eclipse.'} />
      <div className="hint-text">
        <p><b>After an eclipse, keep the trace and send it if anything looked wrong.</b> It is in the <code>logs</code> folder on the capture drive, in the folder of the day: the <code>session_…jsonl</code> file with its pictures and the <code>eclipse</code> folder of key frames. Files, then the drive, then <code>logs</code> downloads the day as a zip. Nothing identifying is logged (no site, device names or paths). The events log on the Pi, <code>GET /api/debug/events</code>, has the <code>eclipse_state</code> changes with their numbers.</p>
      </div>
      <ErrorLine error={err} />
    </div>
  )
}
