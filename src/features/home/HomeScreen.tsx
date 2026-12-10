import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { useGame } from '../../hooks/useGame'
import { settle } from '../../lib/gameClient'
import { joinErrorField } from '../../shared/errors'
import { defaultRoomName, validateName } from '../../shared/validation'
import { useRoomList } from '../../hooks/useRoomList'
import { createErrorField, roomNameError } from './createForm'
import { OpenRooms } from './OpenRooms'

const inputClass =
  'min-h-11 w-full glass rounded-lg px-3 py-2 text-base text-text placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon aria-[invalid=true]:border-danger'

export function HomeScreen({ onRules }: { onRules: () => void }) {
  const { state, client } = useGame()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [roomName, setRoomName] = useState('')
  const [nameError, setNameError] = useState('')
  const [roomNameErr, setRoomNameErr] = useState('')
  const [listError, setListError] = useState('')
  const [codeError, setCodeError] = useState('')
  const [pending, setPending] = useState(false)
  const [dismissedNotice, setDismissedNotice] = useState('')
  const mounted = useRef(true)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const { rooms, loaded, refresh } = useRoomList()

  function clearErrors() {
    setNameError('')
    setRoomNameErr('')
    setCodeError('')
    setListError('')
  }

  function fail(field: 'name' | 'roomName' | 'code', error: string) {
    setNameError(field === 'name' ? error : '')
    setRoomNameErr(field === 'roomName' ? error : '')
    setCodeError(field === 'code' ? error : '')
    setListError('')
    // Move focus so the error is never off-screen on small viewports.
    const id = field === 'name' ? 'player-name' : field === 'roomName' ? 'room-name' : 'room-code'
    document.getElementById(id)?.focus()
  }

  async function create(e: FormEvent) {
    e.preventDefault()
    if (pending) return
    setDismissedNotice(state.notice)
    clearErrors()
    const roomProblem = roomNameError(roomName)
    if (roomProblem !== '') {
      fail('roomName', roomProblem)
      return
    }
    setPending(true)
    const result = await settle(() => client.createRoom(name, roomName))
    // A successful create navigates away and unmounts this screen.
    if (!mounted.current) return
    setPending(false)
    // Create has no code field: name and room name errors go under their fields, the rest (connection, no free code) under the name.
    if (!result.ok) fail(createErrorField(result.error), result.error)
  }

  /** Joins `target` with the entered name. `source` decides where a room-level error is shown. */
  async function joinCode(target: string, source: 'form' | 'list') {
    if (pending) return
    setDismissedNotice(state.notice)
    clearErrors()
    setPending(true)
    const result = await settle(() => client.joinRoom(target, name))
    if (!mounted.current) return
    setPending(false)
    if (result.ok) return
    const field = joinErrorField(result.error)
    if (source === 'list' && field === 'code') {
      // Full, started or gone: say so next to the list and let it catch up.
      setListError(`${target}: ${result.error}`)
      refresh()
      return
    }
    // Room-level errors (not found, full, already started, bad code) belong to the code field.
    fail(field, result.error)
  }

  function join(e: FormEvent) {
    e.preventDefault()
    void joinCode(code, 'form')
  }

  // The client also reports a failed join as a notice; the field error already says it, so show it once.
  // Once the client has cleared its notice, forget the dismissal so the same text can show again later.
  if (state.notice === '' && dismissedNotice !== '') setDismissedNotice('')
  // A notice left over from an earlier attempt ('Room not found' after a failed resume) is hidden once the
  // user submits again; a different, newer notice still shows.
  const notice =
    [nameError, roomNameErr, codeError, dismissedNotice].includes(state.notice) ||
    (listError !== '' && listError.endsWith(state.notice))
      ? ''
      : state.notice
  const connecting = pending || (state.connection === 'connecting' && state.roomCode === '')

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-8 px-4 py-10 text-text">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-semibold tracking-[0.2em] text-pop-text uppercase">RPS Arena</p>
        <h1
          id="home-heading"
          tabIndex={-1}
          className="text-4xl leading-tight font-bold focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-neon sm:text-5xl"
        >Three moves. No safe bets.</h1>
        <p className="text-lg text-muted">
          Rock, paper, scissors for up to ten players. Everyone picks in secret, and the
          smallest crowd scores the most.
        </p>
      </header>

      {/* Both regions are always mounted and start empty, so changes are announced. Reserved height avoids layout shift. */}
      <div className="flex min-h-6 flex-col gap-2">
        <p role="status" className="text-sm text-muted">
          {connecting ? 'Connecting…' : ''}
        </p>
        <p
          role="status"
          className={notice ? 'glass rounded-lg px-4 py-3 text-sm text-text' : 'text-sm text-text'}
        >
          {notice}
        </p>
      </div>

      <form onSubmit={create} noValidate className="flex flex-col gap-4" aria-label="Create a room">
        <div className="flex flex-col gap-2">
          <label htmlFor="player-name" className="font-medium">
            Your name
          </label>
          <input
            id="player-name"
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
            maxLength={20}
            placeholder="e.g. Najah"
            aria-invalid={nameError !== ''}
            aria-describedby={nameError ? 'name-error' : undefined}
          />
          {nameError && (
            <p id="name-error" role="alert" className="text-sm text-danger">
              {nameError}
            </p>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <label htmlFor="room-name" className="font-medium">
            Room name <span className="font-normal text-muted">(optional)</span>
          </label>
          <input
            id="room-name"
            className={inputClass}
            value={roomName}
            onChange={(e) => setRoomName(e.target.value)}
            autoComplete="off"
            maxLength={40}
            placeholder={defaultRoomName(name.trim() || 'Najah')}
            aria-invalid={roomNameErr !== ''}
            aria-describedby={roomNameErr ? 'room-name-error' : undefined}
          />
          {roomNameErr && (
            <p id="room-name-error" role="alert" className="text-sm text-danger">
              {roomNameErr}
            </p>
          )}
        </div>
        <Button type="submit" disabled={connecting}>
          Create room
        </Button>
      </form>

      <OpenRooms
        rooms={rooms}
        loaded={loaded}
        busy={connecting}
        error={listError}
        onJoin={(target) => {
          // The list uses the name typed above; without one, ask for it first.
          const valid = validateName(name)
          if ('error' in valid) {
            fail('name', valid.error)
            return
          }
          void joinCode(target, 'list')
        }}
      />

      <form
        onSubmit={join}
        noValidate
        className="flex flex-col gap-4 border-t border-muted/20 pt-8"
        aria-label="Join a room"
      >
        <div className="flex flex-col gap-2">
          <label htmlFor="room-code" className="font-medium">
            Room code
          </label>
          <input
            id="room-code"
            className={`${inputClass} font-mono tracking-[0.3em] uppercase`}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            maxLength={4}
            placeholder="ABCD"
            aria-invalid={codeError !== ''}
            aria-describedby={codeError ? 'code-error' : undefined}
          />
          {codeError && (
            <p id="code-error" role="alert" className="text-sm text-danger">
              {codeError}
            </p>
          )}
        </div>
        <Button type="submit" variant="ghost" disabled={connecting}>
          Join room
        </Button>
      </form>

      <Button variant="ghost" onClick={onRules} className="self-start">
        How to play
      </Button>
    </main>
  )
}
