import { api, Status } from '../api'
import { ErrorLine, Switch, useAction } from './ui'

/**
 * What happens when a recording finishes by itself (a set number of repeats or cycles, or a limit), asked for here and armed for that one recording:
 * the camera's cooler is switched off (with the gentle warm-up of a cold sensor, which takes minutes), and/or the Pi is powered off. A power-off sends
 * the mount home first, waits for the cooler, the mount and the stacking, then counts down 60 s and can be cancelled. Never after a stop or a failure.
 */
export function PowerOffControl({ status }: { status: Status | null }) {
  const { err, run } = useAction()
  const po = status?.power_off
  const available = !!status?.power_off_available
  const cooler = status?.camera?.cooler
  const hasCooler = !!cooler?.available
  const why = !available ? "Powering the Pi off needs the permission the package installs (a polkit rule): it is not there. Reinstall the package." : null
  return (
    <div className="poweroff">
      {hasCooler && (
        <Switch label="Switch the camera's cooler off when the recording finishes by itself" checked={!!status?.cooler_off_when_done}
          onChange={(on) => run(() => api('PUT', '/cooler-off-when-done', { enabled: on }))}
          hint="The cooler is warmed up gently first (a degree every 15 s: it can take several minutes with a cold sensor), then switched off. The Pi stays on. Not when you press Stop or the recording fails." />
      )}
      <Switch label="Power off the Pi when the recording finishes by itself" checked={!!po} disabled={!available} describedBy={why ? 'poweroff-why' : undefined}
        onChange={(on) => run(() => api('PUT', '/power-off-when-done', { enabled: on }))}
        hint={`When a recording with a set number of repeats, cycles, frames or time finishes: the mount goes home${hasCooler ? ', a cooler that is on is warmed up gently and switched off (this can take several minutes)' : ''}, the stacking finishes, a 60 second countdown (switch this off to cancel) and the Pi powers off. Not when you press Stop or the recording fails. The Pi cannot be switched on again from here: use its power button.`} />
      {why && <p className="gate-why hint-text" id="poweroff-why" role="note">{why}</p>}
      {po && <p role="status" aria-live="polite"><b>{po.phase === 'countdown' ? `Power off in ${po.seconds_left} s` : po.phase === 'armed' ? 'Armed' : 'Waiting to power off'}</b> · {po.message}</p>}
      <ErrorLine error={err} />
    </div>
  )
}
