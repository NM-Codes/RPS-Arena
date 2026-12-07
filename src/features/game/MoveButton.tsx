import { useRef, type KeyboardEvent } from 'react'
import { MOVES, type Move } from '../../types/game'
import { MOVE_META } from './moves'

type MoveButtonProps = {
  move: Move
  checked: boolean
  focusable: boolean
  disabled: boolean
  onSelect: (move: Move) => void
  buttonRef: (el: HTMLButtonElement | null) => void
}

export function MoveButton({ move, checked, focusable, disabled, onSelect, buttonRef }: MoveButtonProps) {
  const { label, icon } = MOVE_META[move]
  return (
    <button
      ref={buttonRef}
      type="button"
      role="radio"
      aria-checked={checked}
      tabIndex={focusable ? 0 : -1}
      disabled={disabled}
      onClick={() => onSelect(move)}
      className={`flex min-h-24 flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-3 text-lg font-semibold transition duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon disabled:cursor-not-allowed disabled:opacity-50 ${
        checked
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
  value: Move | null
  disabled: boolean
  onChange: (move: Move) => void
}

/** Radio group of the three moves: arrows move and select, Space/Enter/tap select. */
export function MovePicker({ labelledBy, value, disabled, onChange }: MovePickerProps) {
  const refs = useRef<Record<Move, HTMLButtonElement | null>>({ rock: null, paper: null, scissors: null })

  function onKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (step === undefined || disabled) return
    e.preventDefault()
    const focused = MOVES.findIndex((m) => refs.current[m] === document.activeElement)
    const from = focused === -1 ? MOVES.indexOf(value ?? MOVES[0]) : focused
    const next = MOVES[(from + step + MOVES.length) % MOVES.length]
    onChange(next)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-disabled={disabled || undefined}
      onKeyDown={onKeyDown}
      className="grid grid-cols-3 gap-3"
    >
      {MOVES.map((move, i) => (
        <MoveButton
          key={move}
          move={move}
          checked={value === move}
          // Roving tabindex: one Tab stop for the whole group.
          focusable={value === null ? i === 0 : value === move}
          disabled={disabled}
          onSelect={onChange}
          buttonRef={(el) => {
            refs.current[move] = el
          }}
        />
      ))}
    </div>
  )
}
