import { useState, useEffect, useRef } from 'react'
import { useProjectStore } from '../../stores/projectStore'
import { Input } from '../ui/Input'
interface GeneSearchInputProps {
    value: string
    onChange: (value: string) => void
    onSelected?: (gene: string) => void
    placeholder?: string
    style?: React.CSSProperties
    className?: string
    isMulti?: boolean
    size?: 'default' | 'sm'
    autoFocus?: boolean
}
export default function GeneSearchInput({
    value,
    onChange,
    onSelected,
    placeholder = "Enter gene name...",
    style = {},
    className,
    isMulti = false,
    size = 'default',
    autoFocus = false }: GeneSearchInputProps) {
    const [suggestions, setSuggestions] = useState<string[]>([])
    const [showSuggestions, setShowSuggestions] = useState(false)
    const [activeIndex, setActiveIndex] = useState(-1)
    const containerRef = useRef<HTMLDivElement>(null)
    // Gene Search with Debounce
    useEffect(() => {
        const lastPart = isMulti ? value.split(',').pop()?.trim() : value.trim()
        if (!lastPart || lastPart.length < 2) {
            setSuggestions([])
            setShowSuggestions(false)
            return
        }
        const timer = setTimeout(async () => {
            const results = await useProjectStore.getState().searchGenes(lastPart)
            // Filter out already selected genes if in multi mode
            if (isMulti) {
                const existing = value.split(',').map(g => g.trim())
                setSuggestions(results.filter(r => !existing.includes(r)))
            } else {
                setSuggestions(results)
            }
            setShowSuggestions(results.length > 0)
            setActiveIndex(-1)
        }, 300)
        return () => clearTimeout(timer)
    }, [value, isMulti])
    // Close on click outside
    useEffect(() => {
        const handleClickOutside = (event: MouseEvent) => {
            if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
                setShowSuggestions(false)
            }
        }
        document.addEventListener('mousedown', handleClickOutside)
        return () => document.removeEventListener('mousedown', handleClickOutside)
    }, [])
    const handleSelect = (gene: string) => {
        if (isMulti) {
            const parts = value.split(',').map(p => p.trim())
            parts.pop() // remove the partial search term
            parts.push(gene)
            onChange(parts.join(', ') + ', ')
        } else {
            onChange(gene)
        }
        setShowSuggestions(false)
        if (onSelected) onSelected(gene)
    }
    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (showSuggestions && suggestions.length > 0) {
            if (e.key === 'ArrowDown') {
                e.preventDefault()
                setActiveIndex(prev => (prev + 1) % suggestions.length)
            } else if (e.key === 'ArrowUp') {
                e.preventDefault()
                setActiveIndex(prev => (prev - 1 + suggestions.length) % suggestions.length)
            } else if (e.key === 'Enter' && activeIndex >= 0) {
                e.preventDefault()
                handleSelect(suggestions[activeIndex])
            } else if (e.key === 'Escape') {
                setShowSuggestions(false)
            }
        }
    }
    return (
        <div ref={containerRef} className={className} style={{ position: 'relative', width: '100%', ...style }}>
            <Input
                type="text"
                size={size}
                value={value}
                onChange={(e) => {
                    onChange(e.target.value)
                    setShowSuggestions(true)
                }}
                onKeyDown={handleKeyDown}
                onFocus={() => {
                    if (suggestions.length > 0) setShowSuggestions(true)
                }}
                placeholder={placeholder}
                style={{
                    width: '100%'
                }}
                autoComplete="off"
                autoFocus={autoFocus}
            />
            {showSuggestions && suggestions.length > 0 && (
                <div style={{
                    position: 'absolute',
                    top: '100%',
                    left: 0,
                    right: 0,
                    zIndex: 1000,
                    backgroundColor: 'var(--bg-card)',
                    border: '1px solid var(--border)',
                    borderRadius: '8px',
                    boxShadow: 'var(--shadow-md)',
                    maxHeight: '250px',
                    overflowY: 'auto',
                    marginTop: '6px'
                }}>
                    {suggestions.map((suggestion, index) => (
                        <div
                            key={suggestion}
                            onClick={() => handleSelect(suggestion)}
                            style={{
                                padding: '0.625rem 1rem',
                                cursor: 'pointer',
                                fontSize: 'var(--font-size-md)',
                                borderBottom: '1px solid var(--border)',
                                backgroundColor: index === activeIndex ? 'var(--primary-light)' : 'transparent',
                                color: index === activeIndex ? 'var(--primary)' : 'var(--text-main)',
                                fontWeight: index === activeIndex ? '600' : '400',
                                transition: 'var(--transition)'
                            }}
                            onMouseEnter={() => setActiveIndex(index)}
                        >
                            {suggestion}
                        </div>
                    ))}
                </div>
            )}
        </div>
    )
}
