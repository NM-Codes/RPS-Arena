import { useState, type FormEvent } from 'react'
import { Button } from '../../components/ui/Button'
import { useGame } from '../../hooks/useGame'

const inputClass =
  'min-h-11 w-full rounded-lg border border-muted/40 bg-surface px-3 py-2 text-base text-text placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent aria-[invalid=true]:border-danger'

export function HomeScreen({ onRules }: { onRules: () => void }) {
  const { client } = useGame()
  const [name, setName] = useState('')
  const [code, setCode] = useState('')
  const [nameError, setNameError] = useState('')
  const [codeError, setCodeError] = useState('')

  function run(result: ReturnType<typeof client.createRoom>, kind: 'create' | 'join') {
    if (result.ok) return
    // Name problems belong to the name field; the rest to the code field.
    const isCode = kind === 'join' && /code/i.test(result.error)
    setNameError(isCode ? '' : result.error)
    setCodeError(isCode ? result.error : '')
  }

  function create(e: FormEvent) {
    e.preventDefault()
    setCodeError('')
    run(client.createRoom(name), 'create')
  }

  function join(e: FormEvent) {
    e.preventDefault()
    run(client.joinRoom(code, name), 'join')
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-lg flex-col justify-center gap-8 bg-bg px-4 py-10 text-text">
      <header className="flex flex-col gap-3">
        <p className="text-sm font-semibold tracking-[0.2em] text-accent uppercase">RPS Arena</p>
        <h1 className="text-4xl leading-tight font-bold sm:text-5xl">Three moves. No safe bets.</h1>
        <p className="text-lg text-muted">
          Rock, paper, scissors for up to ten players. Everyone picks in secret, and the
          smallest crowd scores the most.
        </p>
      </header>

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
        <Button type="submit">Create room</Button>
      </form>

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
        <Button type="submit" variant="ghost">
          Join room
        </Button>
      </form>

      <Button variant="ghost" onClick={onRules} className="self-start">
        How to play
      </Button>
    </main>
  )
}
