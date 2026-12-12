import VerticalSwitch from './VerticalSwitch'
import { useEffect, useState, type JSX } from 'react'
import type { GeneralSettings as Settings } from '../../../shared/tickets'

const labels = { intercity: 'Intercity Bus', subway: 'Subway', train: 'Train' }
export default function GeneralSettings({
  settings,
  save
}: {
  settings: Settings
  save: (settings: Settings) => boolean
}): JSX.Element {
  const [draft, setDraft] = useState(settings)
  const [saved, setSaved] = useState(false)
  useEffect(() => setDraft(settings), [settings])
  function update(change: Partial<Settings>): void {
    setSaved(false)
    setDraft({ ...draft, ...change })
  }
  function move(index: number, step: number): void {
    const priority = [...draft.priority]
    priority.splice(index + step, 0, ...priority.splice(index, 1))
    update({ priority })
  }
  return (
    <form
      className="planner-general"
      onSubmit={(e) => {
        e.preventDefault()
        setSaved(save({ ...draft, stayingMessage: draft.stayingMessage.trim() }))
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
      <button disabled={!draft.stayingMessage.trim()}>Save general settings</button>
      {saved && <span role="status">Settings saved.</span>}
    </form>
  )
}
