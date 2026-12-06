import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import css from './skin-center.module.css'

export interface SegmentOption {
  key: string
  label: string
  active: boolean
  disabled?: boolean
  onSelect(): void
}

export interface SegmentGroupProps {
  label: string
  options: SegmentOption[]
}

interface PillBox {
  x: number
  y: number
  w: number
  h: number
}

export function SegmentGroup({ label, options }: SegmentGroupProps): ReactNode {
  const group = useRef<HTMLDivElement | null>(null)
  const items = useRef<Map<string, HTMLButtonElement>>(new Map())
  const latest = useRef(options)
  latest.current = options
  const [box, setBox] = useState<PillBox | null>(null)

  const measure = useCallback((): void => {
    const active = latest.current.find(option => option.active)
    const element = active === undefined ? undefined : items.current.get(active.key)
    if (element === undefined) {
      setBox(null)
      return
    }
    const next = {
      x: element.offsetLeft,
      y: element.offsetTop,
      w: element.offsetWidth,
      h: element.offsetHeight,
    }
    setBox(current => (
      current !== null && current.x === next.x && current.y === next.y
        && current.w === next.w && current.h === next.h
        ? current
        : next
    ))
  }, [])

  useLayoutEffect(() => { measure() })

  useLayoutEffect(() => {
    const element = group.current
    if (element === null || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(() => { measure() })
    observer.observe(element)
    for (const item of items.current.values()) observer.observe(item)
    return () => { observer.disconnect() }
  }, [measure, options.length])

  return (
    <div className={css.segmentGroup} role="group" aria-label={label} ref={group}>
      {box !== null && (
        <span
          className={css.segmentPill}
          aria-hidden="true"
          style={{
            width: `${box.w}px`,
            height: `${box.h}px`,
            transform: `translate(${box.x}px, ${box.y}px)`,
          }}
        />
      )}
      {options.map(option => (
        <button
          key={option.key}
          type="button"
          ref={(element) => {
            if (element === null) items.current.delete(option.key)
            else items.current.set(option.key, element)
          }}
          aria-pressed={option.active}
          disabled={option.disabled}
          className={option.active ? `${css.segmentButton} ${css.segmentButtonActive}` : css.segmentButton}
          onClick={option.onSelect}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}
