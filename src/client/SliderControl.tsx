import { useCallback, useEffect, useRef, type ReactNode } from 'react'

export interface SliderControlProps {
  value: number
  min?: number
  max?: number
  step?: number
  onChange: (value: number) => void
  onChanging?: (value: number) => void
  className?: string
  id?: string
  ariaLabel?: string
  ariaValuetext?: string
}

export function SliderControl({
  value: externalValue,
  min = 0,
  max = 100,
  step = 1,
  onChange,
  onChanging,
  className,
  id,
  ariaLabel,
  ariaValuetext,
}: SliderControlProps): ReactNode {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const draggingRef = useRef(false)
  const rafRef = useRef<number | null>(null)
  const liveRef = useRef(0)
  const lastCommittedRef = useRef<number | null>(null)
  const onChangingRef = useRef(onChanging)
  onChangingRef.current = onChanging

  const commitRef = useRef(onChange)
  commitRef.current = onChange

  const commit = useCallback((value: number): void => {
    if (lastCommittedRef.current === value) return
    lastCommittedRef.current = value
    commitRef.current(value)
  }, [])

  const commitCurrent = useCallback((): void => {
    const input = inputRef.current
    if (input === null) return
    draggingRef.current = false
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    commit(Number(input.value))
  }, [commit])

  useEffect(() => {
    const input = inputRef.current
    if (input !== null && !draggingRef.current && input !== input.ownerDocument.activeElement) {
      input.value = String(externalValue)
    }
  }, [externalValue])

  useEffect(() => {
    const input = inputRef.current
    if (input === null) return
    const listener = (): void => {
      draggingRef.current = false
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current)
        rafRef.current = null
      }
      commit(Number(input.value))
    }
    input.addEventListener('change', listener)
    return (): void => {
      input.removeEventListener('change', listener)
    }
  }, [commit])

  useEffect(() => {
    return (): void => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [])

  const reportLive = useCallback((value: number): void => {
    liveRef.current = value
    if (rafRef.current !== null) return
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null
      onChangingRef.current?.(liveRef.current)
    })
  }, [])

  const startDrag = useCallback(() => {
    draggingRef.current = true
  }, [])

  const cancelDrag = useCallback(() => {
    draggingRef.current = false
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
  }, [])

  const onInput = useCallback((event: React.FormEvent<HTMLInputElement>) => {
    reportLive(Number(event.currentTarget.value))
  }, [reportLive])

  const commitOnBlur = useCallback((): void => {
    if (draggingRef.current) return
    commitCurrent()
  }, [commitCurrent])

  const onKeyDown = useCallback((event: React.KeyboardEvent<HTMLInputElement>): void => {
    if (event.key !== 'Enter' && event.key !== 'Escape') return
    if (draggingRef.current) return
    commitCurrent()
  }, [commitCurrent])

  return (
    <input
      ref={inputRef}
      id={id}
      className={className}
      type="range"
      min={min}
      max={max}
      step={step}
      defaultValue={externalValue}
      aria-label={ariaLabel}
      aria-valuetext={ariaValuetext}
      onPointerDown={startDrag}
      onPointerCancel={cancelDrag}
      onInput={onInput}
      onBlur={commitOnBlur}
      onKeyDown={onKeyDown}
    />
  )
}