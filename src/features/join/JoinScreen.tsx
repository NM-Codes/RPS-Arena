import { AnimatePresence, motion } from 'motion/react'
import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { PageShell } from '../../components/ui/PageShell'
import { useNav } from '../../hooks/useNav'
import { usePrefersReducedMotion } from '../../hooks/usePrefersReducedMotion'
import { useRoomList } from '../../hooks/useRoomList'
import { joinErrorField } from '../../shared/errors'
import { roomCountMessage } from '../home/createForm'
import { focusField, NAME_FIELD_ID, visibleNotice } from '../home/entryForm'
import { NameField, StatusRegion, TextField } from '../home/fields'
import { joinErrorPlacement, listJoinNameError, roomCardId, type JoinPlacement } from '../home/joinForm'
import { useEntryForm } from '../home/useEntryForm'
import { RoomCard } from './RoomCard'
import { EmptyRooms, RefreshButton, RoomSkeletons } from './RoomListStates'

const CODE_FIELD_ID = 'room-code'
/** How long the Refresh button shows "Refreshing..." (the list client gives no completion signal). */
const REFRESH_FEEDBACK_MS = 800
/** After this long without a first list, say that the list is still being reached. */
const SLOW_LIST_MS = 8_000

const EASE_OUT = [0.16, 1, 0.3, 1] as const

/**
 * Join a room: name (remembered), the live list of open rooms as cards, and a manual "Have a code?" form.
 * An invite link (`/?room=CODE`) opens this page with the code filled in and the matching card highlighted.
 */
export function JoinScreen() {
  const { back, go, roomParam } = useNav()
  const { state, client, name, setName, pending, connecting, dismissedNotice, dismissNotice, run } = useEntryForm()
  const { rooms, loaded, refresh } = useRoomList()
  const reduced = usePrefersReducedMotion()

  const [code, setCode] = useState(roomParam ?? '')
  const [codeOpen, setCodeOpen] = useState(roomParam !== null)
  const [nameError, setNameError] = useState('')
  const [codeError, setCodeError] = useState('')
  const [formError, setFormError] = useState('')
  const [listError, setListError] = useState('')
  const [copyMessage, setCopyMessage] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [slow, setSlow] = useState(false)
  const [joiningFrom, setJoiningFrom] = useState<'form' | 'list'>('form')
  const scrolledToInvite = useRef(false)
  const codePanelId = useId()

  useEffect(() => {
    if (!refreshing) return
    const id = setTimeout(() => setRefreshing(false), REFRESH_FEEDBACK_MS)
    return () => clearTimeout(id)
  }, [refreshing])

  useEffect(() => {
    if (loaded) return
    const id = setTimeout(() => setSlow(true), SLOW_LIST_MS)
    return () => clearTimeout(id)
  }, [loaded])

  // Invite link: bring the invited room into view once, when it first appears in the list.
  const inviteListed = roomParam !== null && rooms.some((r) => r.code === roomParam)
  useEffect(() => {
    if (!inviteListed || scrolledToInvite.current || roomParam === null) return
    scrolledToInvite.current = true
    document
      .getElementById(roomCardId(roomParam))
      ?.scrollIntoView({ block: 'center', behavior: reduced ? 'auto' : 'smooth' })
  }, [inviteListed, roomParam, reduced])

  function startRefresh() {
    if (refreshing) return
    refresh()
    setRefreshing(true)
  }

  function show(placement: JoinPlacement, error: string) {
    setNameError(placement === 'name' ? error : '')
    setCodeError(placement === 'code' ? error : '')
    setFormError(placement === 'form' ? error : '')
    setListError(placement === 'list' ? error : '')
    if (placement === 'name') focusField(NAME_FIELD_ID)
    if (placement === 'code') focusField(CODE_FIELD_ID)
  }

  /** Joins `target` with the entered name. `source` decides where a room-level error is shown. */
  async function joinCode(target: string, source: 'form' | 'list') {
    if (pending) return
    dismissNotice()
    show('form', '')
    setJoiningFrom(source)
    const result = await run(() => client.joinRoom(target, name))
    if (result === null || result.ok) return
    const placement = joinErrorPlacement(result.error, source)
    if (placement === 'list') {
      // Full, started or gone: say so next to the list and let it catch up.
      show('list', `${target}: ${result.error}`)
      if (joinErrorField(result.error) === 'code') refresh()
      return
    }
    show(placement, result.error)
  }

  function joinFromList(target: string) {
    // The list uses the name typed above; without one, ask for it first.
    const problem = listJoinNameError(name)
    if (problem !== '') {
      show('name', problem)
      return
    }
    void joinCode(target, 'list')
  }

  function joinFromForm(e: FormEvent) {
    e.preventDefault()
    void joinCode(code, 'form')
  }

  async function copy(target: string) {
    try {
      await navigator.clipboard.writeText(target)
      setCopyMessage(`Room code ${target} copied.`)
    } catch {
      // Clipboard can be missing (insecure context) or denied.
      setCopyMessage(`Could not copy. The code is ${target}.`)
    }
  }

  const notice = visibleNotice(state.notice, {
    dismissed: dismissedNotice,
    fieldErrors: [nameError, codeError, formError],
    listError,
  })
  const hasCodeError = codeError !== '' || formError !== ''
  const showCodeForm = codeOpen || hasCodeError

  return (
    <PageShell title="Join a room" eyebrow="Find a game" onBack={back} width="xl">
      <StatusRegion connecting={connecting} notice={notice} />

      <div className="max-w-md">
        <NameField value={name} onChange={setName} error={nameError} />
      </div>

      <section aria-labelledby="open-rooms-heading" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-baseline gap-3">
            <h2 id="open-rooms-heading" className="text-lg font-semibold text-white">
              Open rooms
            </h2>
            {loaded && rooms.length > 0 && (
              <span aria-hidden="true" className="text-sm text-muted tabular-nums">
                {roomCountMessage(rooms.length)}
              </span>
            )}
          </div>
          {!(loaded && rooms.length === 0) && <RefreshButton onRefresh={startRefresh} refreshing={refreshing} />}
        </div>

        {/* Only the number of rooms is announced (politely), not every player-count or countdown change. */}
        <p role="status" className="sr-only">
          {loaded ? roomCountMessage(rooms.length) : 'Looking for rooms'}
        </p>

        {listError && (
          <p role="alert" className="glass rounded-lg px-4 py-3 text-sm text-danger">
            {listError}
          </p>
        )}

        {!loaded ? (
          <>
            {slow && (
              <div className="flex flex-wrap items-center gap-3 text-sm text-muted">
                <p>Reconnecting to the room list…</p>
                <Button variant="ghost" className="px-4 text-sm" onClick={startRefresh}>
                  Retry
                </Button>
              </div>
            )}
            <RoomSkeletons />
          </>
        ) : rooms.length === 0 ? (
          <EmptyRooms onCreate={() => go('create')} onRefresh={startRefresh} refreshing={refreshing} />
        ) : (
          <ul className="grid gap-4 md:grid-cols-2">
            <AnimatePresence initial={false}>
              {rooms.map((room) => (
                <motion.li
                  key={room.code}
                  layout={!reduced}
                  initial={reduced ? false : { opacity: 0, y: 10, scale: 0.98 }}
                  animate={{ opacity: 1, y: 0, scale: 1, transition: { duration: 0.22, ease: EASE_OUT } }}
                  exit={reduced ? { opacity: 0, transition: { duration: 0 } } : { opacity: 0, scale: 0.96, transition: { duration: 0.15 } }}
                >
                  <RoomCard
                    room={room}
                    highlighted={room.code === roomParam}
                    busy={connecting}
                    onJoin={joinFromList}
                    onCopy={(c) => void copy(c)}
                  />
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}

        <p role="status" className="min-h-5 text-sm text-muted">
          {copyMessage}
        </p>
      </section>

      <section aria-labelledby="have-code-heading" className="flex flex-col gap-4 border-t border-muted/20 pt-6">
        <h2 id="have-code-heading" className="text-lg font-semibold text-white">
          <button
            type="button"
            aria-expanded={showCodeForm}
            aria-controls={codePanelId}
            onClick={() => {
              if (showCodeForm) {
                setCodeError('')
                setFormError('')
              }
              setCodeOpen(!showCodeForm)
            }}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg pr-2 transition-colors duration-150 hover:text-neon focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon"
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              width="18"
              height="18"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              className={`transition-transform duration-200 ${showCodeForm ? 'rotate-90' : ''}`}
            >
              <path d="M7.5 4.5 13 10l-5.5 5.5" />
            </svg>
            Have a code?
          </button>
        </h2>

        <div id={codePanelId} hidden={!showCodeForm}>
          {roomParam !== null && loaded && !inviteListed && (
            <p className="mb-4 text-sm text-muted">
              Room {roomParam} is not in the open list right now. It may have started or closed; you can still try
              the code.
            </p>
          )}
          <form
            onSubmit={joinFromForm}
            noValidate
            aria-label="Join with a room code"
            className="flex max-w-md flex-col gap-4"
          >
            <TextField
              id={CODE_FIELD_ID}
              label="Room code"
              error={codeError}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              inputClassName="font-mono tracking-[0.3em] uppercase"
              autoCapitalize="characters"
              spellCheck={false}
              maxLength={4}
              placeholder="ABCD"
            />
            {formError && (
              <p role="alert" className="text-sm text-danger">
                {formError}
              </p>
            )}
            <Button type="submit" variant="ghost" disabled={connecting} aria-busy={pending && joiningFrom === 'form'} className="self-start">
              {pending && joiningFrom === 'form' ? 'Joining…' : 'Join room'}
            </Button>
          </form>
        </div>
      </section>
    </PageShell>
  )
}
