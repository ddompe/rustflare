import { useEffect, useState } from 'react'
import { api, reportError } from './api'

/**
 * Video or long exposure. Video is the live view as it always was: short exposures, many pictures a second. A long exposure is for finding stars
 * (plate solving, framing a dim object): one picture every few seconds, stretched so faint things show. It is a screen choice, kept in this
 * browser: switching remembers the video exposure and the stretch and puts them back when you come back.
 */
export type ExposureMode = 'video' | 'long'
const KEY = 'rf.exposureMode'
let mode: ExposureMode = (localStorage.getItem(KEY) as ExposureMode) === 'long' ? 'long' : 'video'
const listeners = new Set<() => void>()
const emit = () => listeners.forEach((l) => l())

export function useExposureMode(): [ExposureMode, (m: ExposureMode, exposureUs?: number | null, stretch?: boolean) => void] {
  const [, force] = useState(0)
  useEffect(() => { const l = () => force((n) => n + 1); listeners.add(l); return () => { listeners.delete(l) } }, [])
  /** Switches the mode and sets the exposure of the new one (the one given, else the one used last time in that mode). */
  const set = (m: ExposureMode, exposureUs?: number | null, stretch?: boolean) => {
    const was = mode
    mode = m
    localStorage.setItem(KEY, m)
    emit()
    const store = (k: string, v: number) => localStorage.setItem(k, String(v))
    const get = (k: string, d: number) => { const v = parseFloat(localStorage.getItem(k) ?? ''); return Number.isFinite(v) ? v : d }
    if (was !== m && exposureUs != null && stretch != null) {
      // leaving a mode remembers its exposure; entering one restores the last used there
      store(was === 'long' ? 'rf.longExposureUs' : 'rf.videoExposureUs', exposureUs)
      localStorage.setItem(was === 'long' ? 'rf.longStretch' : 'rf.videoStretch', stretch ? '1' : '0')
      const next = get(m === 'long' ? 'rf.longExposureUs' : 'rf.videoExposureUs', m === 'long' ? 10_000_000 : 5_000)
      const nextStretch = localStorage.getItem(m === 'long' ? 'rf.longStretch' : 'rf.videoStretch')
      const wantStretch = nextStretch == null ? m === 'long' : nextStretch === '1'
      api('PUT', '/camera/control', { id: 'exposure_us', value: next }).catch((e) => reportError(e, 'Setting the exposure'))
      api('PUT', '/preview', { stretch: wantStretch }).catch((e) => reportError(e, 'Changing auto-stretch'))
    }
  }
  return [mode, set]
}
