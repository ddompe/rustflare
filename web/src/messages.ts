import { useEffect, useState, useSyncExternalStore } from 'react'
import { explainStatus, Status, StorageInfo } from './api'
import { Saved, sizeText } from './saved'

/**
 * The status bar's messages: advice or a warning about the equipment or the plan, short enough to read at arm's length, with the long form behind a tap.
 * A chip on the picture is about what you are looking at; a message is about the setup. See docs/project/proposal-record-tab.md.
 */
export type Severity = 'bad' | 'warn' | 'info'
export type MessageGo = 'storage' | 'stacking' | 'files' | 'camera'
export interface Message {
  /** Stable and readable (`drive.usb3`), never derived from the wording. */
  id: string
  /** The condition's signature: a dismissed message stays dismissed while id and sig are unchanged, and shows again when the sig changes or the condition ends and returns. */
  sig: string
  severity: Severity
  /** About 40 characters: what is wrong and what to do. */
  text: string
  /** The long form, shown only when the bar is opened. */
  detail?: string
  action?: { label: string; go: MessageGo; path?: string }
  /** Good to know while planning a recording: shown only while the Record tab is open (but a dismissal is kept either way). */
  recordOnly?: boolean
}

/** What the Record tab's plan found out about the drive (the form lives there): how long the RAM buffer lasts at full camera speed, or null when the plan is fine. */
let plan: { slowDriveSecs: number } | null = null
const listeners = new Set<() => void>()
export function setPlanProblem(next: { slowDriveSecs: number } | null) {
  if ((plan?.slowDriveSecs ?? null) === (next?.slowDriveSecs ?? null)) return
  plan = next
  listeners.forEach((l) => l())
}
export const usePlanProblem = () => useSyncExternalStore((l) => { listeners.add(l); return () => { listeners.delete(l) } }, () => plan)

const RANK: Record<Severity, number> = { bad: 0, warn: 1, info: 2 }

/** All the messages the current state gives rise to, worst first (the order inside a severity is the order below). */
export function messagesFor(status: Status | null, storage: StorageInfo | null, saved: Saved | null, planProblem: { slowDriveSecs: number } | null = null): Message[] {
  const out: Message[] = []
  if (!status) return out
  const lost = !!status.tracking?.lost
  const held = !!status.guiding?.held
  const c = status.capture
  const cam = status.camera
  if (status.error && !(lost && /^tracking lost/i.test(status.error))) out.push({ id: 'error', sig: status.error, severity: 'bad', text: explainStatus(status.error) })
  if (status.auto_flip?.message && (status.auto_flip.stage === 'flipping' || status.auto_flip.stage === 'done')) out.push({ id: 'flip', sig: status.auto_flip.message, severity: 'warn', text: status.auto_flip.message }) // an active flip explains everything else
  if (c.stopped_early) out.push({ id: 'recording.early', sig: c.stopped_early, severity: 'bad', text: c.stopped_early })
  if (c.frames_lost) out.push({ id: 'frames.lost', sig: c.frames_lost, severity: 'bad', text: c.frames_lost })
  if (lost && status.guiding?.dead_reckoning) out.push({ id: 'target', sig: 'dead_reckoning', severity: 'warn', text: 'Sun not visible: guiding goes on from the measured drift to keep the framing.' })
  else if (lost) out.push({ id: 'target', sig: held ? 'lost_held' : 'lost', severity: 'bad', text: held ? 'Target lost: guiding is paused and resumes by itself when the limb is back in view.' : 'Target lost: slew it back into view (Aim) or restart tracking.' })
  else if (held) out.push({ id: 'target', sig: 'held', severity: 'warn', text: 'Guiding is paused until the target is found again.' })
  else if (status.sun_held) out.push({ id: 'sun.held', sig: 'held', severity: 'warn', text: 'Sun hidden or unclear (cloud?): holding its last position.' })
  if (status.auto_flip?.message && status.auto_flip.stage !== 'off') out.push({ id: 'flip.plan', sig: status.auto_flip.message, severity: 'warn', text: status.auto_flip.message })

  if (saved) out.push({ id: 'recording.saved', sig: saved.file, severity: saved.early ? 'warn' : 'info', text: `Saved ${saved.name}${saved.size != null ? ` · ${sizeText(saved.size)}` : ''}${saved.early ? ' · stopped early' : ''}`, action: { label: 'Open in Files', go: 'files', path: saved.dir } })
  if (storage) {
    if (!storage.available) out.push({ id: 'drive.missing', sig: `${storage.label}|${storage.problem ?? ''}`, severity: 'bad', text: `Drive not available${storage.problem ? `: ${storage.problem}` : ''}`, action: { label: 'Change', go: 'storage' } })
    if (storage.warning) out.push({ id: 'drive.usb3', sig: `${storage.label}|${storage.warning}`, severity: 'warn', text: 'USB 3 drive: use a USB 2 port', detail: `${storage.warning} On a Pi 5 a USB 3 camera and a USB 3 drive together can drop both off the bus under load. Stop recording, move the drive to a black USB 2.0 port and wait for it to mount.`, action: { label: 'How', go: 'storage' } })
    // good-to-know notes about the drive belong to planning a recording: they show while the Record tab is open
    if (storage.max_file_bytes != null) out.push({ id: 'drive.fat32', recordOnly: true, sig: storage.label, severity: 'info', text: 'Drive is FAT32: files split at 4 GB', detail: 'A single file cannot exceed 4 GB on this drive, so a long recording is split into several files. Reformat it to exFAT or ext4 for long captures.', action: { label: 'Change', go: 'storage' } })
    if (storage.internal) out.push({ id: 'drive.sdcard', recordOnly: true, sig: storage.label, severity: 'info', text: 'Saving to the SD card: short bursts only', detail: 'The SD card writes at roughly 30 to 90 MB/s, so a full-rate recording fills the RAM buffer in seconds and then drops frames (or slows the camera, if you chose to wait for the disk). It suits a short, fast event up to the buffer size, and the stack-only and best-frames modes. The system keeps a reserve free: a recording stops before it would use it.', action: { label: 'Change', go: 'storage' } })
  }
  const busy = c.state !== 'idle'
  if (busy && c.buffer_capacity > 0 && c.buffer_queued / c.buffer_capacity >= 0.85) {
    const dropping = (c.dropped ?? 0) > 0
    out.push({ id: 'buffer.high', sig: dropping ? 'dropping' : 'high', severity: dropping ? 'bad' : 'warn', text: `Buffer ${Math.round((100 * c.buffer_queued) / c.buffer_capacity)}%: the drive is too slow`, detail: `${c.buffer_queued} of ${c.buffer_capacity} frames are waiting to be written (${c.disk_mb_s.toFixed(0)} MB/s). ${dropping ? 'Frames are being dropped.' : 'Once it is full the camera slows to the speed of the drive.'}` })
  }
  if (planProblem) {
    const secs = planProblem.slowDriveSecs
    const t = secs < 90 ? `${Math.round(secs)} s` : `${(secs / 60).toFixed(1)} min`
    out.push({ id: 'plan.slow_drive', recordOnly: true, sig: String(Math.round(secs / 10)), severity: 'warn', text: `Drive too slow: buffer full after ${t}`, detail: `At the camera's full speed this recording writes faster than the drive can take it, so the RAM buffer is full after ${t}. Then the camera slows to the drive's speed (Never lose frames) or frames are dropped (Keep camera speed). 8-bit, a smaller region or shorter bursts avoid it.`, action: { label: 'Change', go: 'storage' } })
  }
  const a = status.after_burst
  if (a && a.mode !== 'video' && !a.stacker_connected) out.push({ id: 'stacker.off', sig: a.mode, severity: 'warn', text: 'Stacker off: bursts saved as video', detail: 'The stacker is not running, so bursts are saved as video for now. RustFlare tries to restart it by itself; if it stays off, restart the Pi (More > Stacking has details).', action: { label: 'Open', go: 'stacking' } })
  if (cam?.usb?.slow) {
    const kind = cam.usb.speed_mbps <= 480 ? 'USB 2' : `${cam.usb.speed_mbps} Mbit/s`
    out.push({ id: 'camera.usb', sig: kind, severity: 'warn', text: `Camera on ${kind}: frame rate limited`, detail: `This camera is on a ${kind} link, which limits its frame rate (a cooled 3008 x 3008 camera gives about 4 fps instead of 20). Use a blue USB 3 port and the camera's own USB 3 cable.`, action: { label: 'Camera', go: 'camera' } })
  }
  return out.sort((x, y) => RANK[x.severity] - RANK[y.severity])
}

const KEY = 'rf.msgGone'
const read = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(KEY) ?? '{}') } catch { return {} } }

/**
 * Which messages the user has dismissed: id -> sig, kept in localStorage so a reload or a tablet that slept does not bring them back. A dismissal is forgotten
 * once its condition ends (the message is no longer there), so the message shows again the next time it happens; a changed sig shows it again at once.
 */
export function useDismissed(live: Message[], ready: boolean): [(m: Message) => boolean, (m: Message) => void] {
  const [gone, setGone] = useState<Record<string, string>>(read)
  const liveIds = live.map((m) => m.id).join('|')
  useEffect(() => {
    if (!ready) return
    const ids = new Set(live.map((m) => m.id))
    const keep = Object.fromEntries(Object.entries(gone).filter(([id]) => ids.has(id)))
    if (Object.keys(keep).length !== Object.keys(gone).length) { setGone(keep); localStorage.setItem(KEY, JSON.stringify(keep)) }
  }, [liveIds, ready]) // eslint-disable-line react-hooks/exhaustive-deps
  const dismissed = (m: Message) => gone[m.id] === m.sig
  const dismiss = (m: Message) => { const next = { ...read(), [m.id]: m.sig }; setGone(next); localStorage.setItem(KEY, JSON.stringify(next)) }
  return [dismissed, dismiss]
}
