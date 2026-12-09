import { api, Status } from '../api'
import { ErrorLine, Field, Switch, useAction } from './ui'

/**
 * More, Sequences: whether a sequence (bursts, lanes, a long recording) that a camera drop or an app restart cut off starts again by itself
 * (issue #299), and how old it may be. Never moves the mount: tracking and guiding come back by the path they already have.
 */
export function SequenceSettings({ status }: { status: Status | null }) {
  const { busy, err, run } = useAction()
  const a = status?.capture.auto_resume
  const last = status?.capture.last_resume
  return (
    <div>
      <Switch label="Resume an interrupted sequence by itself" checked={!!a?.enabled} disabled={busy || !a}
        onChange={(v) => run(async () => { await api('PUT', '/capture/auto-resume', { enabled: v }) })}
        hint="After a camera drop or a restart of the app, the next burst starts by itself: same name and folder, the burst numbers carry on. A Stop by you is never resumed." />
      <Field label="Resume only within (minutes)" hint="A sequence last seen running longer ago than this is not resumed (a restart much later, a session from before).">
        {(id) => <input id={id} type="number" inputMode="numeric" min={1} max={240} step={1} defaultValue={a?.window_min ?? 15} key={a?.window_min} disabled={!a?.enabled}
          onBlur={(e) => { const n = parseInt(e.target.value, 10); if (n >= 1 && n <= 240 && n !== a?.window_min) run(async () => { await api('PUT', '/capture/auto-resume', { window_min: n }) }) }} />}
      </Field>
      <p className="hint-text">At most 6 resumes an hour: a camera that keeps dropping is reported, not retried for ever. Tracking and guiding start again by themselves as they did before; nothing here moves the mount.</p>
      {last && <p className="hint-text" role="status">Last resume: burst {last.burst}, after {last.after === 'camera_drop' ? 'a camera drop' : 'a restart'} ({Math.round(last.gap_s)} s gap).</p>}
      <ErrorLine error={err} />
    </div>
  )
}
