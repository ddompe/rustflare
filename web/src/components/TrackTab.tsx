import { ReactNode } from 'react'
import { api, Status, CALIBRATION_FAILED, isCalibrationFailure } from '../api'
import { Disclosure, Empty, Section, Segmented, ToneIcon, useAction } from './ui'
import { useHold } from '../hold'
import { noun, profileOf, why } from '../profile'
import { useSetting } from '../settings'
import { GuideSettings } from './GuideSettings'

type Mode = 'limb' | 'anchor' | 'sun_disc' | 'planet'
const MODES: { id: Mode; label: string; help: string }[] = [
  { id: 'limb', label: 'Disc edge', help: 'Fits the visible edge (limb): works when only part of the disc is in frame, typical for H-alpha. Needs some limb in view.' },
  { id: 'anchor', label: 'Feature', help: 'Follow a sunspot, filament or plage. Use this when the field is entirely on the disc, with no limb in view.' },
  { id: 'sun_disc', label: 'Full disc', help: 'Centroid of the whole disc. Only when the whole disc is in frame.' },
  { id: 'planet', label: 'Planet centroid', help: 'Follows the brightest small disc on a dark sky. Put the planet in the frame with the slew pad, then start.' },
]

/** The mode help in the words of the profile: the texts are written for the Sun. */
function modeHelp(t: string, p: ReturnType<typeof profileOf>): string {
  if (p === 'moon') return t.replace('visible solar edge (limb)', 'bright edge of the Moon (the terminator is not used)').replace('a sunspot, filament or plage', 'a crater or the edge of a mare').replace('typical for H-alpha. ', '')
  if (p === 'planet') return t.replace('a sunspot, filament or plage', 'a bright spot on the planet or a moon')
  if (p === 'other') return t.replace('visible solar edge (limb)', 'visible edge').replace('a sunspot, filament or plage', 'a feature')
  return t
}

const angle = (v: { x: number; y: number }) => `${((Math.atan2(v.y, v.x) * 180) / Math.PI).toFixed(0)}°`

function Check({ done, bad }: { done: boolean; bad?: boolean }) {
  return (
    <span className={`tick ${done ? 'done' : ''} ${bad ? 'bad' : ''}`} aria-hidden="true">
      {done && <svg viewBox="0 0 12 12" width="12" height="12"><path d="M2.5 6.5l2.5 2.5 4.5-5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>}
    </span>
  )
}

function Step({ done, bad, warn, title, state, action, children, tour }: { tour?: string; done: boolean; bad?: boolean; warn?: boolean; title: string; state: ReactNode; action?: ReactNode; children?: ReactNode }) {
  return (
    <li className="step" data-tour={tour}>
      <Check done={done} bad={bad} />
      <div className="step-main">
        <div className="step-head"><b>{title}</b><span className={`step-state ${bad ? 'bad' : warn ? 'warn' : done ? 'ok' : ''}`}>{state}</span></div>
        {children}
        {action}
      </div>
    </li>
  )
}

/** Step 3: choose what to follow, calibrate once, then hold position. */
export function TrackTab({ status, anchorPick, setAnchorPick, next, toCamera }: { status: Status | null; anchorPick: boolean; setAnchorPick: (b: boolean) => void; goto: (t: 'aim') => void; next: () => void; toCamera: () => void }) {
  // what was chosen, or the profile's own default (a setting that was never changed, or one this profile cannot use, follows the profile):
  // Planet centroid for Planet, Feature for Other, Disc edge for the Sun and the Moon
  const [chosen, setMode] = useSetting<Mode | ''>('tracking.mode', '')
  const prof = profileOf(status)
  const profileMode: Mode = prof === 'planet' ? 'planet' : prof === 'other' ? 'anchor' : 'limb'
  const offFor = (m: Mode) => (m === 'anchor' ? null : m === 'planet' ? why(prof, 'planetTracker') : why(prof, 'limb'))
  const mode: Mode = chosen && !offFor(chosen) ? chosen : profileMode
  const [radius, setRadius] = useSetting('tracking.radius', '')
  const { err, run } = useAction()
  const t = status?.tracking
  const g = status?.guiding
  const hold = useHold(status)
  const cam = status?.camera
  if (!cam || !status) return <Empty>Open the camera first: tracking follows the {noun(profileOf(status))} in the live view.<div className="btnrow"><button type="button" className="primary grow" onClick={toCamera}>Open the camera (Camera tab)</button></div></Empty>

  const o = status.optics
  const sun = status.sun
  const mismatch = mode === 'limb' && sun && o.expected_radius_px && Math.abs(sun.radius / o.expected_radius_px - 1) > 0.1
  const start = () => {
    if (mode === 'anchor') return setAnchorPick(!anchorPick)
    return run(() => api('POST', '/tracking/start', { mode, radius: mode === 'limb' && radius ? parseFloat(radius) : undefined }))
  }
  const mountTracking = !!status.mount?.tracking
  const calibrated = !!g?.calibration
  const guiding = g?.state === 'guiding'
  const calibrating = g?.state === 'calibrating'
  const ready = !!t && !t.lost && calibrated && mountTracking && g?.state === 'off'
  // a failed calibration stays visible where it happened, says what to do, and offers the retry
  const calFailed = isCalibrationFailure(status.error) && g?.state === 'off'
  const calWhy = guiding ? 'Recalibrate is off while guiding: press Stop guiding below first.' : calibrating ? null : !mountTracking ? "Calibrate is off until the mount's solar tracking is on (the step above)." : null
  const offBy = g?.error_px != null ? Math.round(g.error_px) : null

  if (!t) {
    return (
      <>
        <Section title="What should it follow?" error={err}>
          <Segmented label="Tracking target" value={mode} options={MODES.map((m) => ({ id: m.id, label: m.label, off: offFor(m.id) }))} onChange={(m) => { setMode(m); setAnchorPick(false) }} />
          <p className="hint-text">{modeHelp(MODES.find((m) => m.id === mode)?.help ?? '', profileOf(status))}</p>
          {mode === 'limb' && (
            <Disclosure title="Disc radius" summary={radius ? `${radius} px` : status.optics.expected_radius_px ? `${status.optics.expected_radius_px.toFixed(0)} px from the optical setup` : 'automatic'}>
              <div className="field">
                <label htmlFor="trk-radius">Radius (px), leave blank to use the optical setup</label>
                <input id="trk-radius" inputMode="decimal" value={radius} onChange={(e) => setRadius(e.target.value)} placeholder={status.optics.expected_radius_px ? `${status.optics.expected_radius_px.toFixed(0)} (from the optical setup)` : 'set the optical setup, or fit from first frame'} />
              </div>
            </Disclosure>
          )}
          {mismatch && <div className="warn">Measured radius {sun!.radius.toFixed(0)} px differs from the {o.expected_radius_px!.toFixed(0)} px expected from the optical setup: check focal length, Barlow/reducer and binning (More, Optical setup).</div>}
          <button type="button" className={`wide ${anchorPick ? '' : 'primary'}`} onClick={start}>
            {mode === 'anchor' ? (anchorPick ? 'Cancel picking' : 'Pick a feature…') : 'Start tracking'}
          </button>
          {anchorPick && <p className="lead">Tap a sunspot, filament or plage on the live view.</p>}
        </Section>
      </>
    )
  }

  return (
    <>
      <Section error={err}>
        <ol className="steps">
          <Step done title="Tracking" bad={t.lost} state={t.lost ? 'TARGET LOST' : 'following'}>
            <div className="hint-text">{t.mode} @ {t.x.toFixed(0)}, {t.y.toFixed(0)}{t.radius ? ` · r ${t.radius.toFixed(0)} px` : ''}</div>
          </Step>
          {!mountTracking && (
            <Step done={false} warn title="Mount solar tracking" state="off" action={<button type="button" className="small primary" onClick={() => run(() => api('POST', '/mount/tracking', { enabled: true }))}>Turn on solar tracking</button>}>
              <div className="hint-text">Calibration and guiding need the mount's solar tracking on.</div>
            </Step>
          )}
          <Step
            done={calibrated && !calFailed}
            bad={calFailed}
            tour="calibrate"
            title="Calibrate"
            state={calibrating ? 'calibrating…' : calFailed ? 'failed' : calibrated ? 'done' : 'needed once'}
            action={calibrating ? (
              <button type="button" className="small danger" onClick={() => run(() => api('POST', '/guiding/stop'))}>Stop calibration</button>
            ) : (
              <button type="button" className={`small ${(!calibrated || calFailed) && mountTracking ? 'primary' : calibrated ? 'quiet' : ''}`} disabled={g?.state !== 'off' || !mountTracking} aria-describedby={calWhy ? 'why-cal' : undefined} onClick={() => run(() => api('POST', '/guiding/calibrate'))}>
                {calFailed ? 'Retry' : calibrated ? 'Recalibrate' : 'Calibrate'}
              </button>
            )}
          >
            {calFailed && <div className="err" role="alert">{CALIBRATION_FAILED}</div>}
            {calibrating && <div className="hint-text" role="status">The mount is moving each axis for a few seconds. Stop calibration ends it and stops the mount at once.</div>}
            {calWhy && <div className="gate-why hint-text" id="why-cal">{calWhy}</div>}
            {g?.calibration_from && <div className="hint-text" role="note">This calibration is from {g.calibration_from}, restored from an earlier session. Calibrate again if the camera was turned, or after a meridian flip.</div>}
            <div className="hint-text">{calibrated ? `Calibrated. Mount directions: RA+ moves the image ${angle(g!.calibration!.primary_dir)}, Dec+ ${angle(g!.calibration!.secondary_dir)}.` : 'Teaches RustFlare which way each mount axis moves the image. Takes a few seconds per axis.'}</div>
          </Step>
          <Step tour="hold" done={guiding && hold.ok} warn={guiding && hold.warn} bad={guiding && hold.bad} title="Hold position" state={guiding ? <><ToneIcon tone={hold.ok ? 'ok' : hold.bad ? 'bad' : 'warn'} size={12} /> {hold.ok ? 'Holding' : hold.state === 'off_target' ? 'Off target' : hold.state === 'dead_reckoning' ? 'Dead reckoning' : hold.state === 'paused' ? 'Paused' : 'Target lost'} · <b className="bignum">{g?.error_px?.toFixed(1) ?? '–'}</b> px</> : 'not holding'}>
            {guiding && hold.state === 'off_target' && (
              <div className="err" role="alert">
                Off target by {offBy} px for more than 30 s. If it stays this far off, recalibrate (after rotating the camera or a meridian flip) and check that the mount is tracking.
                <div className="btnrow tight"><button type="button" className="small" onClick={() => run(async () => { await api('POST', '/guiding/stop'); await api('POST', '/guiding/calibrate') })}>Stop guiding and recalibrate</button></div>
              </div>
            )}
            {guiding && g?.pulses_capturing != null && ((g.pulses_capturing + (g.pulses_between ?? 0) + (g.pulses_held ?? 0) + (g.pulses_forced ?? 0)) > 0 || g.correction_held) && (
              <div className="hint-text" role="status" data-testid="pulse-counts">
                Since the recording started: {g.pulses_capturing} {g.pulses_capturing === 1 ? 'pulse' : 'pulses'} while frames were captured, {g.pulses_between ?? 0} between bursts{g.pulses_held ? `, ${g.pulses_held} held until a burst ended` : ''}.
                {g.correction_held && ' A correction is waiting for the burst to end.'}
              </div>
            )}
            {guiding && !!g?.pulses_forced && <div className="err" role="status" data-testid="pulse-forced">A correction was sent during a recording anyway ({g.pulses_forced}×; last {g.last_forced}). The error had grown too large to wait.</div>}
            {guiding ? (
              <button type="button" className="danger wide big" onClick={() => run(() => api('POST', '/guiding/stop'))}>Stop guiding</button>
            ) : (
              <button type="button" className={`wide big ${ready ? 'primary' : ''}`} disabled={!ready} onClick={() => run(() => api('POST', '/guiding/start', { center: false }))}>Hold position</button>
            )}
          </Step>
        </ol>
        {!guiding && !ready && <p className="hint-text">Hold position needs mount solar tracking ({mountTracking ? 'on' : 'off'}) and a calibration ({calibrated ? 'done' : 'not done yet'}){t.lost ? ' and a target in view' : ''}. Until then, centre by hand with the slew pad.</p>}
      </Section>
      <Disclosure title="Centre the disc instead">
        <p className="hint-text">Moves the disc centre to the middle of the frame and holds it there. For a partial disc you usually want <b>Hold position</b> instead.</p>
        <button type="button" className="wide" disabled={!ready} onClick={() => run(() => api('POST', '/guiding/start', { center: true }))}>Centre and hold</button>
      </Disclosure>
      <Disclosure tour="guiding-settings" title="Guiding settings" summary="drift only, not seeing">
        <GuideSettings status={status} />
      </Disclosure>
      <Disclosure title="When to recalibrate">
        <p className="hint-text">Redo it after rotating the camera, after a meridian flip, or (alt-az) as the Sun moves. It needs the mount's solar tracking on and moves each axis for a few seconds.</p>
      </Disclosure>
      <div className="btnrow end">
        <button type="button" className="quiet" onClick={() => run(() => api('POST', '/tracking/stop'))}>Stop tracking</button>
        <button type="button" className="primary" onClick={next}>Next: Record →</button>
      </div>
    </>
  )
}
