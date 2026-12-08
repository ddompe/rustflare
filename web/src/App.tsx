import { KeyboardEvent, useEffect, useRef, useState } from 'react'
import { api, Status, useStatus, reportError, useUiError, explainStatus, isCalibrationFailure } from './api'
import { useDisplay } from './display'
import { useSetting } from './settings'
import { LiveView } from './components/LiveView'
import { StatusStrip, TabId } from './components/StatusStrip'
import { CameraTab } from './components/CameraTab'
import { FocusTab } from './components/FocusTab'
import { AimTab } from './components/AimTab'
import { TrackTab } from './components/TrackTab'
import { RecordTab } from './components/RecordTab'
import { MoreTab } from './components/MoreTab'
import { FileManagerScreen } from './components/FileManager'
import { OpticalSetupsModal } from './components/OpticalSetups'
import { CalibrationModal } from './components/CalibrationModal'
import { ToneIcon, Tone } from './components/ui'
import { SetupStrip, SetupStepId } from './components/SetupStrip'
import { useHold } from './hold'
import { useSaved } from './saved'
import { RegionDone, RegionPanel, useRegion } from './components/RegionPanel'
import { FirstRun, GuidesMenu, Tour, TourLevel } from './components/Tour'

const TABS: { id: TabId; label: string }[] = [
  { id: 'camera', label: 'Camera' },
  { id: 'focus', label: 'Focus' },
  { id: 'aim', label: 'Aim' },
  { id: 'track', label: 'Track' },
  { id: 'record', label: 'Record' },
  { id: 'more', label: 'More' },
]



export function App() {
  const { status, connected } = useStatus()
  const [anchorPick, setAnchorPick] = useState(false)
  const [filesOpen, setFilesOpen] = useState(false)
  const [opticsOpen, setOpticsOpen] = useState(false)
  const [calOpen, setCalOpen] = useState<'flat' | 'dark' | null>(null)
  useEffect(() => {
    const open = (e: Event) => setCalOpen((e as CustomEvent).detail === 'dark' ? 'dark' : 'flat')
    window.addEventListener('rf:calibration', open)
    return () => window.removeEventListener('rf:calibration', open)
  }, [])
  // Files opens in the folder it was last in, or in `path` when a screen sends you to one (the stacks)
  const openFiles = (path?: string) => { if (path !== undefined) sessionStorage.setItem('rf-fm-cwd', path); setFilesOpen(true) }
  const [display, setDisplay, resetDisplay] = useDisplay()
  const [savedTab, setSavedTab] = useSetting<TabId>('ui.tab', 'camera')
  const [tab, setTabState] = useState<TabId>(TABS.some((x) => x.id === savedTab) ? savedTab : 'camera')
  const region = useRegion(status)
  // leaving the screen while choosing a region is a Cancel: the earlier region comes back
  const setTab = (t: TabId) => { if (region.active) region.cancel(); setTabState(t); setSavedTab(t) }
  const [focus, setFocus] = useState<{ id: string; nonce: number } | null>(null)
  /** Which section a tab should open when it is entered from elsewhere (the Aim tab's Mount time and place). */
  const [aimFocus, setAimFocus] = useState<{ id: string; nonce: number } | null>(null)
  const [full, setFull] = useState(false)
  // choosing a region needs its panel (fields, Apply, Cancel): Hide controls steps aside
  useEffect(() => { if (region.active) setFull(false) }, [region.active])
  // guided tour: a first-run choice, the guides sheet behind the ? button, and the tour itself
  const [tourSeen, setTourSeen] = useSetting('ui.tour_seen', false)
  const [tourDone, setTourDone] = useSetting<string[]>('ui.tour_done', [])
  const [guide, setGuide] = useState<'none' | 'first' | 'menu'>(!tourSeen && status ? 'first' : 'none')
  const [tour, setTour] = useState<TourLevel[] | null>(null)
  useEffect(() => { if (!tourSeen && status && guide === 'none' && !tour) setGuide('first') }, [status !== null]) // eslint-disable-line react-hooks/exhaustive-deps
  const markSeen = () => { setTourSeen(true); api('PUT', '/ui', { key: 'ui.tour_seen', value: true }).catch(() => {}) } // at once: the usual save waits a moment
  const startTour = (levels: TourLevel[]) => { markSeen(); setGuide('none'); setFull(false); setTour(levels) }
  const finishLevel = (id: string) => setTourDone(tourDone.includes(id) ? tourDone : [...tourDone, id])
  /** the Aim tab's Mount time and place section is open: the notes sheet then leaves the sending to it */
  const [clockOpen, setClockOpen] = useState(false)
  const [theme, setTheme] = useSetting<'night' | 'day'>('ui.theme', 'night')
  useEffect(() => { document.documentElement.dataset.theme = theme }, [theme])
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({})
  const panelRef = useRef<HTMLElement>(null)
  useEffect(() => { panelRef.current?.scrollTo(0, 0) }, [tab])
  const cam = status?.camera
  const [saved, dismissSaved] = useSaved(status)

  const goto = (t: TabId, f?: string) => { if (f && t === 'aim') setAimFocus({ id: f, nonce: Date.now() }); setTab(t) }
  const openMore = (id: string) => { setFocus({ id, nonce: Date.now() }); setTab('more') }
  const onSetupStep = (id: SetupStepId) => { if (id === 'optics') openMore('optics'); else if (id === 'site') openMore('site'); else if (id === 'mount') goto('aim', 'clock'); else goto('camera') }
  const stopCapture = () => { api('POST', '/capture/stop').catch((e) => reportError(e, 'Stop')) }

  // A mark on each tab says where the session stands without opening anything, and why (it is the tab's title and screen-reader text too).
  // A tab is ok only when its job is done; it warns only for something the user can act on.
  const g = status?.guiding
  const t = status?.tracking
  const hold = useHold(status)
  const tone = (id: TabId): { tone: Tone; reason: string } | null => {
    if (id === 'camera') {
      if (!cam) return null
      return cam.saturated > 0.001 ? { tone: 'bad', reason: 'the picture is clipping: lower the exposure' } : { tone: 'ok', reason: 'camera open, no clipping' }
    }
    if (id === 'aim') {
      const m = status?.mount
      if (!m) return null
      const st = m.site_time
      if (m.link_up === false) return { tone: 'warn', reason: 'the link to the mount is down' }
      if (m.park === 'parked' || m.park === 'parking') return { tone: 'warn', reason: 'the mount is parked' }
      if (st && st.ok === false) return { tone: 'warn', reason: 'the mount clock or place differs from the Pi' }
      if (!m.tracking) return { tone: 'warn', reason: 'mount tracking is off' }
      return { tone: 'ok', reason: 'mount connected and tracking, time matches' }
    }
    if (id === 'track') {
      if (t?.lost) return { tone: 'bad', reason: 'the target is lost' }
      if (isCalibrationFailure(status?.error) && !g?.calibration) return { tone: 'warn', reason: 'calibration failed' }
      if (hold.guiding && hold.state !== 'idle') {
        if (hold.ok) return { tone: 'ok', reason: hold.reason }
        return { tone: hold.bad ? 'bad' : 'warn', reason: hold.reason }
      }
      return null
    }
    if (id === 'record') return status && status.capture.state !== 'idle' ? { tone: 'rec', reason: 'recording' } : null
    return null
  }
  const toneText: Record<string, string> = { ok: 'ready', warn: 'needs attention', bad: 'problem', rec: 'recording' }

  const onKey = (e: KeyboardEvent) => {
    const i = TABS.findIndex((x) => x.id === tab)
    const to = e.key === 'ArrowRight' ? (i + 1) % TABS.length : e.key === 'ArrowLeft' ? (i + TABS.length - 1) % TABS.length : e.key === 'Home' ? 0 : e.key === 'End' ? TABS.length - 1 : -1
    if (to < 0) return
    e.preventDefault()
    setTab(TABS[to].id)
    tabRefs.current[TABS[to].id]?.focus()
  }

  return (
    <div className="app" data-tab={tab} data-full={full ? '1' : undefined} data-nocam={cam ? undefined : '1'}>
      <a className="skip" href="#panel">Skip to controls</a>
      <header className="top">
        <img className="mark" src="/logo-mark.svg" alt="" width="26" height="26" />
        <h1>Rust<span>Flare</span></h1>
        <span className={`conn ${connected ? 'ok' : 'bad'}`}><i aria-hidden="true" />{connected ? 'Online' : 'Reconnecting…'}</span>
        {cam && <span className="camname">{cam.name} · {cam.width}×{cam.height} · {cam.bits}-bit{cam.bayer ? ` · colour ${cam.bayer}` : ''}</span>}
        <span className="hright">
          <button type="button" className="helpbtn" onClick={() => setGuide('menu')} aria-label="Guides: a short tour of the app and a glossary">?</button>
          <button type="button" className="hfiles" onClick={() => setFilesOpen(true)} aria-label="Files: recordings and stacks">Files</button>
          <button type="button" className="themebtn" onClick={() => setTheme(theme === 'night' ? 'day' : 'night')} aria-label={theme === 'night' ? 'Switch to the daylight theme' : 'Switch to the night theme'}>
            {theme === 'night'
              ? <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><circle cx="10" cy="10" r="3.6" fill="currentColor" /><path d="M10 1.8v2.4M10 15.8v2.4M1.8 10h2.4M15.8 10h2.4M4.2 4.2l1.7 1.7M14.1 14.1l1.7 1.7M4.2 15.8l1.7-1.7M14.1 5.9l1.7-1.7" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" fill="none" /></svg>
              : <svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M16.5 12.2A7 7 0 0 1 7.8 3.5a7 7 0 1 0 8.7 8.7z" fill="currentColor" /></svg>}
          </button>
          <button type="button" className="hidebtn" onClick={() => setFull(true)}>Hide controls</button>
        </span>
      </header>
      <section className="view" aria-label="Live view" data-tour="picture">
        <div className="live-slot">
          <LiveView full={full} status={status} display={display} setDisplay={setDisplay} anchorPick={anchorPick} onPicked={() => setAnchorPick(false)} onDisplay={() => openMore('display')} region={region} />
        </div>
        <StatusStrip status={status} goto={goto} onStop={stopCapture} hideRec={tab === 'record'} clockOpen={clockOpen && tab === 'aim'} hide={tab === 'aim' ? ['sun'] : []} saved={saved} onSavedOpen={() => { openFiles(saved?.dir ?? ''); }} onSavedDismiss={dismissSaved} setup={tab !== 'camera' ? <SetupStrip status={status} onStep={onSetupStep} variant="pill" /> : undefined} />
      </section>

      <nav className="tabs" role="tablist" aria-label="Session steps" data-tour="tabs" onKeyDown={onKey}>
        {TABS.map((x) => {
          const tn = tone(x.id)
          return (
            <button
              key={x.id}
              ref={(el) => { tabRefs.current[x.id] = el }}
              type="button"
              role="tab"
              id={`tab-${x.id}`}
              data-tour={`tab-${x.id}`}
              aria-selected={tab === x.id}
              aria-controls="panel"
              tabIndex={tab === x.id ? 0 : -1}
              className={tab === x.id ? 'on' : ''}
              title={tn ? `${x.label}: ${toneText[tn.tone]}, ${tn.reason}` : undefined}
              aria-label={`${x.label}${tn ? ` (${toneText[tn.tone]}: ${tn.reason})` : ''}`}
              onClick={() => setTab(x.id)}
            >
              <TabIcon id={x.id} />
              <span>{x.label}</span>
              {tn && <ToneIcon tone={tn.tone} size={13} />}
              {tn && <span className="sr-only"> ({toneText[tn.tone]}: {tn.reason})</span>}
            </button>
          )
        })}
      </nav>

      <main ref={panelRef} className={`panel${region.active ? ' choosing' : ''}`} id="panel" role="tabpanel" aria-label={region.active ? 'Choose the region' : TABS.find((x) => x.id === tab)?.label} tabIndex={-1}>
        {region.active && <RegionPanel region={region} />}
        {!region.active && <RegionDone region={region} />}
        {!region.active && tab === 'camera' && <CameraTab status={status} region={region} next={() => goto('aim')} openOptics={() => setOpticsOpen(true)} openCalibration={() => setCalOpen('flat')} setup={<SetupStrip status={status} onStep={onSetupStep} variant="bar" />} />}
        {!region.active && tab === 'focus' && <FocusTab status={status} />}
        {!region.active && tab === 'aim' && <AimTab status={status} next={() => goto('track')} openMore={openMore} focus={aimFocus} onClockOpen={setClockOpen} />}
        {!region.active && tab === 'track' && <TrackTab status={status} anchorPick={anchorPick} setAnchorPick={setAnchorPick} goto={() => goto('aim')} next={() => goto('record')} toCamera={() => setTab('camera')} />}
        {!region.active && tab === 'record' && <RecordTab status={status} goto={(_t, f) => openMore(f)} openFiles={openFiles} saved={saved} dismissSaved={dismissSaved} toCamera={() => setTab('camera')} />}
        {!region.active && tab === 'more' && <MoreTab status={status} display={display} setDisplay={setDisplay} resetDisplay={resetDisplay} focus={focus} openFiles={openFiles} openOptics={() => setOpticsOpen(true)} opticsOpen={opticsOpen} openGuides={() => setGuide('menu')} />}
      </main>
      <StatusBar status={status} connected={connected} />
      {full && status && status.capture.state !== 'idle' && (
        <button type="button" className="fullrec" onClick={() => api('POST', '/capture/stop').catch((e) => reportError(e, 'Stop'))}><ToneIcon tone="rec" size={12} /> {status.capture.state === 'flushing' ? 'Saving' : 'Recording'}{status.capture.total ? ` ${status.capture.done}/${status.capture.total}` : ` ${status.capture.done}`} · Stop</button>
      )}
      {full && <button type="button" className="fullbtn" aria-pressed onClick={() => setFull(false)}>Show controls</button>}
      {guide === 'first' && <FirstRun onPick={startTour} onSkip={() => { markSeen(); setGuide('none') }} />}
      {guide === 'menu' && <GuidesMenu done={tourDone} onStart={startTour} onClose={() => setGuide('none')} />}
      {tour && <Tour levels={tour} setTab={setTab} onLevelDone={finishLevel} onClose={() => setTour(null)} />}
      {filesOpen && <FileManagerScreen status={status} onClose={() => setFilesOpen(false)} />}
      {calOpen && <CalibrationModal status={status} start={calOpen} onClose={() => setCalOpen(null)} />}
      {opticsOpen && <OpticalSetupsModal status={status} onClose={() => setOpticsOpen(false)} />}
    </div>
  )
}

/**
 * One reserved line at the bottom for messages (errors, lost target, connection), so showing or hiding one never moves the
 * controls. Tap a long message to read all of it (it opens upwards over the page, it does not push anything).
 */
function StatusBar({ status, connected }: { status: Status | null; connected: boolean }) {
  const [open, setOpen] = useState(false)
  const lost = !!status?.tracking?.lost
  const held = !!status?.guiding?.held
  let tone: 'bad' | 'warn' | '' = ''
  let text = ''
  // things the user has to know about stay until dismissed, newest first
  const notices = (status?.notices ?? []).filter((n) => !n.acked).reverse()
  const [uiError, clearUiError] = useUiError()
  const dismiss = (id?: number) => api('POST', '/notices/ack', id === undefined ? {} : { id }).catch((e) => reportError(e, 'Dismissing the message'))
  // the messages the server's state gives rise to, most important first; each can be dismissed. A dismissed one stays away only while it reads the same
  // and has not ended: when the condition ends, or the words change (a new cause), it shows again.
  const derived: { tone: 'bad' | 'warn'; text: string }[] = []
  if (status?.error && !(lost && /^tracking lost/i.test(status.error))) derived.push({ tone: 'bad', text: explainStatus(status.error) })
  if (status?.auto_flip?.message && (status.auto_flip.stage === 'flipping' || status.auto_flip.stage === 'done')) derived.push({ tone: 'warn', text: status.auto_flip.message }) // an active flip explains everything else
  if (status?.capture?.stopped_early) derived.push({ tone: 'bad', text: status.capture.stopped_early })
  if (lost && status?.guiding?.dead_reckoning) derived.push({ tone: 'warn', text: 'Sun not visible: guiding goes on from the measured drift to keep the framing.' })
  else if (lost) derived.push({ tone: 'bad', text: held ? 'Target lost: guiding is paused and resumes by itself when the limb is back in view.' : 'Target lost: slew it back into view (Aim) or restart tracking.' })
  else if (held) derived.push({ tone: 'warn', text: 'Guiding is paused until the target is found again.' })
  else if (status?.sun_held) derived.push({ tone: 'warn', text: 'Sun hidden or unclear (cloud?): holding its last position.' })
  if (status?.auto_flip?.message && status.auto_flip.stage !== 'off') derived.push({ tone: 'warn', text: status.auto_flip.message })
  const [barGone, setBarGone] = useState<string[]>(() => { try { return JSON.parse(sessionStorage.getItem('rf.barGone') ?? '[]') } catch { return [] } })
  const derivedKey = derived.map((d) => d.text).join('\n')
  useEffect(() => {
    if (!status) return
    const keep = barGone.filter((g) => derived.some((d) => d.text === g))
    if (keep.length !== barGone.length) { setBarGone(keep); sessionStorage.setItem('rf.barGone', JSON.stringify(keep)) }
  }, [derivedKey, !!status]) // eslint-disable-line react-hooks/exhaustive-deps
  const shown = derived.find((d) => !barGone.includes(d.text))
  const dismissDerived = (text: string) => { const next = [...barGone, text]; setBarGone(next); sessionStorage.setItem('rf.barGone', JSON.stringify(next)) }
  if (!connected && !status) { tone = 'warn'; text = 'Connecting to the RustFlare server…' }
  else if (uiError) { tone = 'bad'; text = uiError }
  else if (notices.length) { tone = notices.some((n) => n.level === 'error') ? 'bad' : 'warn'; text = notices[0].text + (notices.length > 1 ? ` (+${notices.length - 1} more)` : '') }
  else if (shown) { tone = shown.tone; text = shown.text }
  const count = (uiError ? 1 : 0) + notices.length + derived.filter((d) => !barGone.includes(d.text)).length
  const closeDismiss = (f: () => void) => () => { setOpen(false); f() }
  return (
    <div className={`sbar ${tone}`} role="status" aria-live="polite">
      {text ? (
        <button type="button" className="sbar-btn" aria-expanded={open} data-open={open} aria-label={`${text}. ${count > 1 ? `${count} messages. ` : ''}Tap to read all of it.`} onClick={() => setOpen(!open)}>
          <i aria-hidden="true" /><span aria-hidden="true">{text}</span>
          {count > 1 && <b className="sbar-count" aria-hidden="true">{count}</b>}
          <svg className="sbar-chev" viewBox="0 0 16 16" width="18" height="18" aria-hidden="true" focusable="false"><path d="M3 10.5l5-5 5 5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      ) : <span className="sbar-btn"><span className="sbar-idle">Ready</span></span>}
      {status?.version && <span className="sbar-ver" title="RustFlare version">v{status.version}</span>}
      {uiError && <button type="button" className="sbar-dismiss" onClick={() => { setOpen(false); clearUiError() }}>Dismiss</button>}
      {!uiError && notices.length === 0 && shown && text === shown.text && <button type="button" className="sbar-dismiss" title="Hide this message (it comes back if it happens again)" onClick={() => { setOpen(false); dismissDerived(shown.text) }}>Dismiss</button>}
      {!uiError && notices.length > 0 && <button type="button" className="sbar-dismiss" onClick={() => { setOpen(false); void dismiss() }}>{notices.length > 1 ? 'Dismiss all' : 'Dismiss'}</button>}
      {open && text && (notices.length
        ? <div className="sbar-pop">{notices.map((n) => <p key={n.id} className={n.level}><b>{n.at}</b> {n.text} <button type="button" className="link" onClick={() => void dismiss(n.id)}>Dismiss</button></p>)}</div>
        : <div className="sbar-pop"><p className={tone === 'bad' ? 'error' : 'warning'} onClick={() => setOpen(false)}>{text}</p>
          {uiError ? <button type="button" className="link" onClick={closeDismiss(clearUiError)}>Dismiss</button> : shown && text === shown.text ? <button type="button" className="link" onClick={closeDismiss(() => dismissDerived(shown.text))}>Dismiss</button> : null}</div>)}
    </div>
  )
}

/** A small line icon for a tab, above its label on a phone and beside it on a wide screen (the label stays: the tests and screen readers use it). */
function TabIcon({ id }: { id: TabId }) {
  const p = { viewBox: '0 0 20 20', width: 18, height: 18, fill: 'none', stroke: 'currentColor', strokeWidth: 1.6, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true, className: 'tabico' } as const
  switch (id) {
    case 'camera': return <svg {...p}><rect x="2.5" y="5.5" width="15" height="10.5" rx="2" /><circle cx="10" cy="10.7" r="3" /><path d="M7 5.5l1-2h4l1 2" /></svg>
    case 'focus': return <svg {...p}><path d="M3 7V3.5h3.5M17 7V3.5h-3.5M3 13v3.5h3.5M17 13v3.5h-3.5" /><circle cx="10" cy="10" r="2.4" /></svg>
    case 'aim': return <svg {...p}><circle cx="10" cy="10" r="6" /><path d="M10 1.5v4M10 14.5v4M1.5 10h4M14.5 10h4" /></svg>
    case 'track': return <svg {...p}><circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="1.6" fill="currentColor" /></svg>
    case 'record': return <svg {...p}><circle cx="10" cy="10" r="7" /><circle cx="10" cy="10" r="3.4" fill="currentColor" /></svg>
    default: return <svg {...p}><circle cx="4.5" cy="10" r="1.3" fill="currentColor" /><circle cx="10" cy="10" r="1.3" fill="currentColor" /><circle cx="15.5" cy="10" r="1.3" fill="currentColor" /></svg>
  }
}
