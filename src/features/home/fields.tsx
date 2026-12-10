import type { ComponentProps, ReactNode } from 'react'
import { NAME_MAX } from '../../shared/constants'
import { NAME_FIELD_ID } from './entryForm'

export const inputClass =
  'min-h-11 w-full glass rounded-lg px-3 py-2 text-base text-text placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-neon aria-[invalid=true]:border-danger'

type TextFieldProps = Omit<ComponentProps<'input'>, 'id' | 'className'> & {
  id: string
  label: ReactNode
  /** Error under the field; '' for none. Announced (role="alert") when it appears. */
  error: string
  inputClassName?: string
}

/** Label, input and error, wired together with aria-invalid and aria-describedby. */
export function TextField({ id, label, error, inputClassName = '', ...input }: TextFieldProps) {
  const errorId = `${id}-error`
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="font-medium">
        {label}
      </label>
      <input
        id={id}
        className={`${inputClass} ${inputClassName}`}
        autoComplete="off"
        aria-invalid={error !== ''}
        aria-describedby={error ? errorId : undefined}
        {...input}
      />
      {error && (
        <p id={errorId} role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
    </div>
  )
}

/** The player name field used on Create and Join (same id, so focus management can find it). */
export function NameField({ value, onChange, error }: { value: string; onChange: (v: string) => void; error: string }) {
  return (
    <TextField
      id={NAME_FIELD_ID}
      label="Your name"
      error={error}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      maxLength={NAME_MAX}
      placeholder="e.g. Najah"
    />
  )
}

/**
 * "Connecting..." and the client notice. Both regions are always mounted and start empty, so changes are
 * announced. While both are empty the wrapper pulls its neighbours together (-my-4) so the two page gaps around it
 * collapse into one.
 */
export function StatusRegion({ connecting, notice }: { connecting: boolean; notice: string }) {
  const idle = !connecting && !notice
  return (
    <div className={`flex flex-col ${idle ? '-my-4' : 'gap-2'}`}>
      <p role="status" className="text-sm text-muted">
        {connecting ? 'Connecting…' : ''}
      </p>
      <p role="status" className={notice ? 'glass rounded-lg px-4 py-3 text-sm text-text' : 'text-sm text-text'}>
        {notice}
      </p>
    </div>
  )
}
