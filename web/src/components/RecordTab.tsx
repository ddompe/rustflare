import { PowerOffControl } from './PowerOffControl'
import { api, Status, reportError } from '../api'
import { AfterBurst } from './AfterBurst'
import { Disclosure, Empty, endsText, Field, Section, Segmented, Switch, ToneIcon, useAction, afterText } from './ui'
import { StorageLine } from './Storage'
import { FileManagerButton } from './FileManager'
import { Flats } from './Flats'
import { Darks } from './Darks'
import { ProminencePair } from './ProminencePair'
import { LaneEditor, parseLanes, PRESETS } from './BracketLanes'
import { useSetting } from '../settings'
import { profileOf, why } from '../profile'
import { Saved, sizeText } from '../saved'

const gb = (b: number) => (b >= 1e9 ? `${(b / 1e9).toFixed(1)} GB` : `${(b / 1e6).toFixed(0)} MB`)

/** What was saved last, for five minutes after it ended: the name, the size, and the way to it. */
export function SavedLine({ saved, onOpen, onDismiss }: { saved: Saved; onOpen: () => void; onDismiss: () => void }) {
  return (
    <div className={`saved-line ${saved.early ? 'early' : ''}`} role="status">
      <ToneIcon tone={saved.early ? 'warn' : 'ok'} />
      <span className="saved-text"><b>Saved</b> {saved.name}{saved.size != null ? ` · ${sizeText(saved.size)}` : ''}{saved.early ? ' · stopped early' : ''}</span>
      <button type="button" className="small" onClick={onOpen}>Open in Files</button>
      <button type="button" className="quiet small" onClick={onDismiss}>Dismiss</button>
    </div>
  )
}

/** Live progress of whatever is being captured: one line of what it is doing, one bar of frames, and the RAM buffer bar named as such. */
export function Progress({ status, onStop }: { status: Status; onStop: () => void }) {
  const c = status.capture
  const active = ['single', 'sequence', 'bursts', 'flats'].includes(c.state)
  // the engine's phase says "burst 1/1: capturing" and the burst count is its own field: say each once
  const burstText = c.burst != null ? `Burst ${c.burst}${c.bursts_total ? ` of ${c.bursts_total}` : ''}` : null
  const phase = c.phase.replace(/^burst \d+(\/\d+)?:\s*/i, '')
  const word = c.state === 'flushing' ? 'Saving' : c.state === 'flats' ? 'Flats' : c.state === 'single' ? 'Snap' : 'Recording'
  return (
    <div className="progress">
      <div className="prog-title"><b>{word}</b>: {c.done}{c.total != null ? ` / ${c.total}` : ''} frames{burstText ? ` · ${burstText.toLowerCase()}` : ''}{phase && phase !== 'capturing' ? ` · ${phase}` : ''}{c.next_in_s != null ? ` · next in ${c.next_in_s.toFixed(0)} s` : ''}</div>
      {c.eta_s != null && c.eta_s > 0 && <div className="muted">Ends {endsText(c.eta_s)}{afterText(status)}</div>}
      {afterText(status) && !(c.eta_s != null && c.eta_s > 0) && <div className="muted">{afterText(status).replace(/^ · /, '')}</div>}
      {c.frames_lost && <div className="err" role="alert">{c.frames_lost}</div>}
      {c.stopped_early && <div className="err" role="alert">{c.stopped_early}</div>}
      {c.total != null && c.state !== 'flushing' && <progress max={c.total} value={c.done} aria-label="Frames captured" />}
      {c.state !== 'flats' && c.buffer_capacity > 0 && (
        <div className="bufline">
          <span className="hint-text">RAM buffer: {c.buffer_queued} of {c.buffer_capacity} frames waiting to be written · {c.disk_mb_s.toFixed(0)} MB/s</span>
          <progress max={c.buffer_capacity} value={c.buffer_queued} className="buf" aria-label="RAM buffer" />
        </div>
      )}
      {c.file && <div className="hint-text">{c.file}</div>}
      <div className="btnrow">
        {['sequence', 'bursts'].includes(c.state) && <button type="button" className="grow big" onClick={() => { api('POST', '/capture/pause').catch((e) => reportError(e, 'Pause')) }}>Pause</button>}
        {active && <button type="button" className="danger grow big" onClick={onStop}>Stop recording</button>}
      </div>
    </div>
  )
}

/** Step 4: record. One recording form: what to record (plain, with a prominence lane, or HDR lanes), then how much and how often. */
export function RecordTab({ status, goto, openFiles, saved, dismissSaved, toCamera }: { status: Status | null; goto: (t: 'more', focus: string) => void; openFiles: (path?: string) => void; saved: Saved | null; dismissSaved: () => void; toCamera: () => void }) {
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
  const busy = !!c && c.state !== 'idle'
  const n = (s: string) => (s.trim() === '' ? undefined : parseFloat(s))
  const nm = name.trim() || undefined

  if (!cam || !status || !c) return <Empty>Open the camera first, then record here.<div className="btnrow"><button type="button" className="primary grow" onClick={toCamera}>Open the camera (Camera tab)</button></div></Empty>

  if (busy) {
    return (
      <Section title="Recording" error={err}>
        <Progress status={status} onStop={() => run(() => api('POST', '/capture/stop'))} />
        <StorageLine status={status} onChange={() => goto('more', 'storage')} />
      </Section>
    )
  }

  if (c.paused) {
    return (
      <Section title="Recording paused" error={err}>
        <p className="hint-text">{c.paused_reason ?? 'Paused'}. {c.paused_reason === 'paused by you' ? 'Resume carries on with what was left (new files in the same style, named "-resumed"), or discard it.' : 'It starts again by itself when the flip is done, or discard it.'}</p>
        {c.paused_reason === 'paused by you' && <button type="button" className="wide big" onClick={() => run(() => api('POST', '/capture/resume'))}>Resume recording</button>}
        <button type="button" className="danger wide big" onClick={() => run(() => api('POST', '/capture/stop'))}>Discard</button>
      </Section>
    )
  }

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
  const diskNeed = burstSecs && every_s ? burstBytes / Math.max(every_s, burstSecs) / 1e6 : 0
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

  return (
    <>
      {saved && <SavedLine saved={saved} onOpen={() => openFiles(saved.dir)} onDismiss={dismissSaved} />}
      <Section title="Record" error={err}>
        <Segmented label="What to record" value={kind} onChange={setKind} options={[{ id: 'plain', label: 'Sequence' }, { id: 'prominence', label: '+ Prominence', off: why(profileOf(status), 'prominence') }, { id: 'hdr', label: 'HDR lanes', off: why(profileOf(status), 'lanes') }]} />
        <p className="hint-text">
          {kind === 'plain' && 'Frames at the current exposure, once or repeated.'}
          {kind === 'prominence' && `Two lanes alternate: the disc at the current exposure${exp ? ` (${(exp / 1000).toFixed(2)} ms)` : ''} and a longer exposure for the prominences. A lane is one exposure setting recorded on its own: each lane is its own raw video in its own folder.`}
          {kind === 'hdr' && 'Several exposures in turn, each in its own lane and folder, for eclipses and the Moon. Every lane is raw video.'}
        </p>
        <Field label="Name (optional)">{(id) => <input id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. AR3842" />}</Field>

        {kind === 'hdr' ? (
          <LaneEditor lanes={lanes} onChange={(l) => setLanesJson(JSON.stringify(l))} />
        ) : (
          <div className="grid2">
            <Field label={kind === 'prominence' ? 'Frames per lane' : 'Frames'}>{(id) => <input id={id} inputMode="numeric" value={frames} onChange={(e) => setFrames(e.target.value)} />}</Field>
            <Field label="or seconds">{(id) => <input id={id} inputMode="decimal" value={seconds} onChange={(e) => setSeconds(e.target.value)} placeholder="stop after…" />}</Field>
          </div>
        )}
        {kind !== 'hdr' && <p className="hint-text">Stops at whichever comes first: the frames or the seconds.</p>}
        {kind === 'prominence' && (
          <>
            <Field label="Prominence exposure (times the disc exposure)">{(id) => <input id={id} inputMode="decimal" value={factor} onChange={(e) => setFactor(e.target.value)} />}</Field>
            <Switch label="Save the disc position with every prominence frame" checked={mask} onChange={setMask} hint={mask ? 'Both lanes are saved raw. With the position saved, the stacker can draw a black disc on the finished prominence stack (Stacker settings below). Needs the Sun in view.' : 'Off: the stacker cannot black out the disc from the saved position.'} />
          </>
        )}
        <div className="grid2">
          <Field label={lanesMode ? 'Repeat a cycle every (s)' : 'Repeat every (s)'}>{(id) => <input id={id} inputMode="decimal" value={every} onChange={(e) => setEvery(e.target.value)} placeholder={lanesMode ? 'back to back' : 'once only'} />}</Field>
          {(repeating || lanesMode) && <Field label={lanesMode ? 'Number of cycles' : 'Number of repeats'}>{(id) => <input id={id} inputMode="numeric" value={repeats} onChange={(e) => setRepeats(e.target.value)} placeholder="until stopped" />}</Field>}
        </div>
        {nFrames > 0 && (
          <p className="hint-text plan">
            {lanesMode ? 'Largest lane' : repeating ? 'Each repeat' : 'This recording'}: ≈ {Math.round(nFrames)} frames, {gb(burstBytes)}{burstSecs ? `, ≈ ${burstSecs.toFixed(1)} s at ${cam.fps.toFixed(0)} fps` : ''}.
            {bufFrames > 0 && (nFrames <= bufFrames
              ? ` Fits in the RAM buffer (${bufFrames} frames), so the storage can be slower than the camera.`
              : ` Larger than the RAM buffer (${bufFrames} frames): once it is full, capture slows to storage speed.`)}
            {diskNeed > 0 && ` Average write load ≈ ${diskNeed.toFixed(0)} MB/s.`}
            {fullSpeedLimit && ` At full speed this writes ≈ ${fullSpeedLimit.need.toFixed(0)} MB/s but the drive (${c.drive_link_mbps && c.drive_link_mbps <= 480 ? 'USB 2' : 'USB'}) manages about ${fullSpeedLimit.drive.toFixed(0)} MB/s: the RAM buffer is full after about ${fullSpeedLimit.secs < 90 ? `${Math.round(fullSpeedLimit.secs)} s` : `${(fullSpeedLimit.secs / 60).toFixed(1)} min`}, then ${onFull === 'drop' ? 'frames are dropped' : `the camera slows to about ${fullSpeedLimit.fps.toFixed(0)} fps`}. 8-bit, a smaller region or shorter bursts avoid it.`}
            {planSecs > 0 && <> <b>Ends {endsText(planSecs)}</b> if started now.</>}
          </p>
        )}
        {planSecs === 0 && (repeating || lanesMode) && !reps && <p className="hint-text">Give a number of {lanesMode ? 'cycles' : 'repeats'} to see when it will end; left empty it runs until you stop it.</p>}
        <AfterBurst status={status} nFrames={nFrames} frameBytes={frameBytes} burstSecs={burstSecs} everySecs={every_s} bufFrames={bufFrames} onMoreStacking={() => goto('more', 'stacking')} />
        <StorageLine status={status} onChange={() => goto('more', 'storage')} />
        <PowerOffControl status={status} />
        <Disclosure title="Advanced" summary={`${format === 'ser' ? 'SER' : format.toUpperCase()} · ${onFull === 'wait' ? 'never lose frames' : 'keep camera speed'}${home ? ' · mount goes home after' : ''}`}>
        <Switch label="Send the mount home when the recording finishes" checked={home} disabled={!status?.mount} onChange={setHome}
          hint={!status?.mount ? 'Connect the mount first (Aim tab).' : home ? 'Only when it finishes by itself (a set number of repeats or cycles, or a frame or time limit). Guiding stops and the mount slews to its home position: keep the cables and counterweight clear. Stopping the recording, an error or a pause does not move the mount.' : 'Off: the mount stays where it is.'} />
        <Segmented label="File format" value={format} onChange={setFormat} options={lanesMode ? [{ id: 'ser', label: 'SER video' }, { id: 'fits', label: 'FITS' }] : [{ id: 'ser', label: 'SER video' }, { id: 'png', label: 'PNG' }, { id: 'fits', label: 'FITS' }]} />
        <Segmented label="If the storage cannot keep up" value={onFull} onChange={setOnFull} options={[{ id: 'wait', label: 'Never lose frames' }, { id: 'drop', label: 'Keep camera speed' }]} />
        <div className="hint-text">{onFull === 'drop' ? 'The camera keeps full speed; frames the storage cannot take are dropped and counted.' : 'Never loses a frame: if the storage is slower than the camera, the camera slows to its speed once the RAM buffer is full.'}{format === 'fits' ? ' FITS makes one file per frame, with exposure, gain and time in the header.' : ''}</div>
        </Disclosure>
        <p className="hint-text">The Start button above starts exactly this recording, on any tab.</p>
      </Section>
      {c.last_file && <div className="hint-text lastfile">Last: <a href={`/files/${c.last_file}`}>{c.last_file}</a> ({c.phase}{c.disk_mb_s > 0 ? `, written at ${c.disk_mb_s.toFixed(0)} MB/s` : ''})</div>}
      <Disclosure tour="flats" title="Flats" summary={status?.flats?.applied ? 'applied' : 'not applied'}>
        <Flats status={status} />
      </Disclosure>
      <Disclosure tour="darks" title="Darks" summary={status?.darks?.applied ? 'applied' : 'not applied'}>
        <Darks status={status} />
      </Disclosure>
      <Disclosure title="Stills" summary="single frames, prominence pair">
        <button type="button" className="wide" onClick={() => run(() => api('POST', '/capture/single', { name: nm }))}>Snap a single frame (PNG)</button>
        <p className="hint-text">Prominence pair: the disc and a much longer exposure as PNGs plus a composite (processed, for a quick look; use the + Prominence recording for raw data).</p>
        <ProminencePair status={status} />
      </Disclosure>
      <FileManagerButton status={status} onOpen={openFiles} />
    </>
  )
}
