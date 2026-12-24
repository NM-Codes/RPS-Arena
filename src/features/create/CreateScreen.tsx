import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { PageShell } from '../../components/ui/PageShell'
import { useNav } from '../../hooks/useNav'
import { ROOM_NAME_MAX } from '../../shared/constants'
import { defaultRoomName } from '../../shared/validation'
import { createErrorField, createFieldError, createInfoChips } from '../home/createForm'
import { focusField, NAME_FIELD_ID, visibleNotice } from '../home/entryForm'
import { NameField, StatusRegion, TextField } from '../home/fields'
import { useEntryForm } from '../home/useEntryForm'

const ROOM_NAME_ID = 'room-name'

/**
 * Create a room: name (remembered), optional room name, the fixed game settings as info chips, and the one yellow
 * button. On success the client sets `state.roomCode` and App swaps this page for the room's lobby.
 */
export function CreateScreen() {
  const { back } = useNav()
  const { state, client, name, setName, pending, connecting, dismissedNotice, dismissNotice, run } = useEntryForm()
  const [roomName, setRoomName] = useState('')
  const [nameError, setNameError] = useState('')
  const [roomNameErr, setRoomNameErr] = useState('')
  const [formError, setFormError] = useState('')

  function show(field: 'name' | 'roomName' | 'form', error: string) {
    setNameError(field === 'name' ? error : '')
    setRoomNameErr(field === 'roomName' ? error : '')
    setFormError(field === 'form' ? error : '')
    if (field === 'name') focusField(NAME_FIELD_ID)
    if (field === 'roomName') focusField(ROOM_NAME_ID)
    // A form error sits right above the button that was pressed and is announced (role="alert"); focus stays.
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    dismissNotice()
    show('form', '')
    const problem = createFieldError(name, roomName)
    if (problem !== null) {
      show(problem.field, problem.error)
      return
    }
    const result = await run(() => client.createRoom(name, roomName))
    // null: a successful create navigated away and unmounted this page.
    if (result === null || result.ok) return
    show(createErrorField(result.error), result.error)
  }

  const notice = visibleNotice(state.notice, {
    dismissed: dismissedNotice,
    fieldErrors: [nameError, roomNameErr, formError],
  })

  return (
    <PageShell title="Create a room" eyebrow="New game" onBack={back}>
      <StatusRegion connecting={connecting} notice={notice} />

      <form onSubmit={create} noValidate className="flex flex-col gap-6" aria-label="Create a room">
        <NameField value={name} onChange={setName} error={nameError} />
        <TextField
          id={ROOM_NAME_ID}
          label={
            <>
              Room name <span className="font-normal text-muted">(optional)</span>
            </>
          }
          error={roomNameErr}
          value={roomName}
          onChange={(e) => setRoomName(e.target.value)}
          maxLength={ROOM_NAME_MAX + 10}
          placeholder={defaultRoomName(name.trim() || 'Player')}
        />

        <section aria-labelledby="game-settings-heading" className="flex flex-col gap-3">
          <h2
            id="game-settings-heading"
            className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase"
          >
            Game settings
          </h2>
          <ul className="flex flex-wrap gap-2">
            {createInfoChips().map((chip) => (
              <li
                key={chip}
                className="glass inline-flex min-h-9 items-center rounded-full px-3.5 py-1.5 text-sm font-medium text-text"
              >
                {chip}
              </li>
            ))}
          </ul>
          <p className="text-sm text-muted">Every room uses these settings. In the lobby you can add bots or bring your own AI.</p>
        </section>

        <div className="flex flex-col gap-3">
          {formError && (
            <p role="alert" className="glass rounded-lg border-danger px-4 py-3 text-sm text-danger">
              {formError}
            </p>
          )}
          <Button type="submit" size="lg" disabled={connecting} aria-busy={pending} className="w-full">
            {pending ? 'Creating…' : 'Create room'}
          </Button>
        </div>
      </form>
    </PageShell>
  )
}
