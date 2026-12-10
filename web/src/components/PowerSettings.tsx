import { api, Status } from '../api'
import { ErrorLine, Segmented, Switch, ToneIcon, useAction } from './ui'

type KeepAwake = 'recording' | 'always' | 'never'

/** What the machine reports about its power, in words, and the three choices that act on it. Shown only where there is something to show. */
export function PowerSettings({ status }: { status: Status | null }) {
  const { err, run } = useAction()
  const p = status?.power
  if (!p) return null
  const set = (patch: Record<string, unknown>) => run(() => api('PUT', '/power', patch))
  const b = p.battery
  const pi = p.pi
  const canSleep = p.can_sleep || p.has_lid
  const uvStop = p.settings.undervoltage_stop_s
  return (
    <div className="power">
      {pi && (
        <div role="group" aria-label="Power supply">
          <p className="hint-text">
            {pi.undervoltage_now
              ? <><ToneIcon tone="warn" size={14} /> <b>Under-voltage right now.</b> The power supply is too weak: use the official supply and a good cable, and a powered USB hub for the camera and the drive.</>
              : <><ToneIcon tone="ok" size={14} /> The supply is fine now.</>}
            {pi.input_v != null ? <> Input <b>{pi.input_v.toFixed(2)} V</b>{p.lowest_input_v != null && p.lowest_input_v < pi.input_v - 0.05 ? <> (lowest seen {p.lowest_input_v.toFixed(2)} V)</> : null}.</> : null}
            {p.undervoltage_events > 0 ? <> {p.undervoltage_events} under-voltage episode{p.undervoltage_events === 1 ? '' : 's'} since RustFlare started.</> : null}
            {pi.undervoltage_since_boot && p.undervoltage_events === 0 ? <> Under-voltage has happened since the Pi booted.</> : null}
          </p>
          {pi.usb_max_current != null && (
            <p className="hint-text" data-testid="usb-current">
              USB current limit: <b>{pi.usb_max_current ? 'lifted (usb_max_current_enable=1)' : 'default'}</b>.{' '}
              {pi.usb_max_current
                ? 'The USB ports may draw up to 1.6 A in total. That is only safe on a supply that really delivers 5 V at 5 A.'
                : 'A Raspberry Pi 5 keeps the USB ports to 600 mA in total unless it knows the supply can deliver 5 A. If the camera or the drive drops off under load, see Troubleshooting before changing it: it is only safe with a verified 5 V / 5 A supply.'}
            </p>
          )}
          <Segmented<string> label="If the supply stays too weak during a recording" value={String(uvStop)} onChange={(v) => void set({ undervoltage_stop_s: parseFloat(v) })}
            options={[{ id: '0', label: 'Only warn' }, { id: '10', label: 'Stop after 10 s' }, { id: '60', label: 'Stop after 60 s' }]} />
          <p className="hint-text">Stopping saves what was recorded, but does not make a weak supply safer, so the default is to warn.</p>
        </div>
      )}
      {b && (
        <div role="group" aria-label="Battery">
          <p className="hint-text">
            <ToneIcon tone={b.charging || b.on_ac ? 'ok' : b.percent <= 15 ? 'warn' : 'info'} size={14} /> Battery <b>{Math.round(b.percent)}%</b>, {b.charging ? 'charging' : b.on_ac ? 'on the mains' : 'discharging'}
            {b.minutes_left != null ? <>, about {b.minutes_left >= 90 ? `${(b.minutes_left / 60).toFixed(1)} h` : `${Math.round(b.minutes_left)} min`} left</> : null}.
          </p>
          <Switch label="Stop and save a recording when the battery is nearly empty" checked={p.settings.low_battery_stop} onChange={(v) => void set({ low_battery_stop: v })}
            hint={`At ${p.settings.low_battery_percent}% while it is discharging (never on the mains): the recording is stopped and flushed to the drive, so the file is not lost.`} />
          {p.settings.low_battery_stop && (
            <>
              <Segmented<string> label="Stop at" value={String(p.settings.low_battery_percent)} onChange={(v) => void set({ low_battery_percent: parseFloat(v) })}
                options={['5', '10', '15'].map((x) => ({ id: x, label: `${x}%` }))} />
              <Switch label="Then power the computer off" checked={p.settings.low_battery_poweroff} onChange={(v) => void set({ low_battery_poweroff: v })}
                hint="After 20 seconds, once the recording is saved; it is cancelled if the power comes back." />
            </>
          )}
          {p.low_battery_action && <p className="hint-text" role="status">{p.low_battery_action === 'poweroff' ? 'The recording was stopped and saved: the computer powers off in a few seconds unless the power returns.' : 'The recording was stopped and saved because the battery is nearly empty.'}</p>}
        </div>
      )}
      {canSleep && (
        <div role="group" aria-label="Keep the computer awake">
          <Segmented<KeepAwake> label="Keep the computer awake" value={p.settings.keep_awake} onChange={(v) => void set({ keep_awake: v })}
            options={[{ id: 'recording', label: 'While recording or tracking' }, { id: 'always', label: 'Always while running' }, { id: 'never', label: 'Never' }]} />
          <p className="hint-text">
            {p.awake_held ? <><ToneIcon tone="ok" size={14} /> The computer is being kept awake now.</> : 'Not holding the computer awake now.'}
            {p.awake_error ? <> {p.awake_error}: the computer may sleep.</> : null}
          </p>
          <p className="hint-text">Stops the computer sleeping{p.has_lid ? ', or closing the lid putting it to sleep,' : ''} in the middle of a recording. It does not stop the power button, a battery that runs flat, or a desktop that darkens its own screen.</p>
        </div>
      )}
      <ErrorLine error={err} />
    </div>
  )
}
