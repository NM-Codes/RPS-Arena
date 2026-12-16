import { useRef, type KeyboardEvent } from 'react'
import { MOVES, type Move } from '../../types/game'
import { MOVE_META } from './moves'

type MoveButtonProps = {
  move: Move
  pending: boolean
  disabled: boolean
  onSelect: (move: Move) => void
  buttonRef: (el: HTMLButtonElement | null) => void
}

export function MoveButton({ move, pending, disabled, onSelect, buttonRef }: MoveButtonProps) {
  const { label, icon } = MOVE_META[move]
  return (
    <button
      ref={buttonRef}
      type="button"
      disabled={disabled}
      onClick={() => onSelect(move)}
      className={`flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-3 text-lg font-semibold transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon disabled:cursor-not-allowed disabled:opacity-50 ${
        pending
          ? 'glass border-neon bg-neon/15 text-text shadow-[0_0_24px_-6px_var(--color-neon)]'
          : 'glass text-text motion-safe:hover:-translate-y-1 hover:border-neon'
      }`}
    >
      <span aria-hidden="true" className="text-4xl">
        {icon}
      </span>
      {label}
    </button>
  )
}

type MovePickerProps = {
  labelledBy: string
  /** The move being sent right now (highlighted until the server answers), or null. */
  pending: Move | null
  disabled: boolean
  onPick: (move: Move) => void
}

/**
 * The three moves. Tapping one plays it straight away (there is no separate confirm step).
 * Arrow keys only move focus, so a stray key press never plays a move; Enter/Space/tap play it.
 */
export function MovePicker({ labelledBy, pending, disabled, onPick }: MovePickerProps) {
  const refs = useRef<Record<Move, HTMLButtonElement | null>>({ rock: null, paper: null, scissors: null })

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (step === undefined) return
    e.preventDefault()
    const focused = MOVES.findIndex((m) => refs.current[m] === document.activeElement)
    const next = MOVES[(Math.max(focused, 0) + step + MOVES.length) % MOVES.length]
    refs.current[next]?.focus()
  }

  return (
    <div role="group" aria-labelledby={labelledBy} onKeyDown={onKeyDown} className="grid grid-cols-3 gap-3">
      {MOVES.map((move) => (
        <MoveButton
          key={move}
          move={move}
          pending={pending === move}
          disabled={disabled}
          onSelect={onPick}
          buttonRef={(el) => {
            refs.current[move] = el
          }}
        />
      ))}
    </div>
  )
}
