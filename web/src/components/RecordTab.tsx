import { PowerOffControl } from './PowerOffControl'
import { api, Status } from '../api'
import { AfterBurst } from './AfterBurst'
import { Disclosure, Empty, endsText, Field, Section, Segmented, Switch, useAction } from './ui'
import { StorageLine } from './Storage'
import { FileManagerButton } from './FileManager'
import { ProminencePair } from './ProminencePair'
import { LaneEditor, parseLanes, PRESETS } from './BracketLanes'
import { useSetting } from '../settings'
import { profileOf, why } from '../profile'

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(0)} MB`)

/** Step 4: record. One recording form: what to record (plain, with a prominence lane, or HDR lanes), then how much and how often. */
export function RecordTab({ status, goto, openFiles, toCamera }: { status: Status | null; goto: (t: 'more', focus: string) => void; openFiles: (path?: string) => void; toCamera: () => void }) {
  const [name, setName] = useSetting('capture.name', '')
  const [kind, setKind] = useSetting<'plain' | 'prominence' | 'hdr'>('capture.kind', 'plain')
  const [format, setFormat] = useSetting<'ser' | 'png' | 'fits'>('capture.format', 'ser')
  const [onFull, setOnFull] = useSetting<'wait' | 'drop'>('capture.on_full', 'wait')
  const [frames, setFrames] = useSetting('capture.frames', '100')
  const [seconds, setSeconds] = useSetting('capture.seconds', '')
  const [every, setEvery] = useSetting('capture.every', '')
  const [repeats, setRepeats] = useSetting('capture.bursts', '')
  const [factor, setFactor] = useSetting('capture.promvid_factor', '8')
  const [mask, setMask] = useSetting('capture.promvid_mask', false)
  const [home, setHome] = useSetting('capture.home_when_done', false)
  const [lanesJson, setLanesJson] = useSetting('capture.lanes', JSON.stringify(PRESETS['Partial phase']))
  const { err, run } = useAction()
  const c = status?.capture
  const cam = status?.camera
  const busy = !!c && (c.state !== 'idle' || !!c.paused || !!c.stopping)
  const n = (s: string) => (s.trim() === '' ? undefined : parseFloat(s))
  const nm = name.trim() || undefined

  if (!cam || !status || !c) return <Empty>Open the camera first, then record here.<div className="btnrow"><button type="button" className="primary grow" onClick={toCamera}>Open the camera (Camera tab)</button></div></Empty>

  const lanes = parseLanes(lanesJson)
  const exp = cam.controls.find((x) => x.id === 'exposure_us')?.value
  const lanesMode = kind !== 'plain'
  const repeating = every.trim() !== ''

  // planning aid: how big is one recording, does it fit in the RAM buffer, is the disk likely to keep up?
  const frameBytes = cam.width * cam.height * (cam.bits / 8)
  const nFrames = kind === 'hdr' ? Math.max(...lanes.map((l) => parseInt(l.frames, 10) || 0)) : (n(frames) ?? (n(seconds) && cam.fps ? n(seconds)! * cam.fps : 0))
  const burstBytes = nFrames * frameBytes
  const bufFrames = frameBytes ? Math.floor(((c.buffer_mb ?? 1024) * 1048576) / frameBytes) : 0
  const burstSecs = cam.fps ? nFrames / cam.fps : 0
  const every_s = n(every) ?? 0
  // writing at the camera's speed against what the drive sustains: how long the RAM buffer lasts (only said when this recording is longer than that)
  const needMBs = frameBytes && cam.fps ? (frameBytes * cam.fps) / 1e6 : 0
  const driveMBs = c.drive_mb_s ?? 0
  const secsToFull = driveMBs > 0 && needMBs > driveMBs ? ((c.buffer_mb ?? 1024) * 1048576) / ((needMBs - driveMBs) * 1e6) : 0
  const fullSpeedLimit = secsToFull > 0 && burstSecs > secsToFull ? { need: needMBs, drive: driveMBs, secs: secsToFull, fps: (driveMBs * 1e6) / frameBytes } : null

  // when will it end? Needs a known count of repeats or cycles (or a single recording)
  const fps = cam.fps > 0 ? cam.fps : 30
  const laneSecs = (l: { exposure_ms?: string; frames?: string; seconds?: string }, expUs: number) => {
    const sec = parseFloat(l.seconds ?? '')
    if (sec > 0) return sec
    const fr = parseInt(l.frames ?? '', 10) || 0
    return (fr + 2) * Math.max(expUs / 1e6, 1 / fps) // two frames after each exposure change are thrown away
  }
  const reps = n(repeats)
  let planSecs = 0
  if (kind === 'plain') {
    if (burstSecs > 0) planSecs = repeating ? (reps ? (reps - 1) * Math.max(every_s, burstSecs) + burstSecs : 0) : burstSecs
  } else {
    const specs = kind === 'hdr'
      ? lanes.map((l) => ({ us: (parseFloat(l.exposure_ms) || 0) * 1000, frames: l.frames }))
      : [{ us: exp ?? 0, frames: frames }, { us: (exp ?? 0) * (parseFloat(factor) || 8), frames: frames }]
    const cycle = specs.reduce((a, l) => a + laneSecs({ frames: l.frames, seconds }, l.us), 0)
    if (cycle > 0 && reps) planSecs = (reps - 1) * Math.max(every_s, cycle) + cycle
  }

  // the one problem the plan line names (the rest is a message in the status bar): the drive cannot keep up, or a burst is bigger than the RAM buffer
  const problem = fullSpeedLimit
    ? `Drive too slow for full speed: buffer full after ${fullSpeedLimit.secs < 90 ? `${Math.round(fullSpeedLimit.secs)} s` : `${(fullSpeedLimit.secs / 60).toFixed(1)} min`}.`
    : bufFrames > 0 && nFrames > bufFrames ? `Larger than the RAM buffer (${bufFrames} frames).` : ''

  return (
    <>
      {busy && <div className="locked-line" role="status">Locked while recording. These settings apply to the next recording.</div>}
      <fieldset className="locked" disabled={busy}>
      <Section title="Record" error={err}>
        <Segmented label="What to record" value={kind} onChange={setKind} options={[{ id: 'plain', label: 'Sequence' }, { id: 'prominence', label: '+ Prominence', off: why(profileOf(status), 'prominence') }, { id: 'hdr', label: 'HDR lanes', off: why(profileOf(status), 'lanes') }]} />
        <Field label="Name (optional)">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. AR3842" />}</Field>

        {kind === 'hdr' ? (
          <LaneEditor lanes={lanes} onChange={(l) => setLanesJson(JSON.stringify(l))} />
        ) : (
          <div className="grid2">
            <Field label={kind === 'prominence' ? 'Frames per lane' : 'Frames'}>{(id) => <input id={id} inputMode="numeric" value={frames} onChange={(e) => setFrames(e.target.value)} />}</Field>
            <Field label="or seconds">{(id) => <input id={id} inputMode="decimal" value={seconds} onChange={(e) => setSeconds(e.target.value)} placeholder="stop after…" />}</Field>
          </div>
        )}
        {kind === 'prominence' && (
          <>
            <Field label="Prominence exposure (times the disc exposure)">{(id) => <input id={id} inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} />}</Field>
            <Switch label="Save the disc position with every prominence frame" checked={mask} onChange={setMask} />
          </>
        )}
        <div className="grid2">
          <Field label={lanesMode ? 'Repeat a cycle every (s)' : 'Repeat every (s)'}>{(id) => <input id={id} inputMode="decimal" value={every} onChange={(e) => setEvery(e.target.value)} placeholder={lanesMode ? 'back to back' : 'once only'} />}</Field>
          {(repeating || lanesMode) && <Field label={lanesMode ? 'Number of cycles' : 'Number of repeats'}>{(id) => <input id={id} inputMode="numeric" value={repeats} onChange={(e) => setRepeats(e.target.value)} placeholder="until stopped" />}</Field>}
        </div>
        {nFrames > 0 && (
          <p className="hint-text plan">
            {lanesMode ? 'Largest lane' : repeating ? 'Each repeat' : 'This recording'}: ≈ {Math.round(nFrames)} frames, {gb(burstBytes)}{burstSecs ? `, ≈ ${burstSecs.toFixed(1)} s at ${cam.fps.toFixed(0)} fps` : ''}.
            {problem && <> <span className="plan-warn">{problem}</span></>}
            {planSecs > 0 ? <> <b>Ends {endsText(planSecs)}</b> if started now.</> : (repeating || lanesMode) && !reps ? ' Runs until you stop it.' : ''}
          </p>
        )}
        <AfterBurst status={status} nFrames={nFrames} frameBytes={frameBytes} burstSecs={burstSecs} everySecs={every_s} bufFrames={bufFrames} onMoreStacking={() => goto('more', 'stacking')} />
        <StorageLine status={status} onChange={() => goto('more', 'storage')} />
        <PowerOffControl status={status} />
        <Disclosure title="Advanced" summary={`${format === 'ser' ? 'SER' : format.toUpperCase()} · ${onFull === 'wait' ? 'never lose frames' : 'keep camera speed'}${home ? ' · mount goes home after' : ''}`}>
        <Switch label="Send the mount home when the recording finishes" checked={home} disabled={!status?.mount} onChange={setHome}
          hint={!status?.mount ? 'Connect the mount first (Aim tab).' : undefined} />
        <Segmented label="File format" value={format} onChange={setFormat} options={lanesMode ? [{ id: 'ser', label: 'SER video' }, { id: 'fits', label: 'FITS' }] : [{ id: 'ser', label: 'SER video' }, { id: 'png', label: 'PNG' }, { id: 'fits', label: 'FITS' }]} />
        <Segmented label="If the storage cannot keep up" value={onFull} onChange={setOnFull} options={[{ id: 'wait', label: 'Never lose frames' }, { id: 'drop', label: 'Keep camera speed' }]} />
        </Disclosure>
      </Section>
      <Disclosure title="Stills" summary="single frames, prominence pair">
        <button type="button" className="wide" onClick={() => run(() => api('POST', '/capture/single', { name: nm }))}>Snap a single frame (PNG)</button>
        <ProminencePair status={status} />
      </Disclosure>
      </fieldset>
      <FileManagerButton status={status} onOpen={openFiles} />
    </>
  )
}
