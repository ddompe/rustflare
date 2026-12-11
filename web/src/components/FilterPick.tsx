import { Status } from '../api'
import { Field } from './ui'

/**
 * The filter of a recording or of one lane: one of the filters of the connected wheel, or "no change" (the wheel is left where it is). With no
 * wheel it is greyed with the reason written under it, never hidden (ADR 0021). The wheel is turned to the filter and read back before the
 * first frame of the recording or lane (ADR 0042).
 */
export function FilterPick({ status, label, value, onChange }: { status: Status | null; label: string; value: string; onChange: (v: string) => void }) {
  const w = status?.filter_wheel ?? null
  const known = !!w && w.filters.includes(value)
  const why = !w
    ? value
      ? `No filter wheel is connected, so a recording through ${value} will not start: connect the wheel on the Camera tab (Filter wheel), or choose No change.`
      : 'No filter wheel is connected: connect one on the Camera tab (Filter wheel) to choose a filter here.'
    : value && !known
      ? `${value} is not a filter of this wheel now: the recording will not start until you choose one that is.`
      : w.stuck
        ? 'The wheel has not said it arrived: reconnect it on the Camera tab.'
        : value
          ? 'The wheel turns to it and is read back before the first frame; the turn is not part of the recording.'
          : 'The wheel stays where it is.'
  return (
    <Field label={label} hint={<span role="note">{why}</span>}>
      {(id) => (
        <select id={id} value={value} disabled={!w && !value} onChange={(e) => onChange(e.target.value)}>
          <option value="">No change{w?.filter ? ` (now ${w.filter})` : ''}</option>
          {w?.filters.map((f, i) => <option key={i} value={f}>{f}</option>)}
          {value && !known && <option value={value}>{value} ({w ? 'not in this wheel' : 'no wheel connected'})</option>}
        </select>
      )}
    </Field>
  )
}
