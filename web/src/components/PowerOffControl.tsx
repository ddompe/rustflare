import { api, Status } from '../api'
import { ErrorLine, Switch, useAction } from './ui'

/**
 * Power the Pi off when a recording finishes by itself (a set number of repeats or cycles, or a limit): the mount goes home, the stacking finishes, a
 * countdown the owner can cancel, then the power-off. Never after a stop or a failure, never with the camera's cooler on (the cooler is the owner's).
 * It is armed for one recording (and expires after a day), not remembered.
 */
export function PowerOffControl({ status }: { status: Status | null }) {
  const { err, run } = useAction()
  const po = status?.power_off
  const available = !!status?.power_off_available
  const cooler = status?.camera?.cooler
  const coolerOn = !!cooler?.available && cooler.on
  const why = !available ? "Powering the Pi off needs the permission the package installs (a polkit rule): it is not there. Reinstall the package." : null
  return (
    <div className="poweroff">
      <Switch label="Power off the Pi when the recording finishes by itself" checked={!!po} disabled={!available} describedBy={why ? 'poweroff-why' : undefined}
        onChange={(on) => run(() => api('PUT', '/power-off-when-done', { enabled: on }))}
        hint="When a recording with a set number of repeats, cycles, frames or time finishes: the mount goes home, the stacking finishes, a 60 second countdown (switch this off to cancel) and the Pi powers off. Not when you press Stop, not when the recording fails, and not while the camera's cooler is on. The Pi cannot be switched on again from here: use its power button." />
      {why && <p className="gate-why hint-text" id="poweroff-why" role="note">{why}</p>}
      {po && <p role="status" aria-live="polite"><b>{po.phase === 'countdown' ? `Power off in ${po.seconds_left} s` : po.phase === 'armed' ? 'Armed' : 'Waiting to power off'}</b> · {po.message}</p>}
      {po && coolerOn && <p className="warn" role="note">The camera's cooler is on, so the Pi will not be powered off when the recording finishes. Switch the cooler off yourself first (the Camera tab warms it up gently).</p>}
      <ErrorLine error={err} />
    </div>
  )
}
