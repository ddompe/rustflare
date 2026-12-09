import { useEffect, useRef, useState } from 'react'
import { api, Status } from '../api'
import { ErrorLine, Switch, useAction } from './ui'

type Diag = {
  available: boolean
  reason?: string
  progress?: { state?: 'running' | 'done' | 'failed'; step?: string; error?: string | null; camera_test?: boolean }
  file?: { name: string; bytes: number } | null
  recorder?: boolean
  crashes?: number
}

const kb = (b: number) => (b >= 1e6 ? `${(b / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1e3))} KB`)
/** "rustflare-diag-2026-12-08_143000.tgz" to "2026-12-08 14:30" (the name is local time). */
const madeAt = (n: string) => n.replace(/^rustflare-diag-/, '').replace(/\.tgz$/, '').replace('_', ' ').replace(/(\d\d)(\d\d)(\d\d)$/, '$1:$2')

/** One button that makes the file we ask for when something does not work, and one that downloads it: no terminal needed. */
export function Diagnostics({ status }: { status: Status | null }) {
  const [d, setD] = useState<Diag | null>(null)
  const [cameraTest, setCameraTest] = useState(true)
  const [waiting, setWaiting] = useState(false) // the app is stopped for the camera test and comes back by itself
  const [started, setStarted] = useState(false)
  const { err, busy, run } = useAction()
  const timer = useRef<number | undefined>(undefined)
  const recording = !!status && status.capture.state !== 'idle'
  const running = d?.progress?.state === 'running' || started

  useEffect(() => {
    let live = true
    const poll = async () => {
      try {
        const v = await api<Diag>('GET', '/diag')
        if (!live) return
        setD(v)
        setWaiting(false)
        if (v.progress?.state !== 'running') setStarted(false)
      } catch {
        if (live && started) setWaiting(true) // no answer while the app restarts for the camera test
      }
      if (live) timer.current = window.setTimeout(poll, running ? 2000 : 8000)
    }
    void poll()
    return () => { live = false; window.clearTimeout(timer.current) }
  }, [running, started])

  const make = () => run(async () => {
    setStarted(true)
    try { await api('POST', '/diag/collect', { camera_test: cameraTest && !recording }) } catch (e) { setStarted(false); throw e }
  })

  if (d && !d.available) return <p className="hint-text">{d.reason ?? 'Not available here.'}</p>
  const p = d?.progress
  return (
    <div className="diag">
      <p className="hint-text">
        If a camera or a mount is not found, or the app crashes, this makes <b>one file</b> with what we need to find out why: the list of USB devices, the
        computer's messages, the app's logs and a test of each camera. Your site, passwords and serial numbers are removed. Download it and email it to us.
      </p>
      <Switch label="Also test the cameras" checked={cameraTest && !recording} disabled={recording || running} onChange={setCameraTest}
        hint="The app stops for about a minute and starts again; this page reconnects by itself." />
      {recording && <p className="hint-text">A recording is running, so the camera test is off. Stop the recording to include it.</p>}
      <button type="button" className="primary wide" disabled={busy || running} onClick={make}>{running ? 'Making the file…' : 'Make the diagnostic file'}</button>
      {running && <p className="hint-text" role="status">{waiting ? 'The app is restarting after the camera test. This page reconnects by itself.' : (p?.step ? `Working: ${p.step}` : 'Starting…')}</p>}
      {p?.state === 'failed' && !running && <p className="hint-text" role="alert">It did not finish: {p.error ?? 'unknown reason'}. Try again, and tell us.</p>}
      {d?.file && !running && (
        <div className="diag-file">
          <a className="btn-link wide" href="/api/diag/download" download={d.file.name}>Download {d.file.name}</a>
          <p className="hint-text">Made {madeAt(d.file.name)} (the computer's local time), {kb(d.file.bytes)}. Email this file to us.</p>
        </div>
      )}
      <p className="hint-text">
        {d?.recorder
          ? `A crash recorder is running in the background${d.crashes ? `, and it has caught ${d.crashes} crash${d.crashes === 1 ? '' : 'es'}: they are in the file` : '. If the app crashes, make the file afterwards and the crash is in it'}.`
          : 'The crash recorder is off, so a crash leaves less to look at. (In a terminal: sudo rustflare-diag watch-on.)'}
      </p>
      <ErrorLine error={err} />
    </div>
  )
}
