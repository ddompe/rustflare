import { Status } from '../api'
import { FocusAssist } from './FocusAssist'
import { FocuserPanel } from './FocuserPanel'
import { Disclosure } from './ui'
import { DeviceCard } from './DeviceCard'
import { useDatasheet } from '../datasheet'

/**
 * Focusing, in one place: the focus assist (a score and its history, which works with or without a focuser, for focusing by hand) and, with a
 * focuser connected, the focuser's own controls. The picture stays on top, so the score and the buttons are used while looking at it.
 */
export function FocusTab({ status }: { status: Status | null }) {
  // the unit's own facts in the same card as the camera's and the mount's (model, firmware, position range, backlash, temperature)
  const sheet = useDatasheet('focuser', status, status?.focuser ? `${status.focuser.driver}/${status.focuser.id}` : null)
  return (
    <>
      <Disclosure tour="focus" open title="Focus assist" summary={status?.focus?.enabled ? `score ${status.focus.lucky?.toFixed(2) ?? '…'}` : 'off'}>
        <FocusAssist status={status} />
      </Disclosure>
      <Disclosure tour="focuser" open title="Focuser" summary={status?.focuser ? `${status.focuser.position} of ${status.focuser.max_step}` : 'none connected'}>
        <FocuserPanel status={status} />
      </Disclosure>
      {status?.focuser && <DeviceCard kind="focuser" data={sheet} />}
    </>
  )
}
