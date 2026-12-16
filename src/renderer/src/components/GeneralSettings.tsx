import VerticalSwitch from './VerticalSwitch'
import { useState, type JSX } from 'react'
import type { GeneralSettings as Settings } from '../../../shared/tickets'

const labels = { intercity: 'Intercity Bus', subway: 'Subway', train: 'Train' }
export default function GeneralSettings({
  settings,
  save
}: {
  settings: Settings
  save: (settings: Settings) => boolean
}): JSX.Element {
  const [changes, setChanges] = useState<Partial<Settings>>({})
  const draft = { ...settings, ...changes }
  const [saved, setSaved] = useState(false)

  function update(change: Partial<Settings>): void {
    setSaved(false)
    setChanges({ ...changes, ...change })
  }
  function move(index: number, step: number): void {
    const priority = [...draft.priority]
    priority.splice(index + step, 0, ...priority.splice(index, 1))
    update({ priority })
  }
  return (
    <form
      className="planner-general"
      data-unsaved={Object.keys(changes).length > 0}
      onSubmit={(e) => {
        e.preventDefault()
        const ok = save({ ...draft, stayingMessage: draft.stayingMessage.trim() })
        if (ok) setChanges({})
        setSaved(ok)
      }}
    >
      <label className="planner-setting">
        Staying Message
        <input
          required
          value={draft.stayingMessage}
          onChange={(e) => update({ stayingMessage: e.target.value })}
        />
      </label>
      <div className="planner-setting">
        Transportation Priority
        <ol>
          {draft.priority.map((mode, i) => (
            <li key={mode}>
              <span>{labels[mode]}</span>
              {[-1, 1].map((step) => (
                <button
                  type="button"
                  key={step}
                  disabled={i + step < 0 || i + step >= 3}
                  aria-label={'Move ' + labels[mode] + (step === 1 ? ' down' : ' up')}
                  onClick={() => move(i, step)}
                >
                  {step === 1 ? '↓' : '↑'}
                </button>
              ))}
            </li>
          ))}
        </ol>
      </div>
      <div className="planner-setting">
        Time Priority
        <VerticalSwitch
          label="Time Priority"
          up="Fewest Travel Legs"
          down="Shortest Time"
          checked={draft.shortest}
          onChange={(shortest) => update({ shortest })}
        />
      </div>
      <div className="planner-setting">
        Default Time Range
        <div className="planner-preferred-range">
          <label>
            From
            <input
              required
              type="time"
              value={draft.from}
              onChange={(e) => update({ from: e.target.value })}
            />
          </label>
          <label>
            Until
            <input
              required
              type="time"
              min={draft.from}
              value={draft.until}
              onChange={(e) => update({ until: e.target.value })}
            />
          </label>
        </div>
      </div>
      <div className="planner-setting">
        Zone organization preference
        <VerticalSwitch
          label="Zone organization preference"
          up="Current area"
          down="New area"
          checked={draft.zoneBy === 'newArea'}
          onChange={(next) => {
            save({ ...settings, zoneBy: next ? 'newArea' : 'currentArea' })
          }}
        />
      </div>
      <div className="planner-setting">
        Companionship departure time different warnings
        <VerticalSwitch
          label="Companionship departure time different warnings"
          up="Off"
          down="On"
          checked={draft.departureWarnings !== false}
          onChange={(departureWarnings) => update({ departureWarnings })}
        />
      </div>
      <button disabled={!draft.stayingMessage.trim()}>Save general settings</button>
      {saved && <span role="status">Settings saved.</span>}
    </form>
  )
}
